// Turns raw Jira REST v3 responses into a small, stable model the rules work on.
import { adfToText } from './text.js';

/**
 * @param {object} raw            GET /rest/api/3/issue/{key} response
 * @param {object[]} histories    changelog entries (GET /rest/api/3/issue/{key}/changelog -> values)
 * @param {object[]} comments     comments (GET /rest/api/3/issue/{key}/comment -> comments)
 * @param {Map<string,string>} statusCategories  status id -> category key ('new'|'indeterminate'|'done')
 */
export function normaliseIssue(raw, histories = [], comments = [], statusCategories = new Map()) {
  const f = raw?.fields || {};
  return {
    key: raw?.key,
    id: raw?.id,
    summary: f.summary || '',
    issueType: f.issuetype?.name || '',
    isSubtask: Boolean(f.issuetype?.subtask),
    statusName: f.status?.name || '',
    statusId: f.status?.id || null,
    statusCategory: f.status?.statusCategory?.key || 'new',
    created: f.created || null,
    updated: f.updated || null,
    duedate: f.duedate || null,
    priority: f.priority?.name || null,
    assignee: user(f.assignee),
    descriptionText: typeof f.description === 'string' ? f.description : adfToText(f.description),
    parent: f.parent
      ? {
          key: f.parent.key,
          summary: f.parent.fields?.summary || '',
          statusName: f.parent.fields?.status?.name || '',
          statusCategory: f.parent.fields?.status?.statusCategory?.key || null,
        }
      : null,
    subtasks: (f.subtasks || []).map((s) => ({
      key: s.key,
      summary: s.fields?.summary || '',
      statusName: s.fields?.status?.name || '',
      statusCategory: s.fields?.status?.statusCategory?.key || 'new',
    })),
    links: (f.issuelinks || []).map(normaliseLink).filter(Boolean),
    fixVersions: (f.fixVersions || []).map((v) => v.name),
    // Jira Software keeps sprints in customfield_10020 on cloud sites; absent on sites without Jira Software.
    sprints: (Array.isArray(f.customfield_10020) ? f.customfield_10020 : [])
      .filter((s) => s && typeof s === 'object')
      .map((s) => ({ name: s.name || '', state: s.state || '', startDate: s.startDate || null })),
    history: normaliseHistory(histories, statusCategories),
    comments: (comments || [])
      .map((c) => ({
        id: String(c.id),
        at: c.created,
        author: user(c.author),
        text: typeof c.body === 'string' ? c.body : adfToText(c.body),
      }))
      .sort(byTime),
  };
}

function user(u) {
  if (!u) return null;
  return { accountId: u.accountId || null, displayName: u.displayName || 'Unknown user' };
}

function normaliseLink(l) {
  const other = l.inwardIssue || l.outwardIssue;
  if (!other) return null;
  const direction = l.inwardIssue ? 'inward' : 'outward';
  return {
    id: String(l.id ?? ''),
    direction,
    typeName: l.type?.name || '',
    // Text as Jira shows it from this issue's point of view, e.g. "is blocked by".
    label: (direction === 'inward' ? l.type?.inward : l.type?.outward) || l.type?.name || 'relates to',
    key: other.key,
    summary: other.fields?.summary || '',
    statusName: other.fields?.status?.name || '',
    statusCategory: other.fields?.status?.statusCategory?.key || 'new',
  };
}

export function normaliseHistory(histories, statusCategories = new Map()) {
  return (histories || [])
    .map((h) => ({
      id: String(h.id ?? ''),
      at: h.created,
      author: user(h.author),
      items: (h.items || []).map((i) => {
        const field = String(i.fieldId || i.field || '').toLowerCase();
        const item = {
          field,
          label: i.field || field,
          from: i.from ?? null,
          fromString: i.fromString ?? null,
          to: i.to ?? null,
          toString: i.toString ?? null,
        };
        if (field === 'status') {
          item.fromCategory = statusCategories.get(String(i.from)) || null;
          item.toCategory = statusCategories.get(String(i.to)) || null;
        }
        return item;
      }),
    }))
    .sort(byTime);
}

function byTime(a, b) {
  return Date.parse(a.at) - Date.parse(b.at);
}

/** Builds the status id -> category map from GET /rest/api/3/status. */
export function statusCategoryMap(statuses) {
  const map = new Map();
  for (const s of statuses || []) {
    if (s?.id != null && s.statusCategory?.key) map.set(String(s.id), s.statusCategory.key);
  }
  return map;
}

/** Field ids/names Jira uses in changelogs for the same concept across project types. */
export const FIELD_ALIASES = {
  description: ['description'],
  summary: ['summary'],
  priority: ['priority'],
  duedate: ['duedate', 'due date'],
  fixVersions: ['fixversions', 'fix version'],
  sprint: ['sprint', 'customfield_10020'],
  parent: ['parent', 'issueparentassociation', 'epic link', 'customfield_10014'],
  status: ['status'],
};

export function isField(item, concept) {
  const names = FIELD_ALIASES[concept] || [concept];
  return names.includes(item.field) || names.includes(String(item.label || '').toLowerCase());
}
