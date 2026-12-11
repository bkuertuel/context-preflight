// The preflight rules. Each rule is a pure function: (ctx) => finding[].
// ctx = { issue, parent, linked, baseline, now }
//   issue    normalised issue (model.js)
//   parent   normalised parent issue or null (needs duedate/status)
//   linked   Map<issueKey, normalised issue with history> for linked issues (may be empty)
//   baseline result of computeBaseline() or null
//   now      Date.parse-able "current time" (injected so tests are deterministic)
import { changesSince } from './baseline.js';
import { isField } from './model.js';
import { containsQuestion, firstQuestion, hasAcceptanceCriteria, lineDelta, shorten } from './text.js';

export const SEVERITY = { STOP: 'stop', CHECK: 'check', INFO: 'info' };
const STALE_DAYS = 14;
const MAX_QUESTIONS = 3;

function finding(rule, severity, title, detail, evidence, fingerprint, ackable = severity !== SEVERITY.STOP) {
  return { rule, severity, title, detail, evidence, fingerprint: `${rule}:${fingerprint}`, ackable };
}

const isDone = (cat) => cat === 'done';

// --- Readiness ---------------------------------------------------------------------------------

export function blockedByOpen({ issue }) {
  if (isDone(issue.statusCategory)) return [];
  return issue.links
    .filter((l) => /blocked by/i.test(l.label) && !isDone(l.statusCategory))
    .map((l) =>
      finding(
        'BLOCKED_BY_OPEN',
        SEVERITY.STOP,
        `Blocked by ${l.key}, which is still ${l.statusName || 'open'}`,
        `${l.key} "${shorten(l.summary, 80)}" blocks this work item and is not done.`,
        [{ kind: 'issue', key: l.key, status: l.statusName }],
        l.key,
      ),
    );
}

export function openQuestions({ issue }) {
  const out = [];
  const comments = issue.comments;
  for (let i = 0; i < comments.length; i += 1) {
    const c = comments[i];
    if (!containsQuestion(c.text)) continue;
    const askedBy = c.author?.accountId;
    const answered = comments.slice(i + 1).some((later) => later.author?.accountId && later.author.accountId !== askedBy);
    if (answered) continue;
    out.push(
      finding(
        'OPEN_QUESTION',
        SEVERITY.CHECK,
        `Unanswered question from ${c.author?.displayName || 'someone'}`,
        `"${firstQuestion(c.text)}" – no one else has commented since.`,
        [{ kind: 'comment', id: c.id, at: c.at, by: c.author?.displayName }],
        c.id,
      ),
    );
  }
  // Newest questions first, capped so a noisy thread does not flood the panel.
  return out.reverse().slice(0, MAX_QUESTIONS);
}

export function missingDescription({ issue }) {
  if (issue.isSubtask) return [];
  if ((issue.descriptionText || '').trim().length >= 20) return [];
  return [
    finding(
      'MISSING_DESCRIPTION',
      SEVERITY.CHECK,
      'No real description',
      'The description is empty or shorter than 20 characters, so the expected outcome is not written down.',
      [],
      'empty',
    ),
  ];
}

export function missingAcceptanceCriteria({ issue }) {
  if (issue.isSubtask || isDone(issue.statusCategory)) return [];
  const text = issue.descriptionText || '';
  if (text.trim().length < 20 || hasAcceptanceCriteria(text)) return [];
  return [
    finding(
      'NO_ACCEPTANCE_CRITERIA',
      SEVERITY.INFO,
      'No acceptance criteria found',
      'The description has no "Acceptance criteria" section, checklist, or Given/When/Then steps.',
      [],
      'none',
    ),
  ];
}

// --- Contradictions ------------------------------------------------------------------------------

export function dueAfterParent({ issue, parent }) {
  if (!parent?.duedate || !issue.duedate || isDone(issue.statusCategory)) return [];
  if (issue.duedate <= parent.duedate) return [];
  return [
    finding(
      'DUE_AFTER_PARENT',
      SEVERITY.CHECK,
      `Due ${issue.duedate}, after its parent ${parent.key} (due ${parent.duedate})`,
      'The plan contradicts itself: this item cannot finish before the work it belongs to is due.',
      [{ kind: 'issue', key: parent.key, due: parent.duedate }],
      `${issue.duedate}|${parent.duedate}`,
    ),
  ];
}

