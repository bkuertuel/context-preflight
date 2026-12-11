// Offline manifest check against the rules in the Forge manifest reference (read 10.12.2026):
// rovo:mcp https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/
// action   https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/
// rovo:agent https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/
// jira:issuePanel / jira:projectPage reference pages.
// This is NOT a replacement for "forge lint"; it catches the mistakes we can see offline.
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

const m = parse(readFileSync('manifest.yml', 'utf8'));
const errors = [];
const ok = [];
const KEY = /^[a-zA-Z0-9_-]+$/;
const mods = m.modules || {};
const resources = new Map((m.resources || []).map((r) => [r.key, r.path]));
const functions = new Map((mods.function || []).map((f) => [f.key, f.handler]));
const actions = new Map((mods.action || []).map((a) => [a.key, a]));
const indexSrc = readFileSync('src/index.js', 'utf8');

function check(cond, msg) {
  (cond ? ok : errors).push(msg);
}

// Every module key valid and unique.
const allKeys = Object.values(mods).flat().map((x) => x.key);
for (const k of allKeys) check(KEY.test(k), `key "${k}" matches ${KEY}`);
check(new Set(allKeys).size === allKeys.length, 'module keys are unique');

// Resources exist on disk.
for (const [key, path] of resources) check(existsSync(path), `resource ${key} -> ${path} exists`);

// Functions point to exported handlers.
for (const [key, handler] of functions) {
  const [file, name] = handler.split('.');
  check(file === 'index' && new RegExp(`export (const|async function|function) ${name}\\b`).test(indexSrc), `function ${key} -> ${handler} is exported from src/index.js`);
}

function checkResourceRef(ref, where) {
  const match = /^resource:([^;]+);(.+)$/.exec(ref || '');
  if (!match) return check(/^https:\/\//.test(ref || ''), `${where}: icon/prompt is a resource ref or https URL`);
  const base = resources.get(match[1]);
  return check(Boolean(base) && existsSync(`${base}/${match[2]}`), `${where}: ${ref} resolves to a file`);
}

// UI modules.
for (const type of ['jira:issuePanel', 'jira:projectPage']) {
  for (const mod of mods[type] || []) {
    check(resources.has(mod.resource), `${type} ${mod.key}: resource "${mod.resource}" declared`);
    check(mod.render === 'native', `${type} ${mod.key}: render native (UI Kit)`);
    check(Boolean(mod.title), `${type} ${mod.key}: has title`);
    check(functions.has(mod.resolver?.function), `${type} ${mod.key}: resolver function declared`);
    if (type === 'jira:issuePanel') check(Boolean(mod.icon), `${type} ${mod.key}: icon present (required)`);
    if (mod.icon) checkResourceRef(mod.icon, `${type} ${mod.key}`);
  }
}

// Actions.
const VERBS = ['GET', 'CREATE', 'UPDATE', 'DELETE', 'TRIGGER'];
const TYPES = ['string', 'integer', 'number', 'boolean'];
for (const a of actions.values()) {
  check(Boolean(a.name) && Boolean(a.description), `action ${a.key}: name + description`);
  check(functions.has(a.function), `action ${a.key}: function "${a.function}" declared`);
  check(VERBS.includes(a.actionVerb), `action ${a.key}: actionVerb ${a.actionVerb} valid`);
  check(a.inputs && typeof a.inputs === 'object', `action ${a.key}: inputs object present`);
  for (const [name, input] of Object.entries(a.inputs || {})) {
    check(Boolean(input.title) && TYPES.includes(input.type) && typeof input.required === 'boolean', `action ${a.key} input ${name}: title/type/required valid`);
  }
}

// rovo:agent.
for (const ag of mods['rovo:agent'] || []) {
  check(Boolean(ag.name) && ag.name.length <= 30, `rovo:agent ${ag.key}: name <= 30 chars`);
  check(Boolean(ag.prompt), `rovo:agent ${ag.key}: prompt present`);
  if (String(ag.prompt).startsWith('resource:')) checkResourceRef(ag.prompt, `rovo:agent ${ag.key} prompt`);
  if (ag.icon) checkResourceRef(ag.icon, `rovo:agent ${ag.key}`);
  for (const k of ag.actions || []) check(actions.has(k), `rovo:agent ${ag.key}: action ${k} exists`);
}

// rovo:mcp.
const mcp = mods['rovo:mcp'] || [];
check(mcp.length <= 1, 'at most one rovo:mcp module');
for (const s of mcp) {
  check(Boolean(s.name) && s.name.length <= 30, `rovo:mcp ${s.key}: name <= 30 chars`);
  check(Array.isArray(s.tools) && s.tools.length > 0 && s.tools.length <= 50, `rovo:mcp ${s.key}: 1..50 tools`);
  check(new Set(s.tools).size === s.tools.length, `rovo:mcp ${s.key}: tools unique`);
  for (const t of s.tools || []) check(actions.has(t) && t.length < 64, `rovo:mcp ${s.key}: tool ${t} is an action key < 64 chars`);
}

// Scopes the code needs.
const scopes = m.permissions?.scopes || [];
for (const s of ['read:jira-work', 'storage:app', 'read:graph:issue:jira']) check(scopes.includes(s), `scope ${s} declared`);
check(m.app?.runtime?.name === 'nodejs24.x', 'runtime nodejs24.x');
check(/^ari:cloud:ecosystem::app\/[0-9a-f-]{36}$/.test(m.app?.id || ''), 'app.id has ARI format (placeholder until forge register)');

for (const line of ok) console.log(`OK   ${line}`);
for (const line of errors) console.log(`FAIL ${line}`);
console.log(`\n${ok.length} checks passed, ${errors.length} failed.`);
process.exit(errors.length ? 1 : 0);
