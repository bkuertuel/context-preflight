// Use cases shared by the UI resolvers, Rovo actions and MCP tools.
import { buildAck } from './core/preflight.js';
import { normaliseIssueKey, normaliseProjectKey } from './core/text.js';
import { findMyWorkJql, jiraHttp, readAck, writeAck } from './forge/platform.js';
import { PreflightError, preflightIssue, preflightJql, preflightProject } from './jira/loader.js';

export async function checkIssue(issueKey) {
  return preflightIssue(jiraHttp(), issueKey, { ack: (issue) => readAck(issue.id) });
}

export async function checkProject(projectKey) {
  return preflightProject(jiraHttp(), projectKey, { ack: (issue) => readAck(issue.id) });
}

export async function checkMyWork(accountId) {
  const { jql, source } = await findMyWorkJql(accountId);
  const summary = await preflightJql(jiraHttp(), jql, 'My open work', { ack: (issue) => readAck(issue.id) });
  return { ...summary, source };
}

/** "Mark reviewed": new baseline = now, current CHECK/INFO findings hidden until something new happens. */
export async function markReviewed(issueKey, accountId) {
  const result = await checkIssue(issueKey);
  const ack = buildAck(result, accountId, new Date().toISOString());
  await writeAck(result.issueId, ack);
  return checkIssue(issueKey);
}

/** Picks the issue key: explicit input first, then the Jira context Rovo passes along. */
export function resolveIssueKey(payload) {
  return normaliseIssueKey(payload?.issueKey) || normaliseIssueKey(payload?.context?.jira?.issueKey) || null;
}

export function resolveProjectKey(payload) {
  return normaliseProjectKey(payload?.projectKey) || normaliseProjectKey(payload?.context?.jira?.projectKey) || null;
}

export function errorText(e) {
  if (e instanceof PreflightError) return e.message;
  if (e?.status === 401) {
    return 'Jira refused the request (HTTP 401). If you call this tool from an external AI client, open your Atlassian account settings > Connected apps and allow Context Preflight, then try again.';
  }
  console.error(e);
  return 'Context Preflight could not read Jira right now. Please try again in a minute.';
}
