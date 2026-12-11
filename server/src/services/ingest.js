import { buffer as readAll } from 'node:stream/consumers';
import { bucket } from '../db.js';
import { Chunk, Document } from '../models/index.js';
import { chunkPages } from './chunk.js';
import { embed } from './embeddings.js';
import { extractPages } from './extract.js';
import { waitUntilSearchable } from './search.js';

const MAX_CHUNKS = 5000;

async function ingest(docId) {
  const doc = await Document.findById(docId);
  if (!doc) return;
  try {
    const file = await readAll(bucket().openDownloadStream(doc.fileId));
    const pages = await extractPages(file, doc.type);
    const chunks = chunkPages(pages);
    if (!chunks.length) throw new Error('No text found. Scanned PDFs need OCR first.');
    if (chunks.length > MAX_CHUNKS) throw new Error('Document is too large');

    const vectors = await embed(chunks.map((c) => c.text), 'document');
    await Chunk.deleteMany({ docId });
    const saved = await Chunk.insertMany(chunks.map((c, i) => ({ ...c, docId, owner: doc.owner, embedding: vectors[i] })));
    await waitUntilSearchable(doc.owner, doc._id, saved.at(-1));
    const updated = await Document.updateOne({ _id: docId }, { status: 'ready', pageCount: pages.length, chunkCount: chunks.length });
    // The user may have deleted the document while it was processing.
    if (!updated.matchedCount) await Chunk.deleteMany({ docId });
  } catch (err) {
    console.error(`Ingestion failed for ${docId}:`, err.message);
    await Document.updateOne({ _id: docId }, { status: 'failed', error: err.message.slice(0, 300) });
  }
}

// One document at a time keeps memory and API rate limits in check.
// For several server instances or heavy load, replace with a job queue such as BullMQ.
let queue = Promise.resolve();
export function enqueueIngest(docId) {
  queue = queue.then(() => ingest(docId)).catch((err) => console.error(err));
  return queue;
}

/** Re-queues documents left in "processing" by a restart. */
export async function resumeIngestion() {
  for (const doc of await Document.find({ status: 'processing' }, '_id')) enqueueIngest(doc._id);
}