export function parentClosed({ issue, parent }) {
  const p = parent || issue.parent;
  if (!p || isDone(issue.statusCategory) || !isDone(p.statusCategory)) return [];
  return [
    finding(
      'PARENT_CLOSED',
      SEVERITY.CHECK,
      `Parent ${p.key} is already ${p.statusName || 'done'}`,
      'The work this item belongs to is closed. Check whether this item is still needed.',
      [{ kind: 'issue', key: p.key, status: p.statusName }],
      p.key,
    ),
  ];
}

export function doneWithOpenSubtasks({ issue }) {
  if (!isDone(issue.statusCategory)) return [];
  const open = issue.subtasks.filter((s) => !isDone(s.statusCategory));
  if (open.length === 0) return [];
  return [
    finding(
      'DONE_WITH_OPEN_SUBTASKS',
      SEVERITY.STOP,
      `Marked ${issue.statusName || 'done'} but ${open.length} subtask(s) are open`,
      `Open: ${open.map((s) => s.key).join(', ')}.`,
      open.map((s) => ({ kind: 'issue', key: s.key, status: s.statusName })),
      open.map((s) => s.key).join(','),
    ),
  ];
}

// --- Drift since baseline ------------------------------------------------------------------------

function sinceText(baseline) {
  const day = String(baseline.at).slice(0, 10);
  if (baseline.kind === 'work-started') return `since work started (${day})`;
  if (baseline.kind === 'sprint-planned') return `since sprint planning (${day})`;
  return `since it was last reviewed (${day})`;
}

function editors(entries) {
  return [...new Set(entries.map((e) => e.author?.displayName || 'Unknown user'))];
}

export function descriptionChanged({ issue, baseline }) {
  const entries = changesSince(issue, baseline).filter((h) => h.items.some((i) => isField(i, 'description')));
  if (entries.length === 0) return [];
  const first = entries[0].items.find((i) => isField(i, 'description'));
  const last = entries[entries.length - 1].items.find((i) => isField(i, 'description'));
  const delta = lineDelta(first.fromString, last.toString);
  const who = editors(entries);
  const sample = delta.addedLines[0] ? ` First new line: "${shorten(delta.addedLines[0], 90)}".` : '';
  return [
    finding(
      'DESCRIPTION_CHANGED',
      SEVERITY.CHECK,
      `Description edited ${entries.length}× ${sinceText(baseline)}`,
      `${delta.added} line(s) added, ${delta.removed} removed by ${who.join(', ')}.${sample}`,
      entries.map((e) => ({ kind: 'change', at: e.at, by: e.author?.displayName, field: 'description' })),
      entries[entries.length - 1].id,
    ),
  ];
}

export function summaryChanged({ issue, baseline }) {
  return simpleFieldDrift(issue, baseline, 'summary', 'SUMMARY_CHANGED', SEVERITY.INFO, (from, to) => `Title changed from "${shorten(from, 60)}" to "${shorten(to, 60)}"`);
}

export function fixVersionChanged({ issue, baseline }) {
  return simpleFieldDrift(issue, baseline, 'fixVersions', 'FIX_VERSION_CHANGED', SEVERITY.INFO, (from, to) => {
    if (from && to) return `Fix version changed from ${from} to ${to}`;
    if (to) return `Fix version ${to} added`;
    return `Fix version ${from} removed`;
  });
}

export function parentChanged({ issue, baseline }) {
  return simpleFieldDrift(issue, baseline, 'parent', 'PARENT_CHANGED', SEVERITY.CHECK, (from, to) => {
    if (from && to) return `Moved from parent ${from} to ${to}`;
    if (to) return `Now belongs to ${to}`;
    return `Removed from parent ${from}`;
  });
}

