import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBaseline } from '../src/core/baseline.js';
import { normaliseIssue, statusCategoryMap } from '../src/core/model.js';
import { runRules } from '../src/core/rules.js';
import {
  adfDoc, change, comment, fieldChange, link, people, rawIssue, STATUSES, statusChange,
} from './fixtures.js';

const cats = statusCategoryMap(STATUSES);
const NOW = '2026-12-10T12:00:00.000Z';
const STARTED = '2026-12-01T10:00:00.000+0000';

function issueWith({ fields = {}, histories = [], comments = [] } = {}) {
  return normaliseIssue(rawIssue({ fields }), histories, comments, cats);
}
const started = () => change(STARTED, people.lee, [statusChange('To Do', 'In Progress')]);

function rulesFor(issue, extra = {}) {
  const baseline = computeBaseline(issue, extra.ack || null);
  return runRules({ issue, parent: extra.parent || null, linked: extra.linked || new Map(), baseline, now: NOW });
}
const ids = (findings) => findings.map((f) => f.rule).sort();

test('a clean, started issue has no findings', () => {
  assert.deepEqual(rulesFor(issueWith({ histories: [started()] })), []);
});

test('baseline: work started, sprint planning, review, none', () => {
  const a = issueWith({ histories: [change('2026-11-28T10:00:00.000+0000', people.sam, [statusChange('To Do', 'In Progress')]), change('2026-11-29T10:00:00.000+0000', people.lee, [statusChange('In Progress', 'To Do')]), started()] });
  assert.deepEqual({ at: computeBaseline(a).at, kind: computeBaseline(a).kind }, { at: STARTED, kind: 'work-started' });

  const todo = issueWith({
    fields: { status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } } },
    histories: [change('2026-12-02T08:00:00.000+0000', people.sam, [fieldChange('Sprint', '', 'Sprint 14', { fieldId: 'customfield_10020', to: '14' })])],
  });
  assert.equal(computeBaseline(todo).kind, 'sprint-planned');

  const reviewed = computeBaseline(a, { at: '2026-12-05T00:00:00.000Z', by: { accountId: 'acc-lee' } });
  assert.equal(reviewed.kind, 'reviewed');

  const fresh = issueWith({ fields: { status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } } } });
  assert.equal(computeBaseline(fresh), null);
});

test('baseline without history: sprint start date, or creation for items created already started', () => {
  // Found on a real site: items created directly inside a sprint have a sprint value but no sprint entry in the changelog.
  const inSprint = issueWith({
    fields: {
      status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
      created: '2026-11-20T09:00:00.000+0000',
      customfield_10020: [
        { id: 3, name: 'Sprint 13', state: 'closed', startDate: '2026-11-10T00:00:00.000Z' },
        { id: 4, name: 'Sprint 14', state: 'active', startDate: '2026-12-01T00:00:00.000Z' },
      ],
    },
  });
  const b = computeBaseline(inSprint);
  assert.deepEqual({ at: b.at, kind: b.kind }, { at: '2026-12-01T00:00:00.000Z', kind: 'sprint-planned' });

  // Added to a sprint that had already started: the plan was agreed when the item was created.
  const lateJoiner = issueWith({
    fields: {
      status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
      created: '2026-12-03T09:00:00.000+0000',
      customfield_10020: [{ id: 4, name: 'Sprint 14', state: 'active', startDate: '2026-12-01T00:00:00.000Z' }],
    },
  });
  // Five minutes of setup grace: edits right after creation are not drift.
  assert.equal(computeBaseline(lateJoiner).at, '2026-12-03T09:05:00.000Z');

  // A future sprint has not been planned yet.
  const future = issueWith({
    fields: {
      status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
      customfield_10020: [{ id: 5, name: 'Sprint 15', state: 'future' }],
    },
  });
  assert.equal(computeBaseline(future), null);

  // Created directly in a started status (imports, quick-create on a board column): no start transition exists.
  const bornStarted = issueWith({ fields: { created: '2026-11-25T09:00:00.000+0000' } });
  const s = computeBaseline(bornStarted);
  assert.deepEqual({ at: s.at, kind: s.kind }, { at: '2026-11-25T09:05:00.000Z', kind: 'work-started' });

  // Jira records a new parent twice ("Epic Link" and "IssueParentAssociation"): one finding, not two.
  const moved = issueWith({
    histories: [
      started(),
      change('2026-12-06T10:00:00.000+0000', people.sam, [fieldChange('Epic Link', '', 'PAY-2', { fieldId: 'customfield_10014' })]),
      change('2026-12-06T10:00:01.000+0000', people.sam, [fieldChange('IssueParentAssociation', '', 'PAY-2')]),
    ],
  });
  assert.deepEqual(ids(rulesFor(moved)), ['PARENT_CHANGED']);
});

