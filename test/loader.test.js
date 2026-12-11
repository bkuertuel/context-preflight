import assert from 'node:assert/strict';
import { test } from 'node:test';
import { idsToJql, MY_WORK_QUERY, parseMyWork, userAri } from '../src/core/graph.js';
import { mapLimit, memoGet, PreflightError, preflightIssue, preflightProject } from '../src/jira/loader.js';
import {
  change, comment, fakeHttp, fieldChange, httpError, link, people, rawIssue, STATUSES, statusChange,
} from './fixtures.js';

const NOW = '2026-12-10T12:00:00.000Z';

function standardRoutes(overrides = []) {
  const issue = rawIssue({
    fields: {
      duedate: '2026-12-30',
      parent: { key: 'PAY-1', fields: { summary: 'Refunds', status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } } },
      issuelinks: [link('inward', 'Blocks', { key: 'API-4', status: 'Done' })],
    },
  });
  const page1 = { values: Array.from({ length: 100 }, (_, i) => change(`2026-11-2${i % 5}T10:00:00.000+0000`, people.sam, [fieldChange('labels', '', `l${i}`)])), isLast: false };
  const page2 = {
    values: [
      change('2026-12-01T10:00:00.000+0000', people.lee, [statusChange('To Do', 'In Progress')]),
      change('2026-12-03T10:00:00.000+0000', people.dana, [fieldChange('description', 'a', 'a\nb')]),
    ],
    isLast: true,
  };
  return [
    ...overrides,
    [/^\/rest\/api\/3\/status$/, STATUSES],
    [/^\/rest\/api\/3\/issue\/PAY-12\?fields=/, issue],
    [/^\/rest\/api\/3\/issue\/PAY-12\/changelog\?startAt=0&/, page1],
    [/^\/rest\/api\/3\/issue\/PAY-12\/changelog\?startAt=100&/, page2],
    [/^\/rest\/api\/3\/issue\/PAY-12\/comment/, { comments: [comment('9', '2026-12-04T10:00:00.000+0000', people.lee, 'Is the refund limit per day?')] }],
    [/^\/rest\/api\/3\/issue\/PAY-1\?fields=summary,status,duedate$/, rawIssue({ key: 'PAY-1', fields: { duedate: '2026-12-20' } })],
    [/^\/rest\/api\/3\/issue\/API-4\/changelog/, { values: [change('2026-12-06T10:00:00.000+0000', people.sam, [statusChange('In Progress', 'Done')])], isLast: true }],
  ];
}

test('loads issue, paged changelog, comments, parent and linked history, then runs the rules', async () => {
  const http = fakeHttp(standardRoutes());
  const r = await preflightIssue(http, 'pay-12', { now: NOW });
  assert.equal(r.issueKey, 'PAY-12');
  assert.equal(r.verdict, 'CHECK');
  assert.deepEqual(r.findings.map((f) => f.rule).sort(), ['DESCRIPTION_CHANGED', 'DUE_AFTER_PARENT', 'OPEN_QUESTION']);
  assert.equal(r.baseline.at, '2026-12-01T10:00:00.000+0000');
  const paths = http.calls.map((c) => c.path);
  assert.ok(paths.some((p) => p.includes('/changelog?startAt=100&')), 'second changelog page requested');
  assert.ok(paths.some((p) => p.startsWith('/rest/api/3/issue/API-4/changelog')), 'linked history requested');
  assert.ok(paths.every((p) => !p.includes('..')), 'no path traversal');
});

test('light mode skips linked histories; ack callback receives the issue', async () => {
  const http = fakeHttp(standardRoutes());
  let seen = null;
  const r = await preflightIssue(http, 'PAY-12', {
    now: NOW,
    light: true,
    ack: async (issue) => {
      seen = issue.id;
      return { at: '2026-12-05T00:00:00.000Z', fingerprints: ['OPEN_QUESTION:9'] };
    },
  });
  assert.equal(seen, '10001');
  assert.ok(!http.calls.some((c) => c.path.startsWith('/rest/api/3/issue/API-4')));
  assert.deepEqual(r.findings.map((f) => f.rule), ['DUE_AFTER_PARENT']);
  assert.equal(r.acknowledged.length, 1);
});

