// Thin Forge adapters. Everything here only runs inside Forge (not covered by unit tests).
import api, { assumeTrustedRoute } from '@forge/api';
import { kvs } from '@forge/kvs';
import { idsToJql, MY_WORK_FALLBACK_JQL, MY_WORK_QUERY, parseMyWork, userAri } from '../core/graph.js';

/**
 * Jira HTTP client running as the current user, so nobody ever sees data they could not see in Jira.
 * Paths are built in loader.js from validated keys only (see normaliseIssueKey / normaliseProjectKey).
 */
export function jiraHttp() {
  async function call(path, init) {
    const res = await api.asUser().requestJira(assumeTrustedRoute(path), init);
    if (!res.ok) {
      const err = new Error(`Jira returned HTTP ${res.status} for ${path.split('?')[0]}`);
      err.status = res.status;
      throw err;
    }
    return res.status === 204 ? null : res.json();
  }
  return {
    get: (path) => call(path, { headers: { Accept: 'application/json' } }),
    post: (path, body) =>
      call(path, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
  };
}

const ackKey = (issueId) => `ack:${issueId}`;

export async function readAck(issueId) {
  if (!issueId) return null;
  return (await kvs.get(ackKey(issueId))) || null;
}

export async function writeAck(issueId, ack) {
  await kvs.set(ackKey(issueId), ack);
}

/**
 * Finds the caller's open work through the Teamwork Graph (Preview API).
 * Falls back to JQL when the graph returns errors or nothing, and says which source was used.
 */
export async function findMyWorkJql(accountId) {
  const ari = userAri(accountId);
  if (!ari) return { jql: MY_WORK_FALLBACK_JQL, source: 'jql' };
  try {
    const ids = [];
    let after = null;
    for (let page = 0; page < 2; page += 1) {
      const res = await api.asUser().requestTeamworkGraph(MY_WORK_QUERY, { userId: ari, after });
      const parsed = parseMyWork(await res.json());
      if (parsed.errors.length > 0) throw new Error(parsed.errors.join('; '));
      ids.push(...parsed.ids);
      if (!parsed.hasNextPage) break;
      after = parsed.endCursor;
    }
    const jql = idsToJql(ids);
    console.log(`Teamwork Graph lookup ok: ${ids.length} assigned work item(s)`); // count only, no content
    if (jql) return { jql, source: 'teamwork-graph' };
  } catch (e) {
    console.warn(`Teamwork Graph lookup failed, using JQL instead: ${e.message}`);
  }
  return { jql: MY_WORK_FALLBACK_JQL, source: 'jql' };
}