test('open blocker is a STOP that cannot be acknowledged; done blocker is ignored', () => {
  const issue = issueWith({
    histories: [started()],
    fields: {
      issuelinks: [
        link('inward', 'Blocks', { key: 'PAY-9', status: 'In Progress', summary: 'Payment provider contract' }),
        link('inward', 'Blocks', { key: 'PAY-8', status: 'Done' }),
        link('outward', 'Blocks', { key: 'PAY-20', status: 'To Do' }),
      ],
    },
  });
  const f = rulesFor(issue);
  assert.deepEqual(ids(f), ['BLOCKED_BY_OPEN']);
  assert.equal(f[0].severity, 'stop');
  assert.equal(f[0].ackable, false);
  assert.match(f[0].title, /PAY-9/);
});

test('unanswered questions are found, answered ones and own follow-ups are not', () => {
  const issue = issueWith({
    histories: [started()],
    comments: [
      comment('1', '2026-12-02T10:00:00.000+0000', people.lee, 'Should refunds be partial?'),
      comment('2', '2026-12-02T11:00:00.000+0000', people.dana, 'Yes, partial refunds are allowed.'),
      comment('3', '2026-12-03T10:00:00.000+0000', people.lee, 'Which currency do we refund in?'),
      comment('4', '2026-12-03T12:00:00.000+0000', people.lee, 'Bumping this.'),
      comment('5', '2026-12-04T10:00:00.000+0000', people.lee, 'See https://wiki.example/x?y=1'),
    ],
  });
  const f = rulesFor(issue);
  assert.deepEqual(ids(f), ['OPEN_QUESTION']);
  assert.match(f[0].detail, /Which currency do we refund in\?/);
  assert.equal(f[0].fingerprint, 'OPEN_QUESTION:3');
});

test('description edited after work started is reported once with line delta and editors', () => {
  const issue = issueWith({
    histories: [
      change('2026-11-25T10:00:00.000+0000', people.dana, [fieldChange('description', null, 'old')]),
      started(),
      change('2026-12-03T10:00:00.000+0000', people.dana, [fieldChange('description', 'Refund via API\nEmail sent', 'Refund via API\nEmail sent\nPartial refunds allowed')]),
      change('2026-12-04T10:00:00.000+0000', people.sam, [fieldChange('description', 'Refund via API\nEmail sent\nPartial refunds allowed', 'Refund via API\nPartial refunds allowed\nAudit log entry required')]),
    ],
  });
  const f = rulesFor(issue);
  assert.deepEqual(ids(f), ['DESCRIPTION_CHANGED']);
  assert.match(f[0].title, /edited 2× since work started \(2026-12-01\)/);
  assert.match(f[0].detail, /2 line\(s\) added, 1 removed by Dana Product, Sam Lead/);
  assert.equal(f[0].evidence.length, 2);
});

test('priority, due date, fix version, parent and summary drift', () => {
  const issue = issueWith({
    histories: [
      started(),
      change('2026-12-02T10:00:00.000+0000', people.sam, [fieldChange('priority', 'Medium', 'High')]),
      change('2026-12-02T11:00:00.000+0000', people.sam, [fieldChange('duedate', '2026-12-20', '2026-12-15', { from: '2026-12-20', to: '2026-12-15' })]),
      change('2026-12-03T10:00:00.000+0000', people.sam, [fieldChange('Fix Version', null, '2.4', { fieldId: 'fixVersions' })]),
      change('2026-12-03T11:00:00.000+0000', people.sam, [fieldChange('IssueParentAssociation', 'PAY-1', 'PAY-2', { fieldId: 'parent' })]),
      change('2026-12-04T10:00:00.000+0000', people.sam, [fieldChange('summary', 'Add refund endpoint', 'Add partial refund endpoint')]),
      change('2026-12-05T10:00:00.000+0000', people.sam, [fieldChange('priority', 'High', 'Low')]),
      change('2026-12-05T11:00:00.000+0000', people.sam, [fieldChange('duedate', '2026-12-15', '2026-12-22', { from: '2026-12-15', to: '2026-12-22' })]),
    ],
  });
  const f = rulesFor(issue);
  const byRule = Object.groupBy(f, (x) => x.rule);
  assert.equal(byRule.PRIORITY_RAISED[0].severity, 'check');
  assert.equal(byRule.PRIORITY_CHANGED[0].severity, 'info');
  assert.equal(byRule.DUE_DATE_CHANGED.length, 2);
  assert.match(byRule.DUE_DATE_CHANGED[0].title, /moved earlier: 2026-12-20 → 2026-12-15/);
  assert.equal(byRule.DUE_DATE_CHANGED[0].severity, 'check');
  assert.equal(byRule.DUE_DATE_CHANGED[1].severity, 'info');
  assert.match(byRule.FIX_VERSION_CHANGED[0].title, /Fix version 2.4 added/);
  assert.match(byRule.PARENT_CHANGED[0].title, /Moved from parent PAY-1 to PAY-2/);
  assert.match(byRule.SUMMARY_CHANGED[0].title, /partial refund/);
});