test('bad keys are rejected before any request; missing issues give a friendly error', async () => {
  const http = fakeHttp(standardRoutes());
  await assert.rejects(preflightIssue(http, 'PAY-12/../../x', { now: NOW }), (e) => e instanceof PreflightError && e.code === 'BAD_KEY');
  assert.equal(http.calls.length, 0);
  const http404 = fakeHttp([[/^\/rest\/api\/3\/status$/, STATUSES], [/^\/rest\/api\/3\/issue\/NOPE-1\?/, httpError(404)]]);
  await assert.rejects(preflightIssue(http404, 'NOPE-1', { now: NOW }), /does not exist or you do not have permission/);
});

test('status list not readable: still works with the first status change as baseline', async () => {
  const http = fakeHttp(standardRoutes([[/^\/rest\/api\/3\/status$/, httpError(403)]]));
  const r = await preflightIssue(http, 'PAY-12', { now: NOW, light: true });
  assert.ok(r.baseline);
  assert.ok(r.findings.some((f) => f.rule === 'DESCRIPTION_CHANGED'));
});

test('project scan uses the new JQL search endpoint and survives a failing item', async () => {
  const http = fakeHttp(
    standardRoutes([
      [/^\/rest\/api\/3\/search\/jql$/, (path, body) => {
        assert.equal(body.jql, 'project = "PAY" AND statusCategory != Done ORDER BY statusCategory DESC, updated DESC');
        return { issues: [{ key: 'PAY-12' }, { key: 'PAY-99' }] };
      }],
      [/^\/rest\/api\/3\/issue\/PAY-99\?/, httpError(500)],
    ]),
  );
  const s = await preflightProject(http, 'pay', { now: NOW });
  assert.equal(s.projectKey, 'PAY');
  assert.equal(s.items.length, 1);
  assert.equal(s.items[0].verdict, 'CHECK');
  await assert.rejects(preflightProject(http, 'PAY" OR 1=1', {}), /not a valid project key/);
});

test('memoGet fetches each path once, returns independent copies and retries after errors', async () => {
  let n = 0;
  let fail = true;
  const http = {
    get: async (p) => {
      n += 1;
      if (p === '/boom' && fail) {
        fail = false;
        throw httpError(500);
      }
      return { p, list: [1] };
    },
    post: async () => 'posted',
  };
  const m = memoGet(http);
  const [a, b] = await Promise.all([m.get('/x'), m.get('/x')]);
  a.list.push(2);
  assert.deepEqual(b.list, [1]);
  assert.equal(n, 1);
  await assert.rejects(m.get('/boom'));
  assert.deepEqual(await m.get('/boom'), { p: '/boom', list: [1] });
  assert.equal(await m.post('/y', {}), 'posted');
});

test('mapLimit keeps order and never exceeds the limit', async () => {
  let running = 0;
  let peak = 0;
  const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    running -= 1;
    return x * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14]);
  assert.ok(peak <= 3);
});

test('Teamwork Graph helpers: query name, ARI, parsing, errors in HTTP 200', () => {
  assert.match(MY_WORK_QUERY, /query ctxpreflight_myWorkItems\(/);
  assert.equal(userAri('712020:5fb4febc'), 'ari:cloud:identity::user/712020:5fb4febc');
  assert.equal(userAri('bad id"'), null);
  const parsed = parseMyWork({
    data: {
      atlassianUserAssignedJiraWorkItems: {
        edges: [
          { node: { id: 'ari:cloud:jira:abc-123:issue/10001', title: 'x' } },
          { node: { id: 'ari:cloud:jira:abc-123:issue/10002' } },
          { node: { id: 'ari:cloud:jira:abc-123:issue/10001' } },
          { node: {} },
        ],
        pageInfo: { hasNextPage: true, endCursor: 'c1' },
      },
    },
  });
  assert.deepEqual(parsed, { ids: ['10001', '10002'], hasNextPage: true, endCursor: 'c1', errors: [] });
  assert.deepEqual(parseMyWork({ data: null, errors: [{ message: 'DataFetchingException' }] }).errors, ['DataFetchingException']);
  assert.equal(idsToJql(['10001', '10002; drop']), 'id in (10001) AND statusCategory != Done ORDER BY updated DESC');
  assert.equal(idsToJql([]), null);
});
