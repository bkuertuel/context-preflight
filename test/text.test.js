import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adfToText, containsQuestion, firstQuestion, hasAcceptanceCriteria, isIssueKey, lineDelta,
  normaliseIssueKey, normaliseProjectKey, shorten,
} from '../src/core/text.js';

test('issue keys are validated and normalised', () => {
  assert.equal(normaliseIssueKey(' pay-12 '), 'PAY-12');
  assert.equal(normaliseIssueKey('PAY_2-7'), 'PAY_2-7');
  assert.equal(normaliseIssueKey('PAY-0'), null);
  assert.equal(normaliseIssueKey('12-PAY'), null);
  assert.equal(normaliseIssueKey('PAY-1/../../admin'), null);
  assert.equal(normaliseIssueKey(42), null);
  assert.equal(isIssueKey('PAY-12'), true);
  assert.equal(normaliseProjectKey('pay'), 'PAY');
  assert.equal(normaliseProjectKey('PAY" OR 1=1'), null);
});

test('ADF becomes readable text with task checkboxes, mentions and code', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', content: [{ type: 'text', text: 'Goal' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Ask ' }, { type: 'mention', attrs: { text: '@Dana' } }, { type: 'text', text: ' first.' }] },
      {
        type: 'taskList',
        content: [
          { type: 'taskItem', attrs: { state: 'TODO' }, content: [{ type: 'text', text: 'store refund' }] },
          { type: 'taskItem', attrs: { state: 'DONE' }, content: [{ type: 'text', text: 'design API' }] },
        ],
      },
      { type: 'codeBlock', content: [{ type: 'text', text: 'GET /refunds?id=1' }] },
      { type: 'paragraph', content: [{ type: 'inlineCard', attrs: { url: 'https://example.com/spec' } }] },
    ],
  };
  const text = adfToText(doc);
  assert.match(text, /^Goal\nAsk @Dana first\./);
  assert.match(text, /\[ \] store refund/);
  assert.match(text, /\[x\] design API/);
  assert.match(text, /```\nGET \/refunds\?id=1\n```/);
  assert.match(text, /https:\/\/example\.com\/spec/);
  assert.equal(adfToText(null), '');
  assert.equal(adfToText('plain wiki text'), 'plain wiki text');
});

test('question detection ignores URLs and code', () => {
  assert.equal(containsQuestion('Should refunds be partial?'), true);
  assert.equal(containsQuestion('Is this final? I think so.'), true);
  assert.equal(containsQuestion('See https://x.example/a?b=c for details.'), false);
  assert.equal(containsQuestion('Use `GET /x?y=1` here.'), false);
  assert.equal(containsQuestion('```\nwhat?\n```'), false);
  assert.equal(containsQuestion('Done. Merged.'), false);
  assert.equal(firstQuestion('Thanks. Should refunds be partial? Also later.'), 'Should refunds be partial?');
});

test('acceptance criteria detection', () => {
  assert.equal(hasAcceptanceCriteria('Acceptance criteria: x'), true);
  assert.equal(hasAcceptanceCriteria('[ ] do it'), true);
  assert.equal(hasAcceptanceCriteria('Given a user\nWhen they pay\nThen it works'), true);
  assert.equal(hasAcceptanceCriteria('Just build the thing properly please.'), false);
  assert.equal(hasAcceptanceCriteria(''), false);
});

test('lineDelta counts added and removed lines', () => {
  const d = lineDelta('a\nb\nc', 'a\nc\nd\ne');
  assert.equal(d.added, 2);
  assert.equal(d.removed, 1);
  assert.deepEqual(d.addedLines, ['d', 'e']);
  assert.deepEqual(d.removedLines, ['b']);
  assert.deepEqual(lineDelta(null, 'x'), { added: 1, removed: 0, addedLines: ['x'], removedLines: [] });
});

test('shorten', () => {
  assert.equal(shorten('abc', 5), 'abc');
  assert.equal(shorten('abcdefgh', 5), 'abcd…');
});
