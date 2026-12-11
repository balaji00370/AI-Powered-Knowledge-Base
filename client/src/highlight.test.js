import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeHtml, findHighlightedItems } from './highlight.js';

const items = ['Intro line.', 'The warranty is', '', 'two  years long.', 'Other text.'].map((str) => ({ str }));

test('marks only the items covered by a passage, across line breaks', () => {
  assert.deepEqual([...findHighlightedItems(items, ['The warranty is\ntwo years long.'])], [1, 3]);
});

test('marks nothing when the passage is not on the page', () => {
  assert.equal(findHighlightedItems(items, ['not here', '']).size, 0);
});

test('escapes HTML from document text', () => {
  assert.equal(escapeHtml('<img onerror="x">'), '&lt;img onerror=&quot;x&quot;&gt;');
});