function simpleFieldDrift(issue, baseline, concept, rule, severity, describe) {
  const out = [];
  // Jira can record one change twice under different field names (e.g. "Epic Link" and
  // "IssueParentAssociation" for the same new parent). Report it once.
  const seen = new Set();
  for (const h of changesSince(issue, baseline)) {
    for (const item of h.items) {
      if (!isField(item, concept)) continue;
      const dedupeKey = `${describe(item.fromString, item.toString)}|${String(h.at).slice(0, 16)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push(
        finding(
          rule,
          severity,
          describe(item.fromString, item.toString),
          `${h.author?.displayName || 'Someone'} changed this ${sinceText(baseline)}, on ${String(h.at).slice(0, 10)}.`,
          [{ kind: 'change', at: h.at, by: h.author?.displayName, field: concept }],
          h.id,
        ),
      );
    }
  }
  return out;
}

const PRIORITY_ORDER = ['lowest', 'low', 'minor', 'medium', 'major', 'high', 'critical', 'highest', 'blocker'];

export function priorityChanged({ issue, baseline }) {
  const out = [];
  for (const h of changesSince(issue, baseline)) {
    for (const item of h.items) {
      if (!isField(item, 'priority')) continue;
      const from = PRIORITY_ORDER.indexOf(String(item.fromString || '').toLowerCase());
      const to = PRIORITY_ORDER.indexOf(String(item.toString || '').toLowerCase());
      const raised = from >= 0 && to >= 0 && to > from;
      out.push(
        finding(
          raised ? 'PRIORITY_RAISED' : 'PRIORITY_CHANGED',
          raised ? SEVERITY.CHECK : SEVERITY.INFO,
          `Priority ${raised ? 'raised' : 'changed'} from ${item.fromString || 'none'} to ${item.toString || 'none'}`,
          `${h.author?.displayName || 'Someone'} changed it ${sinceText(baseline)}.`,
          [{ kind: 'change', at: h.at, by: h.author?.displayName, field: 'priority' }],
          h.id,
        ),
      );
    }
  }
  return out;
}

export function dueDateChanged({ issue, baseline }) {
  const out = [];
  for (const h of changesSince(issue, baseline)) {
    for (const item of h.items) {
      if (!isField(item, 'duedate')) continue;
      const from = normDate(item.from || item.fromString);
      const to = normDate(item.to || item.toString);
      let severity = SEVERITY.INFO;
      let title;
      if (!from && to) {
        severity = SEVERITY.CHECK;
        title = `Deadline added: due ${to}`;
      } else if (from && to && to < from) {
        severity = SEVERITY.CHECK;
        title = `Deadline moved earlier: ${from} → ${to}`;
      } else if (from && to) {
        title = `Deadline moved later: ${from} → ${to}`;
      } else {
        title = `Deadline ${from} removed`;
      }
      out.push(
        finding(
          'DUE_DATE_CHANGED',
          severity,
          title,
          `${h.author?.displayName || 'Someone'} changed it ${sinceText(baseline)}.`,
          [{ kind: 'change', at: h.at, by: h.author?.displayName, field: 'duedate' }],
          h.id,
        ),
      );
    }
  }
  return out;
}

function normDate(value) {
  if (!value) return null;
  const m = String(value).match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
}

export function linkedReopened({ issue, linked, baseline }) {
  if (!baseline || !linked) return [];
  const out = [];
  for (const link of issue.links) {
    const other = linked.get(link.key);
    if (!other) continue;
    for (const h of changesSince(other, baseline)) {
      const reopen = h.items.find((i) => isField(i, 'status') && i.fromCategory === 'done' && i.toCategory && i.toCategory !== 'done');
      if (!reopen) continue;
      out.push(
        finding(
          'LINKED_REOPENED',
          SEVERITY.CHECK,
          `${link.key} (${link.label} this) was reopened`,
          `${h.author?.displayName || 'Someone'} moved it from ${reopen.fromString} back to ${reopen.toString} on ${String(h.at).slice(0, 10)}, ${sinceText(baseline)}.`,
          [{ kind: 'issue', key: link.key, at: h.at, by: h.author?.displayName }],
          `${link.key}:${h.id}`,
        ),
      );
    }
  }
  return out;
}

export function staleInProgress({ issue, now }) {
  if (issue.statusCategory !== 'indeterminate' || !issue.updated) return [];
  const days = Math.floor((Date.parse(now) - Date.parse(issue.updated)) / 86400000);
  if (days < STALE_DAYS) return [];
  return [
    finding(
      'STALE_IN_PROGRESS',
      SEVERITY.INFO,
      `In progress but untouched for ${days} days`,
      'Nothing on this work item changed for two weeks or more. The context may have moved on elsewhere.',
      [],
      String(issue.updated).slice(0, 10),
    ),
  ];
}

export const RULES = [
  blockedByOpen,
  doneWithOpenSubtasks,
  openQuestions,
  missingDescription,
  missingAcceptanceCriteria,
  dueAfterParent,
  parentClosed,
  descriptionChanged,
  summaryChanged,
  priorityChanged,
  dueDateChanged,
  fixVersionChanged,
  parentChanged,
  linkedReopened,
  staleInProgress,
];

export function runRules(ctx) {
  return RULES.flatMap((rule) => rule(ctx));
}
