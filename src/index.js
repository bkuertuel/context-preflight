import Resolver from '@forge/resolver';
import {
  checkIssue, checkMyWork, checkProject, errorText, markReviewed, resolveIssueKey, resolveProjectKey,
} from './service.js';

// ---------- UI resolvers (issue panel + project page) ----------
const resolver = new Resolver();

resolver.define('getIssuePreflight', async ({ context }) => {
  try {
    return { ok: true, result: await checkIssue(context?.extension?.issue?.key) };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
});

resolver.define('markReviewed', async ({ context }) => {
  try {
    return { ok: true, result: await markReviewed(context?.extension?.issue?.key, context?.accountId) };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
});

resolver.define('getProjectPreflight', async ({ context }) => {
  try {
    return { ok: true, result: await checkProject(context?.extension?.project?.key) };
  } catch (e) {
    return { ok: false, error: errorText(e) };
  }
});

export const handler = resolver.getDefinitions();

// ---------- Rovo actions (also exposed as MCP tools via rovo:mcp) ----------
// They return JSON with a ready-made "report" string. Rovo and external agents read facts from it;
// the app itself never calls a language model.

export async function preflightIssueAction(payload) {
  const key = resolveIssueKey(payload);
  if (!key) {
    return { ok: false, report: 'Please give a Jira work item key such as PROJ-12, or open the work item and ask again.' };
  }
  try {
    const r = await checkIssue(key);
    return {
      ok: true,
      verdict: r.verdict,
      issueKey: r.issueKey,
      baseline: r.baseline,
      findings: r.findings.map(({ rule, severity, title, detail, evidence }) => ({ rule, severity, title, detail, evidence })),
      hiddenAsReviewed: r.acknowledged.length,
      report: r.text,
    };
  } catch (e) {
    return { ok: false, report: errorText(e) };
  }
}

export async function preflightProjectAction(payload) {
  const key = resolveProjectKey(payload);
  if (!key) return { ok: false, report: 'Please give a Jira project key such as PROJ.' };
  try {
    const s = await checkProject(key);
    return { ok: true, totals: s.totals, items: s.items, report: s.text };
  } catch (e) {
    return { ok: false, report: errorText(e) };
  }
}

export async function preflightMyWorkAction(payload, context) {
  try {
    // accountId comes from the Forge context, never from LLM-filled inputs.
    const accountId = context?.principal?.accountId || context?.accountId || payload?.context?.accountId;
    const s = await checkMyWork(accountId);
    return { ok: true, source: s.source, totals: s.totals, items: s.items, report: s.text };
  } catch (e) {
    return { ok: false, report: errorText(e) };
  }
}
