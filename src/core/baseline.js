// Finds the moment the current plan for an issue was "agreed".
// Everything that changed after that moment is drift the person (or agent) doing the work should know about.
import { isField } from './model.js';

/**
 * Baseline rules, in plain words:
 * - Work has started (status category is "In Progress" or "Done"): baseline = the last time the issue
 *   moved from a "To Do" status into a started status. That is when someone committed to the plan.
 * - Not started yet but put into a sprint: baseline = the last time the sprint field changed
 *   (sprint planning).
 * - Someone pressed "Mark reviewed" later than that: baseline = that review time.
 * - Otherwise: no baseline, drift rules are skipped (nothing was agreed yet).
 *
 * @returns {{at: string, kind: 'work-started'|'sprint-planned'|'reviewed', by?: object}|null}
 */
export function computeBaseline(issue, ack = null) {
  const candidates = [];
  if (issue.statusCategory !== 'new') {
    const started = lastStartTransition(issue);
    if (started) candidates.push({ at: started.at, kind: 'work-started', by: started.author });
    // Created directly in a started status (imports, quick-create on a board column): there is no
    // start transition, so the plan was agreed when the item was created.
    else if (issue.created) candidates.push({ at: afterSetup(issue.created), kind: 'work-started', by: null });
  } else {
    const planned = lastSprintChange(issue);
    if (planned) candidates.push({ at: planned.at, kind: 'sprint-planned', by: planned.author });
    else {
      // Items created inside a sprint carry a sprint value but no sprint entry in the changelog.
      const at = sprintStartWithoutHistory(issue);
      if (at) candidates.push({ at, kind: 'sprint-planned', by: null });
    }
  }
  if (ack?.at) candidates.push({ at: ack.at, kind: 'reviewed', by: ack.by || null });
  if (candidates.length === 0) return null;
  return candidates.reduce((latest, c) => (Date.parse(c.at) > Date.parse(latest.at) ? c : latest));
}

function lastStartTransition(issue) {
  let found = null;
  for (const h of issue.history) {
    for (const item of h.items) {
      if (!isField(item, 'status')) continue;
      const fromNew = item.fromCategory ? item.fromCategory === 'new' : null;
      const toStarted = item.toCategory ? item.toCategory !== 'new' : null;
      if (fromNew === true && toStarted === true) found = h;
    }
  }
  if (found) return found;
  // Status categories unknown (e.g. status list not readable): fall back to the first status change.
  for (const h of issue.history) {
    if (h.items.some((i) => isField(i, 'status') && !i.fromCategory && !i.toCategory)) return h;
  }
  return null;
}

function lastSprintChange(issue) {
  let found = null;
  for (const h of issue.history) {
    if (h.items.some((i) => isField(i, 'sprint') && (i.toString || i.to))) found = h;
  }
  return found;
}

/** Start of the newest started sprint the item is in, but never earlier than the item's creation. */
function sprintStartWithoutHistory(issue) {
  const starts = (issue.sprints || [])
    .filter((s) => (s.state === 'active' || s.state === 'closed') && s.startDate)
    .map((s) => s.startDate)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  if (starts.length === 0) return null;
  const sprintStart = starts[starts.length - 1];
  if (issue.created && Date.parse(issue.created) > Date.parse(sprintStart)) return afterSetup(issue.created);
  return sprintStart;
}

// When the baseline is the creation itself, the first minutes are still setup (the creator or an
// import sets parent, links and fields right after creating). Those edits are not drift.
const SETUP_GRACE_MS = 5 * 60 * 1000;
function afterSetup(created) {
  const t = Date.parse(created);
  return Number.isNaN(t) ? created : new Date(t + SETUP_GRACE_MS).toISOString();
}

/** History entries strictly after the baseline. */
export function changesSince(issue, baseline) {
  if (!baseline) return [];
  const t = Date.parse(baseline.at);
  return issue.history.filter((h) => Date.parse(h.at) > t);
}
