import { Router } from 'express';
import { z } from 'zod';
import { HttpError, objectId, validate } from '../middleware/index.js';
import { Chat, QueryLog } from '../models/index.js';
import { NOT_FOUND, streamAnswer, suggestQuestions } from '../services/llm.js';
import { searchChunks } from '../services/search.js';

const HISTORY_MESSAGES = 6;

const askBody = z.object({
  question: z.string().trim().min(2).max(2000),
  chatId: objectId.nullish(),
  collectionId: objectId.nullish(),
});

const searchBody = z.object({
  query: z.string().trim().min(2).max(500),
  collectionId: objectId.nullish(),
});

export function searchRoutes(aiLimiter) {
  const router = Router();

  router.post('/search', aiLimiter, validate(searchBody), async (req, res) => {
    const { query, collectionId } = req.valid;
    const results = await searchChunks({ userId: req.userId, query, collectionId, limit: 10 });
    await QueryLog.create({ owner: req.userId, kind: 'search' });
    res.json({ results });
  });

  // Answers as Server-Sent Events: meta, sources, token*, citation*, suggestions, done | error.
  router.post('/ask', aiLimiter, validate(askBody), async (req, res) => {
    const { question, chatId, collectionId } = req.valid;
    let chat = null;
    if (chatId) {
      chat = await Chat.findOne({ _id: chatId, owner: req.userId });
      if (!chat) throw new HttpError(404, 'Chat not found');
    }
    chat ??= new Chat({ owner: req.userId, title: question.slice(0, 80), collectionId: collectionId ?? null });

    const history = chat.messages.slice(-HISTORY_MESSAGES).map((m) => ({ role: m.role, content: m.content }));
    // Include the previous question so follow-ups like "why?" still retrieve something relevant.
    const previous = history.findLast((m) => m.role === 'user')?.content;
    const sources = await searchChunks({
      userId: req.userId,
      query: previous ? `${previous}\n${question}` : question,
      collectionId: chat.collectionId,
    });

    const abort = new AbortController();
    res.on('close', () => abort.abort());
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

    let answer = '';
    const cited = new Map();
    const onText = (text) => {
      answer += text;
      send('token', { text });
    };
    const onCitation = (n, text) => {
      if (!cited.has(n)) cited.set(n, new Set());
      cited.get(n).add(text);
      send('citation', { n, text });
    };

    try {
      send('sources', { sources });
      if (sources.length) await streamAnswer({ question, history, sources, signal: abort.signal, onText, onCitation });
      else onText(NOT_FOUND);

      const stored = sources.map((s) => ({ ...s, cited: [...(cited.get(s.n) ?? [])] }));
      const found = sources.length && !answer.includes(NOT_FOUND);
      const suggestions = found ? await suggestQuestions({ question, answer, sources }) : [];
      send('suggestions', { suggestions });

      chat.messages.push({ role: 'user', content: question }, { role: 'assistant', content: answer || NOT_FOUND, sources: stored, suggestions });
      await chat.save();
      await QueryLog.create({ owner: req.userId, kind: 'ask' });
      send('done', { chatId: chat._id });
    } catch (err) {
      if (!abort.signal.aborted) {
        console.error('Answer failed:', err);
        send('error', { error: 'The answer could not be generated. Please try again.' });
      }
    }
    res.end();
  });

  return router;
}
