import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunkPages, chunkText } from '../src/services/chunk.js';
import { batches } from '../src/services/embeddings.js';

const words = Array.from({ length: 2000 }, (_, i) => `word${i}`);

test('short text stays whole and empty text yields nothing', () => {
  assert.deepEqual(chunkText('Hello world.'), ['Hello world.']);
  assert.deepEqual(chunkText('  \n\n '), []);
});

test('long text is split within the size limit, with overlap and no lost words', () => {
  const chunks = chunkText(words.join(' '), 500, 60);
  assert.ok(chunks.length > 10);
  assert.ok(chunks.every((c) => c.length <= 500));
  const seen = new Set(chunks.flatMap((c) => c.split(/\s+/)));
  assert.ok(words.every((w) => seen.has(w)));
  const lastWord = chunks[0].split(' ').at(-1);
  assert.ok(chunks[1].includes(lastWord), 'next chunk repeats the end of the previous one');
});

test('text without separators is still split', () => {
  assert.ok(chunkText('x'.repeat(5000), 500, 60).every((c) => c.length <= 500));
});

test('chunks keep their page number', () => {
  const chunks = chunkPages([{ page: 1, text: 'one' }, { page: 2, text: '' }, { page: 3, text: 'three' }]);
  assert.deepEqual(chunks.map((c) => [c.page, c.index]), [[1, 0], [3, 1]]);
});

test('embedding requests stay under the free-tier token limit', () => {
  const texts = Array.from({ length: 100 }, (_, i) => `${i}:`.padEnd(2400, 'x'));
  const out = batches(texts);
  assert.ok(out.every((b) => b.join('').length <= 24_000));
  assert.deepEqual(out.flat(), texts);
  assert.deepEqual(batches([]), []);
});
