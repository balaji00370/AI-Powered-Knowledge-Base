// The Gemini code path, with fetch replaced by a stand-in.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

Object.assign(process.env, { FAKE_AI: 'false', LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' });
const realFetch = globalThis.fetch;
const requests = [];
let llm;

before(async () => {
  llm = await import('../src/services/llm.js');
  globalThis.fetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    const reply = (text, finishReason) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });
    if (url.endsWith(':generateContent')) return Response.json(reply('{"questions":["a?","b?","c?","d?"]}', 'STOP'));
    const sse = [reply('Two years [2'), reply('].', 'STOP')].map((e) => `data: ${JSON.stringify(e)}\r\n\r\n`).join('');
    // Split mid-event to exercise buffering.
    const bytes = new TextEncoder().encode(sse);
    return new Response(new ReadableStream({
      start(c) {
        c.enqueue(bytes.slice(0, 25));
        c.enqueue(bytes.slice(25));
        c.close();
      },
    }));
  };
});

after(() => {
  globalThis.fetch = realFetch;
});

const sources = [
  { n: 1, title: 'a.pdf', page: 4, text: 'Unrelated.' },
  { n: 2, title: 'b.pdf', page: 7, text: 'Two years.' },
];

test('numbers the passages and reads citations from the answer', async () => {
  let answer = '';
  const citations = [];
  await llm.streamAnswer({
    question: 'How long?',
    history: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }],
    sources,
    onText: (t) => { answer += t; },
    onCitation: (n, text) => citations.push([n, text]),
  });
  assert.equal(answer, 'Two years [2].');
  assert.deepEqual(citations, [[2, 'Two years.']]);
  const { body } = requests[0];
  assert.deepEqual(body.contents.map((c) => c.role), ['user', 'model', 'user']);
  assert.match(body.contents.at(-1).parts[0].text, /\[2\] b\.pdf \(page 7\)/);
});

test('returns three follow-up questions', async () => {
  assert.deepEqual(await llm.suggestQuestions({ question: 'q', answer: 'a', sources }), ['a?', 'b?', 'c?']);
});
