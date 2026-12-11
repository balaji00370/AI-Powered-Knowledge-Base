// Exercises the real Claude code path against a local stand-in for the Messages API.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';

const requests = [];
let server, llm;

const usage = { input_tokens: 1, output_tokens: 1 };
const message = (extra) => ({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, usage, ...extra });

function streamEvents(res) {
  const citation = { type: 'char_location', document_index: 1, document_title: 'b', cited_text: 'Two years.', start_char_index: 0, end_char_index: 10 };
  const events = [
    { type: 'message_start', message: message() },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '', citations: [] } },
    { type: 'content_block_delta', index: 0, delta: { type: 'citations_delta', citation } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'The warranty is two years.' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage },
    { type: 'message_stop' },
  ];
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  res.end();
}

before(async () => {
  server = createServer(async (req, res) => {
    let raw = '';
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    requests.push({ headers: req.headers, body });
    if (body.stream) return streamEvents(res);
    res.writeHead(200, { 'content-type': 'application/json' });
    const text = JSON.stringify({ questions: ['a?', 'b?', 'c?', 'd?'] });
    res.end(JSON.stringify(message({ content: [{ type: 'text', text }], stop_reason: 'end_turn' })));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, {
    FAKE_AI: 'false',
    LLM_PROVIDER: 'anthropic',
    ANTHROPIC_API_KEY: 'test-key',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`,
  });
  llm = await import('../src/services/llm.js');
});

after(() => server.close());

const sources = [
  { n: 1, title: 'a.pdf', page: 4, text: 'Unrelated.' },
  { n: 2, title: 'b.pdf', page: 7, text: 'Two years.' },
];

test('sends passages as citable documents and maps citations back to sources', async () => {
  let answer = '';
  const citations = [];
  await llm.streamAnswer({
    question: 'How long is the warranty?',
    history: [],
    sources,
    onText: (t) => { answer += t; },
    onCitation: (n, text) => citations.push([n, text]),
  });
  assert.equal(answer, 'The warranty is two years. [2]');
  assert.deepEqual(citations, [[2, 'Two years.']]);

  const { body, headers } = requests[0];
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(body.fallbacks, 'default');
  assert.match(headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  const [first, , question] = body.messages.at(-1).content;
  assert.deepEqual([first.type, first.title, first.citations.enabled], ['document', 'a.pdf (page 4)', true]);
  assert.equal(question.text, 'How long is the warranty?');
});

test('asks for structured follow-up questions and keeps three', async () => {
  const questions = await llm.suggestQuestions({ question: 'q', answer: 'a', sources });
  assert.deepEqual(questions, ['a?', 'b?', 'c?']);
  assert.equal(requests.at(-1).body.output_config.format.type, 'json_schema');
});
