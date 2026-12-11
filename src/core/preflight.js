// Combines baseline + rules into one explainable verdict for humans and agents.
import { computeBaseline } from './baseline.js';
import { runRules, SEVERITY } from './rules.js';

export const VERDICT = { GO: 'GO', CHECK: 'CHECK', STOP: 'STOP' };
const ORDER = { stop: 0, check: 1, info: 2 };

/**
 * @param {object} input
 * @param {object} input.issue   normalised issue
 * @param {object} [input.parent] normalised parent (optional)
 * @param {Map}    [input.linked] linked issues with history (optional)
 * @param {object} [input.ack]   { at, by, fingerprints[] } from "Mark reviewed"
 * @param {string} input.now     ISO time
 */
export function preflight({ issue, parent = null, linked = new Map(), ack = null, now }) {
  const baseline = computeBaseline(issue, ack);
  const all = runRules({ issue, parent, linked, baseline, now });
  const acked = new Set(ack?.fingerprints || []);
  const findings = [];
  const acknowledged = [];
  for (const f of all) {
    if (f.ackable && acked.has(f.fingerprint)) acknowledged.push(f);
    else findings.push(f);
  }
  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const counts = {
    stop: findings.filter((f) => f.severity === SEVERITY.STOP).length,
    check: findings.filter((f) => f.severity === SEVERITY.CHECK).length,
    info: findings.filter((f) => f.severity === SEVERITY.INFO).length,
  };
  const verdict = counts.stop > 0 ? VERDICT.STOP : counts.check > 0 ? VERDICT.CHECK : VERDICT.GO;
  const result = {
    issueKey: issue.key,
    issueId: issue.id,
    summary: issue.summary,
    status: issue.statusName,
    verdict,
    baseline,
    counts,
    findings,
    acknowledged,
    checkedAt: now,
  };
  result.text = toText(result);
  return result;
}

const VERDICT_MEANING = {
  GO: 'nothing in the surrounding context argues against working on it now',
  CHECK: 'the context changed or has open points; read the findings before continuing',
  STOP: 'something blocks this work or contradicts its status; resolve it first',
};

/** Plain-text report. Agents quote this; it contains only facts read from Jira. */
export function toText(r) {
  const lines = [];
  lines.push(`${r.issueKey} "${r.summary}" – ${r.verdict}: ${VERDICT_MEANING[r.verdict]}.`);
  if (r.baseline) {
    const label = { 'work-started': 'work started', 'sprint-planned': 'sprint planning', reviewed: 'last review' }[r.baseline.kind];
    lines.push(`Baseline: ${label} on ${String(r.baseline.at).slice(0, 10)}${r.baseline.by?.displayName ? ` by ${r.baseline.by.displayName}` : ''}.`);
  } else {
    lines.push('Baseline: none yet (not started and not in a sprint), so change tracking is skipped.');
  }
  if (r.findings.length === 0) lines.push('No findings.');
  for (const f of r.findings) lines.push(`- [${f.severity.toUpperCase()}] ${f.title}. ${f.detail}`);
  if (r.acknowledged.length > 0) lines.push(`${r.acknowledged.length} earlier finding(s) were reviewed and are hidden.`);
  return lines.join('\n');
}

/** Builds the record stored when someone presses "Mark reviewed". STOP findings cannot be acknowledged. */
// Privacy by design: the stored record holds only a time and finding fingerprints – no account id or
// any other personal data. (The second parameter is kept for callers; it is deliberately not stored.)
export function buildAck(result, _accountId, nowIso) {
  const fingerprints = [...result.findings, ...result.acknowledged].filter((f) => f.ackable).map((f) => f.fingerprint);
  return { at: nowIso, by: null, fingerprints: [...new Set(fingerprints)] };
}

/** Project overview: worst first, then by number of findings. */
export function summariseProject(projectKey, results) {
  const rank = { STOP: 0, CHECK: 1, GO: 2 };
  const sorted = [...results].sort(
    (a, b) => rank[a.verdict] - rank[b.verdict] || b.findings.length - a.findings.length || a.issueKey.localeCompare(b.issueKey),
  );
  const totals = { STOP: 0, CHECK: 0, GO: 0 };
  for (const r of results) totals[r.verdict] += 1;
  const lines = [`Project ${projectKey}: ${results.length} open work item(s) checked – ${totals.STOP} STOP, ${totals.CHECK} CHECK, ${totals.GO} GO.`];
  for (const r of sorted.filter((x) => x.verdict !== 'GO')) {
    const top = r.findings[0];
    lines.push(`- ${r.issueKey} ${r.verdict}: ${top ? top.title : ''}${r.findings.length > 1 ? ` (+${r.findings.length - 1} more)` : ''}`);
  }
  return {
    projectKey,
    totals,
    items: sorted.map((r) => ({
      issueKey: r.issueKey,
      summary: r.summary,
      status: r.status,
      verdict: r.verdict,
      counts: r.counts,
      topFinding: r.findings[0]?.title || null,
    })),
    text: lines.join('\n'),
  };
}
