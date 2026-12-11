// Gemini alternative to Claude (LLM_PROVIDER=gemini). It has no built-in document citations,
// so passages are numbered in the prompt and the model cites those numbers.
import { config } from '../config.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

async function call(method, body, signal) {
  const res = await fetch(`${BASE}/${config.geminiModel}:${method}`, {
    method: 'POST',
    headers: { 'x-goog-api-key': config.geminiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error(`Gemini request failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return res;
}

const textOf = (data) => (data.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');

/** Source numbers mentioned in an answer, from markers like [1] or [1, 2]. */
const markers = (answer) => [...answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap((m) => m[1].split(',').map(Number));

export async function geminiAnswer({ system, question, history, sources, signal, onText, onCitation }) {
  const passages = sources.map((s) => `[${s.n}] ${s.title} (page ${s.page})\n${s.text}`).join('\n\n');
  const res = await call('streamGenerateContent?alt=sse', {
    systemInstruction: {
      parts: [{ text: `${system}\nCite each passage you use by writing its number in square brackets, like [1] or [2], right after the sentence it supports.` }],
    },
    contents: [
      ...history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      { role: 'user', parts: [{ text: `<passages>\n${passages}\n</passages>\n\nQuestion: ${question}` }] },
    ],
  }, signal);

  let answer = '';
  let finish;
  let buffer = '';
  const read = (line) => {
    if (!line.startsWith('data:')) return;
    const data = JSON.parse(line.slice(5));
    finish = data.candidates?.[0]?.finishReason ?? finish;
    const text = textOf(data);
    if (!text) return;
    answer += text;
    onText(text);
  };
  for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
    const lines = (buffer + part).split(/\r?\n/);
    buffer = lines.pop();
    lines.forEach(read);
  }
  read(buffer);

  for (const n of new Set(markers(answer))) {
    const source = sources.find((s) => s.n === n);
    if (source) onCitation(n, source.text);
  }
  if (finish === 'MAX_TOKENS') onText('\n\n(The answer was cut off because it got too long.)');
  else if (finish && finish !== 'STOP') onText('\n\nThe model declined to answer this question.');
}

export async function geminiQuestions(prompt) {
  const res = await call('generateContent', {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { questions: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['questions'] },
    },
  }, AbortSignal.timeout(30_000));
  return JSON.parse(textOf(await res.json())).questions;
}
