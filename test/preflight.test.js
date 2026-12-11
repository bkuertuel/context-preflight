import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normaliseIssue, statusCategoryMap } from '../src/core/model.js';
import { buildAck, preflight, summariseProject } from '../src/core/preflight.js';
import { severityAppearance, verdictAppearance, verdictHeadline } from '../src/frontend/labels.js';
import { change, comment, fieldChange, link, people, rawIssue, STATUSES, statusChange } from './fixtures.js';

const cats = statusCategoryMap(STATUSES);
const NOW = '2026-12-10T12:00:00.000Z';

function build({ fields = {}, comments = [], extraHistory = [] } = {}) {
  return normaliseIssue(
    rawIssue({ fields }),
    [change('2026-12-01T10:00:00.000+0000', people.lee, [statusChange('To Do', 'In Progress')]), ...extraHistory],
    comments,
    cats,
  );
}

test('verdict GO with a readable report', () => {
  const r = preflight({ issue: build(), now: NOW });
  assert.equal(r.verdict, 'GO');
  assert.equal(r.issueId, '10001');
  assert.match(r.text, /^PAY-12 "Add refund endpoint" – GO/);
  assert.match(r.text, /Baseline: work started on 2026-12-01 by Lee Dev\./);
  assert.match(r.text, /No findings\./);
});

test('verdict CHECK, then "Mark reviewed" hides the reviewed findings until something new happens', () => {
  const issue = build({
    comments: [comment('7', '2026-12-02T10:00:00.000+0000', people.lee, 'Do we refund shipping costs?')],
    extraHistory: [change('2026-12-03T10:00:00.000+0000', people.dana, [fieldChange('description', 'a', 'a\nb')])],
  });
  const first = preflight({ issue, now: NOW });
  assert.equal(first.verdict, 'CHECK');
  assert.deepEqual(first.findings.map((f) => f.rule).sort(), ['DESCRIPTION_CHANGED', 'OPEN_QUESTION']);

  const ack = buildAck(first, 'acc-lee', '2026-12-09T00:00:00.000Z');
  assert.equal(ack.fingerprints.length, 2);
  assert.equal(ack.by, null); // no account id is stored
  assert.ok(!JSON.stringify(ack).includes('acc-lee'));
  const second = preflight({ issue, ack, now: NOW });
  assert.equal(second.verdict, 'GO');
  assert.equal(second.acknowledged.length, 1); // the open question (state finding) is hidden
  assert.equal(second.baseline.kind, 'reviewed'); // the description edit is before the new baseline
  assert.match(second.text, /1 earlier finding\(s\) were reviewed and are hidden/);

  // A new edit after the review brings the verdict back to CHECK.
  issue.history.push(...build({ extraHistory: [change('2026-12-09T08:00:00.000+0000', people.sam, [fieldChange('description', 'a\nb', 'a\nb\nc')])] }).history.slice(1));
  const third = preflight({ issue, ack, now: NOW });
  assert.equal(third.verdict, 'CHECK');
  assert.match(third.findings[0].detail, /by Sam Lead/);
});

test('STOP findings sort first and are never hidden by a review', () => {
  const issue = build({
    fields: { issuelinks: [link('inward', 'Blocks', { key: 'PAY-9', status: 'To Do' })], description: null },
  });
  const r = preflight({ issue, now: NOW });
  assert.equal(r.verdict, 'STOP');
  assert.equal(r.findings[0].severity, 'stop');
  const ack = buildAck(r, 'acc-lee', NOW);
  assert.ok(!ack.fingerprints.some((f) => f.startsWith('BLOCKED_BY_OPEN')));
  const again = preflight({ issue, ack, now: NOW });
  assert.equal(again.verdict, 'STOP');
  assert.deepEqual(again.findings.map((f) => f.rule), ['BLOCKED_BY_OPEN']);
});

test('no baseline is explained in the report', () => {
  const issue = normaliseIssue(rawIssue({ fields: { status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } } } }), [], [], cats);
  const r = preflight({ issue, now: NOW });
  assert.equal(r.baseline, null);
  assert.match(r.text, /Baseline: none yet/);
});

test('project summary orders STOP, CHECK, GO and counts them', () => {
  const mk = (key, verdict, n) => ({ issueKey: key, summary: key, status: 'In Progress', verdict, counts: {}, findings: Array.from({ length: n }, (_, i) => ({ title: `${key} finding ${i}` })) });
  const s = summariseProject('PAY', [mk('PAY-3', 'GO', 0), mk('PAY-1', 'CHECK', 1), mk('PAY-2', 'STOP', 2), mk('PAY-4', 'CHECK', 3)]);
  assert.deepEqual(s.items.map((i) => i.issueKey), ['PAY-2', 'PAY-4', 'PAY-1', 'PAY-3']);
  assert.deepEqual(s.totals, { STOP: 1, CHECK: 2, GO: 1 });
  assert.match(s.text, /^Project PAY: 4 open work item\(s\) checked – 1 STOP, 2 CHECK, 1 GO\./);
  assert.match(s.text, /- PAY-2 STOP: PAY-2 finding 0 \(\+1 more\)/);
  assert.doesNotMatch(s.text, /PAY-3/);
});

test('UI labels', () => {
  assert.equal(verdictAppearance('STOP'), 'removed');
  assert.equal(verdictAppearance('x'), 'default');
  assert.equal(severityAppearance('check'), 'moved');
  assert.match(verdictHeadline('CHECK'), /review/);
});
