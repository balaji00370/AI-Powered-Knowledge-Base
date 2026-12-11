import mongoose from 'mongoose';
import { config } from '../config.js';
import { Chunk, Document } from '../models/index.js';
import { embed } from './embeddings.js';

const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const norm = (a) => Math.sqrt(dot(a, a)) || 1;

async function atlasSearch(vector, owner, docIds, limit) {
  const hits = await Chunk.aggregate([
    {
      $vectorSearch: {
        index: config.vectorIndex,
        path: 'embedding',
        queryVector: vector,
        numCandidates: Math.max(150, limit * 20),
        limit,
        filter: { owner, docId: { $in: docIds } },
      },
    },
    { $project: { docId: 1, page: 1, text: 1, score: { $meta: 'vectorSearchScore' } } },
  ]);
  // Atlas reports (1 + cosine) / 2; convert back so MIN_SCORE means the same in both modes.
  return hits.map((h) => ({ ...h, score: 2 * h.score - 1 }));
}

/**
 * Atlas indexes new chunks a few seconds after they are saved. Waits until the last one
 * can be found, so that "ready" really means a question will see the document.
 */
export async function waitUntilSearchable(owner, docId, lastChunk) {
  if (config.vectorSearch !== 'atlas') return;
  for (let attempt = 0; attempt < 45; attempt++) {
    const hits = await atlasSearch(lastChunk.embedding, owner, [docId], 50);
    if (hits.some((h) => String(h._id) === String(lastChunk._id))) return;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  console.warn(`Search index is still catching up for ${docId}`);
}

async function localSearch(vector, owner, docIds, limit) {
  const best = [];
  const length = norm(vector);
  for await (const chunk of Chunk.find({ owner, docId: { $in: docIds } }).lean().cursor()) {
    const score = dot(vector, chunk.embedding) / (length * norm(chunk.embedding));
    best.push({ docId: chunk.docId, page: chunk.page, text: chunk.text, score });
    best.sort((a, b) => b.score - a.score);
    if (best.length > limit) best.pop();
  }
  return best;
}

/** Top passages among the user's ready documents, optionally within one collection. */
export async function searchChunks({ userId, query, collectionId, limit = config.topK }) {
  const owner = new mongoose.Types.ObjectId(userId);
  const filter = { owner, status: 'ready' };
  if (collectionId) filter.collectionId = collectionId;
  const docs = await Document.find(filter, 'title type').lean();
  if (!docs.length) return [];

  const [vector] = await embed([query], 'query');
  const search = config.vectorSearch === 'atlas' ? atlasSearch : localSearch;
  const hits = await search(vector, owner, docs.map((d) => d._id), limit);
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  return hits
    .filter((h) => h.score >= config.minScore)
    .map((h, i) => ({
      n: i + 1,
      docId: h.docId,
      title: byId.get(String(h.docId)).title,
      type: byId.get(String(h.docId)).type,
      page: h.page,
      text: h.text,
      score: Number(h.score.toFixed(4)),
    }));
}