test('changes before the baseline or after a review are not drift', () => {
  const histories = [
    change('2026-11-25T10:00:00.000+0000', people.sam, [fieldChange('priority', 'Low', 'High')]),
    started(),
    change('2026-12-02T10:00:00.000+0000', people.sam, [fieldChange('priority', 'Medium', 'High')]),
  ];
  const issue = issueWith({ histories });
  assert.deepEqual(ids(rulesFor(issue)), ['PRIORITY_RAISED']);
  assert.deepEqual(ids(rulesFor(issue, { ack: { at: '2026-12-03T00:00:00.000Z' } })), []);
});

test('contradictions: due after parent, closed parent, done with open subtasks', () => {
  const issue = issueWith({
    histories: [started()],
    fields: { duedate: '2026-12-30', parent: { key: 'PAY-1', fields: { summary: 'Refunds', status: { name: 'Done', statusCategory: { key: 'done' } } } } },
  });
  const parent = { key: 'PAY-1', duedate: '2026-12-20', statusName: 'Done', statusCategory: 'done' };
  assert.deepEqual(ids(rulesFor(issue, { parent })), ['DUE_AFTER_PARENT', 'PARENT_CLOSED']);

  const done = issueWith({
    fields: {
      status: { id: '5', name: 'Done', statusCategory: { key: 'done' } },
      subtasks: [
        { key: 'PAY-13', fields: { summary: 'tests', status: { name: 'To Do', statusCategory: { key: 'new' } } } },
        { key: 'PAY-14', fields: { summary: 'docs', status: { name: 'Done', statusCategory: { key: 'done' } } } },
      ],
    },
  });
  const f = rulesFor(done);
  assert.deepEqual(ids(f), ['DONE_WITH_OPEN_SUBTASKS']);
  assert.match(f[0].detail, /PAY-13/);
  assert.doesNotMatch(f[0].detail, /PAY-14/);
});

test('missing description and missing acceptance criteria', () => {
  assert.deepEqual(ids(rulesFor(issueWith({ histories: [started()], fields: { description: null } }))), ['MISSING_DESCRIPTION']);
  const vague = issueWith({ histories: [started()], fields: { description: adfDoc('Build the refund feature like we discussed.') } });
  const f = rulesFor(vague);
  assert.deepEqual(ids(f), ['NO_ACCEPTANCE_CRITERIA']);
  assert.equal(f[0].severity, 'info');
  const sub = issueWith({ fields: { description: null, issuetype: { name: 'Sub-task', subtask: true } } });
  assert.deepEqual(ids(rulesFor(sub)), []);
});

test('linked work item reopened after the baseline', () => {
  const issue = issueWith({
    histories: [started()],
    fields: { issuelinks: [link('outward', 'Relates', { key: 'API-4', status: 'In Progress' })] },
  });
  const linkedIssue = normaliseIssue(rawIssue({ key: 'API-4' }), [
    change('2026-11-30T10:00:00.000+0000', people.sam, [statusChange('In Progress', 'Done')]),
    change('2026-12-06T10:00:00.000+0000', people.sam, [statusChange('Done', 'In Progress')]),
  ], [], cats);
  const f = rulesFor(issue, { linked: new Map([['API-4', linkedIssue]]) });
  assert.deepEqual(ids(f), ['LINKED_REOPENED']);
  assert.match(f[0].title, /API-4 \(relates to this\) was reopened/);
  assert.match(f[0].detail, /from Done back to In Progress on 2026-12-06/);
});

test('stale in progress after 14 days without updates', () => {
  const issue = issueWith({ histories: [started()], fields: { updated: '2026-11-20T09:00:00.000+0000' } });
  const f = rulesFor(issue);
  assert.deepEqual(ids(f), ['STALE_IN_PROGRESS']);
  assert.match(f[0].title, /untouched for 20 days/);
});
