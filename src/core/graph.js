// Pure helpers for the Teamwork Graph "my work" lookup.
// Query shape follows https://developer.atlassian.com/platform/teamwork-graph/curated-queries/ (read 10.12.2026).
// Operation names must look like <company>_<operation> (community report 103629), hence "ctxpreflight_myWorkItems".
// Only "id" is requested: on a real site (10.12.2026) the graph rejected "title" with
// "Field 'title' in type 'JiraWorkItem' is undefined". Everything else is read from Jira anyway.

export const MY_WORK_QUERY = `query ctxpreflight_myWorkItems($userId: ID!, $after: String) {
  atlassianUserAssignedJiraWorkItems(userId: $userId, first: 25, after: $after) {
    edges { node { ... on JiraWorkItem { id } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export function userAri(accountId) {
  if (typeof accountId !== 'string' || !/^[A-Za-z0-9:_-]{1,128}$/.test(accountId)) return null;
  return `ari:cloud:identity::user/${accountId}`;
}

/**
 * Extracts numeric Jira issue ids from a curated-query response.
 * Returns { ids, hasNextPage, endCursor, errors }. A response can be HTTP 200 and still carry errors,
 * so callers must treat "errors present" as failure, not as "no work".
 */
export function parseMyWork(json) {
  const errors = Array.isArray(json?.errors) ? json.errors.map((e) => e?.message || String(e)) : [];
  const conn = json?.data?.atlassianUserAssignedJiraWorkItems;
  const ids = [];
  for (const edge of conn?.edges || []) {
    const id = edge?.node?.id;
    const m = typeof id === 'string' ? id.match(/:issue\/(\d+)$/) : null;
    if (m) ids.push(m[1]);
  }
  return {
    ids: [...new Set(ids)],
    hasNextPage: Boolean(conn?.pageInfo?.hasNextPage),
    endCursor: conn?.pageInfo?.endCursor || null,
    errors,
  };
}

export function idsToJql(ids) {
  const clean = ids.filter((id) => /^\d{1,18}$/.test(id));
  if (clean.length === 0) return null;
  return `id in (${clean.join(',')}) AND statusCategory != Done ORDER BY updated DESC`;
}

export const MY_WORK_FALLBACK_JQL = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC';
