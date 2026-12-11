// Pure text helpers. No Forge imports here, so everything is unit-testable in plain Node.

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{0,49}-[1-9][0-9]{0,9}$/;
const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{0,49}$/;

export function isIssueKey(value) {
  return typeof value === 'string' && ISSUE_KEY_RE.test(value);
}

export function isProjectKey(value) {
  return typeof value === 'string' && PROJECT_KEY_RE.test(value);
}

/** Normalises user/LLM supplied keys ("proj-12 ", "PROJ-12") and rejects anything else. */
export function normaliseIssueKey(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toUpperCase();
  return isIssueKey(key) ? key : null;
}

export function normaliseProjectKey(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toUpperCase();
  return isProjectKey(key) ? key : null;
}

/**
 * Converts Atlassian Document Format (ADF) to plain text.
 * Task items become "[ ] text" / "[x] text" so checklist detection works on the result.
 */
export function adfToText(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  const lines = [];
  walk(node, lines, { buffer: '' });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const BLOCK_TYPES = new Set([
  'paragraph', 'heading', 'listItem', 'taskItem', 'decisionItem', 'codeBlock',
  'blockquote', 'tableRow', 'panel', 'rule', 'mediaSingle', 'expand',
]);

function walk(node, lines, state) {
  if (Array.isArray(node)) {
    node.forEach((n) => walk(n, lines, state));
    return;
  }
  if (!node || typeof node !== 'object') return;
  const { type } = node;
  if (type === 'text') {
    state.buffer += node.text || '';
    return;
  }
  if (type === 'hardBreak') {
    flush(lines, state);
    return;
  }
  if (type === 'mention') {
    state.buffer += node.attrs?.text || '@user';
    return;
  }
  if (type === 'emoji') {
    state.buffer += node.attrs?.text || node.attrs?.shortName || '';
    return;
  }
  if (type === 'inlineCard' || type === 'blockCard') {
    state.buffer += node.attrs?.url || '';
    return;
  }
  if (type === 'taskItem') {
    flush(lines, state);
    state.buffer += node.attrs?.state === 'DONE' ? '[x] ' : '[ ] ';
    if (node.content) walk(node.content, lines, state);
    flush(lines, state);
    return;
  }
  if (type === 'codeBlock') {
    flush(lines, state);
    // Code is kept but marked so question detection can ignore it.
    const code = (node.content || []).map((c) => c.text || '').join('');
    lines.push('```');
    lines.push(...code.split('\n'));
    lines.push('```');
    return;
  }
  if (BLOCK_TYPES.has(type)) flush(lines, state);
  if (node.content) walk(node.content, lines, state);
  if (BLOCK_TYPES.has(type)) flush(lines, state);
}

function flush(lines, state) {
  if (state.buffer.length > 0) {
    lines.push(state.buffer);
    state.buffer = '';
  }
}

/** Removes code fences, inline code and URLs (URLs often contain "?" query strings). */
export function stripNoise(text) {
  if (!text) return '';
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/\bhttps?:\/\/\S+/gi, ' ')
    .replace(/\{code[^}]*\}[\s\S]*?\{code\}/g, ' ')
    .replace(/\{noformat\}[\s\S]*?\{noformat\}/g, ' ');
}

/** True if the text asks something: a "?" that ends a sentence or a line (outside code/URLs). */
export function containsQuestion(text) {
  const clean = stripNoise(text);
  return /\?(?=\s|$|["')\]])/m.test(clean);
}

/** Returns the first question sentence, shortened, for evidence display. */
export function firstQuestion(text, max = 140) {
  const clean = stripNoise(text).replace(/\s+/g, ' ').trim();
  const match = clean.match(/[^.!?]*\?/);
  const q = (match ? match[0] : clean).trim();
  return q.length > max ? `${q.slice(0, max - 1)}…` : q;
}

const AC_PATTERNS = [
  /acceptance criteria/i,
  /definition of done/i,
  /\bAC\s*[:\d]/,
  /\[[ xX]\]/,
  /\bgiven\b[\s\S]{0,400}\bwhen\b[\s\S]{0,400}\bthen\b/i,
];

export function hasAcceptanceCriteria(text) {
  if (!text) return false;
  return AC_PATTERNS.some((re) => re.test(text));
}

/**
 * Simple line-set diff: counts lines added and removed between two versions.
 * Good enough to tell a reader "3 lines added, 1 removed" without shipping a diff library.
 */
export function lineDelta(before, after) {
  const a = splitLines(before);
  const b = splitLines(after);
  const countA = countMap(a);
  const countB = countMap(b);
  let added = 0;
  let removed = 0;
  const addedLines = [];
  const removedLines = [];
  for (const [line, n] of countB) {
    const diff = n - (countA.get(line) || 0);
    if (diff > 0) {
      added += diff;
      addedLines.push(line);
    }
  }
  for (const [line, n] of countA) {
    const diff = n - (countB.get(line) || 0);
    if (diff > 0) {
      removed += diff;
      removedLines.push(line);
    }
  }
  return { added, removed, addedLines, removedLines };
}

function splitLines(text) {
  return (text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

function countMap(lines) {
  const m = new Map();
  for (const l of lines) m.set(l, (m.get(l) || 0) + 1);
  return m;
}

export function shorten(text, max = 120) {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
