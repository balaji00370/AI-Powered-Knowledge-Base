import { createHash } from 'node:crypto';
import { config } from '../config.js';

// Voyage accounts without a payment method allow 3 requests and 10K tokens per minute,
// so each request stays well under 10K tokens (about 4 characters per token).
const MAX_TEXTS = 64;
const MAX_CHARS = 24_000;
const STOPWORDS = new Set('a an and are as at be by do does for from how i in is it of on or that the this to was what when where which who why with you your'.split(' '));

// Offline bag-of-words hashing "embedding": shared words give a higher cosine score.
function fakeEmbed(text) {
  const vector = new Array(config.dimensions).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (STOPWORDS.has(word)) continue;
    const stem = word.replace(/(ing|ed|s)$/, '');
    vector[createHash('md5').update(stem).digest().readUInt32BE(0) % config.dimensions] += 1;
  }
  const length = Math.hypot(...vector) || 1;
  return vector.map((v) => v / length);
}

export function batches(texts) {
  const out = [];
  let size = Infinity;
  for (const text of texts) {
    if (size + text.length > MAX_CHARS || out.at(-1).length >= MAX_TEXTS) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(text);
    size += text.length;
  }
  return out;
}

async function voyage(input, inputType, attempt = 0) {
  const res = await fetch('https://api.voyageai.com/v1/embeddings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.voyageKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input, model: config.voyageModel, input_type: inputType, output_dimension: config.dimensions }),
    signal: AbortSignal.timeout(60_000),
  });
  // Uploads run in the background and can wait for the limit to reset; a question cannot wait long.
  const attempts = inputType === 'document' ? 20 : 4;
  if ((res.status === 429 || res.status >= 500) && attempt < attempts) {
    const wait = res.status === 429 ? 21_000 : Math.min(2000 * 2 ** attempt, 30_000);
    await new Promise((resolve) => setTimeout(resolve, wait));
    return voyage(input, inputType, attempt + 1);
  }
  if (res.status === 429) throw new Error('Voyage AI rate limit reached. Wait a minute, then try again.');
  if (!res.ok) throw new Error(`Voyage AI request failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const { data } = await res.json();
  return data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

export async function embed(texts, inputType) {
  if (config.fakeAi) return texts.map(fakeEmbed);
  const out = [];
  for (const batch of batches(texts)) out.push(...(await voyage(batch, inputType)));
  return out;
}
