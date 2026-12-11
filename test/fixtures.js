// Builders for Jira REST v3 response shapes (as documented in the Jira Cloud REST API v3 reference).

export const STATUSES = [
  { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
  { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
  { id: '4', name: 'In Review', statusCategory: { key: 'indeterminate' } },
  { id: '5', name: 'Done', statusCategory: { key: 'done' } },
];
const STATUS_BY_NAME = Object.fromEntries(STATUSES.map((s) => [s.name, s]));

export function status(name) {
  const s = STATUS_BY_NAME[name];
  return { id: s.id, name: s.name, statusCategory: s.statusCategory };
}

export const people = {
  dana: { accountId: 'acc-dana', displayName: 'Dana Product' },
  lee: { accountId: 'acc-lee', displayName: 'Lee Dev' },
  sam: { accountId: 'acc-sam', displayName: 'Sam Lead' },
};

export function adfDoc(...paragraphs) {
  return {
    type: 'doc',
    version: 1,
    content: paragraphs.map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })),
  };
}

export function rawIssue(overrides = {}) {
  const { fields = {}, ...rest } = overrides;
  return {
    id: '10001',
    key: 'PAY-12',
    ...rest,
    fields: {
      summary: 'Add refund endpoint',
      issuetype: { name: 'Story', subtask: false },
      status: status('In Progress'),
      created: '2026-11-20T09:00:00.000+0000',
      updated: '2026-12-08T09:00:00.000+0000',
      duedate: null,
      priority: { name: 'Medium' },
      assignee: people.lee,
      description: adfDoc(
        'Customers can request a refund via the API.',
        'Acceptance criteria:',
        'Refund is stored and an email is sent.',
      ),
      parent: null,
      subtasks: [],
      issuelinks: [],
      fixVersions: [],
      ...fields,
    },
  };
}

let historyId = 100;
export function change(at, author, items) {
  historyId += 1;
  return { id: String(historyId), created: at, author, items };
}

export function statusChange(from, to) {
  const f = STATUS_BY_NAME[from];
  const t = STATUS_BY_NAME[to];
  return { field: 'status', fieldtype: 'jira', fieldId: 'status', from: f.id, fromString: f.name, to: t.id, toString: t.name };
}

export function fieldChange(field, fromString, toString, extra = {}) {
  return { field, fieldtype: 'jira', fieldId: field, from: null, fromString, to: null, toString, ...extra };
}

export function comment(id, at, author, text) {
  return { id, created: at, author, body: adfDoc(text) };
}

export function link(direction, type, issue) {
  const types = {
    Blocks: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
    Relates: { name: 'Relates', inward: 'relates to', outward: 'relates to' },
  };
  const other = { key: issue.key, fields: { summary: issue.summary || 'Linked work', status: status(issue.status || 'To Do') } };
  return {
    id: `l-${issue.key}`,
    type: types[type],
    ...(direction === 'inward' ? { inwardIssue: other } : { outwardIssue: other }),
  };
}

/** Fake Jira HTTP client: routes paths to canned responses and records calls. */
export function fakeHttp(routes) {
  const calls = [];
  const handle = (method, path, body) => {
    calls.push({ method, path, body });
    for (const [pattern, response] of routes) {
      if (pattern.test(path)) {
        const value = typeof response === 'function' ? response(path, body) : response;
        if (value instanceof Error) return Promise.reject(value);
        return Promise.resolve(structuredClone(value));
      }
    }
    const err = new Error(`no route for ${path}`);
    err.status = 404;
    return Promise.reject(err);
  };
  return {
    calls,
    get: (path) => handle('GET', path),
    post: (path, body) => handle('POST', path, body),
  };
}

export function httpError(status) {
  const e = new Error(`HTTP ${status}`);
  e.status = status;
  return e;
}
