// Loads everything a preflight needs from Jira REST v3.
// The HTTP client is injected ({ get(path), post(path, body) } returning parsed JSON),
// so this file is tested with recorded-shape fixtures and runs unchanged inside Forge.
import { normaliseHistory, normaliseIssue, statusCategoryMap } from '../core/model.js';
import { preflight, summariseProject } from '../core/preflight.js';
import { normaliseIssueKey, normaliseProjectKey } from '../core/text.js';

const ISSUE_FIELDS = [
  'summary', 'status', 'issuetype', 'created', 'updated', 'duedate', 'priority', 'assignee',
  'description', 'parent', 'subtasks', 'issuelinks', 'fixVersions',
  'customfield_10020', // sprint (Jira Software); ignored by Jira when the field does not exist
].join(',');
const MAX_CHANGELOG_PAGES = 5; // 5 x 100 entries
const MAX_LINKED_WITH_HISTORY = 8;
// Forge functions and Rovo actions stop after roughly 20-25 s; 15 items x ~4 requests stays well inside that.
const PROJECT_LIMIT = 15;

export class PreflightError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

export async function loadStatusCategories(http) {
  try {
    return statusCategoryMap(await http.get('/rest/api/3/status'));
  } catch {
    return new Map(); // rules fall back to "unknown category" behaviour
  }
}

export async function loadHistory(http, key, statusCategories) {
  const values = [];
  let startAt = 0;
  for (let page = 0; page < MAX_CHANGELOG_PAGES; page += 1) {
    const res = await http.get(`/rest/api/3/issue/${encodeURIComponent(key)}/changelog?startAt=${startAt}&maxResults=100`);
    values.push(...(res.values || []));
    if (res.isLast !== false || (res.values || []).length === 0) break;
    startAt += res.values.length;
  }
  return { raw: values, normalised: normaliseHistory(values, statusCategories) };
}

export async function loadComments(http, key) {
  // Newest 50 comments are enough to find open questions; older ones were usually answered in a meeting long ago.
  const res = await http.get(`/rest/api/3/issue/${encodeURIComponent(key)}/comment?orderBy=-created&maxResults=50`);
  return res.comments || [];
}

/**
 * Full preflight for one issue.
 * @param {object} http
 * @param {string} issueKeyInput
 * @param {object} opts { now, ack, statusCategories, light }  light = skip linked-issue histories (used for project scans)
 */
export async function preflightIssue(http, issueKeyInput, opts = {}) {
  const key = normaliseIssueKey(issueKeyInput);
  if (!key) throw new PreflightError(`"${issueKeyInput}" is not a valid Jira work item key (example: PROJ-12).`, 'BAD_KEY');
  const now = opts.now || new Date().toISOString();
  const statusCategories = opts.statusCategories || (await loadStatusCategories(http));

  let raw;
  try {
    raw = await http.get(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=${ISSUE_FIELDS}`);
  } catch (e) {
    if (e?.status === 404 || e?.status === 403) {
      throw new PreflightError(`Work item ${key} does not exist or you do not have permission to see it.`, 'NOT_FOUND');
    }
    throw e;
  }
  const [history, comments] = await Promise.all([
    loadHistory(http, key, statusCategories),
    loadComments(http, key),
  ]);
  const issue = normaliseIssue(raw, history.raw, comments, statusCategories);

  let parent = null;
  if (issue.parent?.key) {
    try {
      const p = await http.get(`/rest/api/3/issue/${encodeURIComponent(issue.parent.key)}?fields=summary,status,duedate`);
      parent = { ...normaliseIssue(p, [], [], statusCategories) };
    } catch {
      parent = null; // no permission on parent: contradictions with the parent are skipped
    }
  }

  const linked = new Map();
  if (!opts.light) {
    const keys = [...new Set(issue.links.map((l) => l.key))].slice(0, MAX_LINKED_WITH_HISTORY);
    await Promise.all(
      keys.map(async (k) => {
        try {
          const h = await loadHistory(http, k, statusCategories);
          linked.set(k, { key: k, history: h.normalised });
        } catch {
          // linked item not visible to this user: skip silently, it is reported as a plain link only
        }
      }),
    );
  }

  const ack = typeof opts.ack === 'function' ? await opts.ack(issue) : opts.ack || null;
  return preflight({ issue, parent, linked, ack, now });
}

/** Runs a light preflight over the newest open work items of a project. */
export async function preflightProject(http, projectKeyInput, opts = {}) {
  const projectKey = normaliseProjectKey(projectKeyInput);
  if (!projectKey) throw new PreflightError(`"${projectKeyInput}" is not a valid project key (example: PROJ).`, 'BAD_KEY');
  // Started work first (it is the work that can go wrong right now), then the most recently touched To Do items.
  // Checked on a real site with 33,000 items: without this the scan only saw untouched To Do items.
  const jql = `project = "${projectKey}" AND statusCategory != Done ORDER BY statusCategory DESC, updated DESC`;
  return preflightJql(http, jql, projectKey, opts);
}

export async function preflightJql(http, jql, label, opts = {}) {
  const res = await http.post('/rest/api/3/search/jql', { jql, fields: ['summary'], maxResults: opts.limit || PROJECT_LIMIT });
  const keys = (res.issues || []).map((i) => i.key).filter(Boolean);
  return preflightKeys(http, keys, label, opts);
}

export async function preflightKeys(http, keys, label, opts = {}) {
  const cached = memoGet(http); // siblings share parents; fetch each parent only once per scan
  const statusCategories = await loadStatusCategories(cached);
  const results = await mapLimit(keys, 5, (k) =>
    preflightIssue(cached, k, { ...opts, statusCategories, light: true }).catch(() => null),
  );
  return summariseProject(label, results.filter(Boolean));
}

/** Caches GET responses for the duration of one scan (the promise is cached, so parallel calls share it). */
export function memoGet(http) {
  const cache = new Map();
  return {
    get(path) {
      if (!cache.has(path)) cache.set(path, http.get(path).catch((e) => { cache.delete(path); throw e; }));
      return cache.get(path).then((v) => structuredClone(v));
    },
    post: (path, body) => http.post(path, body),
  };
}

/** Small concurrency limiter so a project scan does not hit Jira rate limits. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
