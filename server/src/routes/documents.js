import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { bucket } from '../db.js';
import { HttpError, objectId, validate } from '../middleware/index.js';
import { Chunk, Collection, Document } from '../models/index.js';
import { enqueueIngest } from '../services/ingest.js';

const TYPES = { '.pdf': 'pdf', '.txt': 'txt', '.md': 'md' };

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxFileBytes, files: 1 },
  defParamCharset: 'utf8',
  fileFilter: (req, file, done) => {
    if (TYPES[path.extname(file.originalname).toLowerCase()]) done(null, true);
    else done(new HttpError(415, 'Only PDF, TXT and MD files are allowed'));
  },
});

async function ownCollection(userId, id) {
  if (!id) return null;
  if (!(await Collection.exists({ _id: id, owner: userId }))) throw new HttpError(404, 'Collection not found');
  return id;
}

async function ownDocument(req) {
  const doc = await Document.findOne({ _id: req.valid.id, owner: req.userId });
  if (!doc) throw new HttpError(404, 'Document not found');
  return doc;
}

const idParam = validate(z.object({ id: objectId }), 'params');

export const documentRoutes = Router();

documentRoutes.get('/', async (req, res) => {
  res.json(await Document.find({ owner: req.userId }).sort({ createdAt: -1 }).lean());
});

documentRoutes.post('/', upload.single('file'), validate(z.object({ collectionId: objectId.or(z.literal('')).optional() })), async (req, res) => {
  const { file } = req;
  if (!file) throw new HttpError(400, 'No file uploaded');
  const type = TYPES[path.extname(file.originalname).toLowerCase()];
  if (type === 'pdf' && !file.buffer.subarray(0, 1024).includes('%PDF-')) throw new HttpError(415, 'That file is not a valid PDF');
  const collectionId = await ownCollection(req.userId, req.valid.collectionId);

  // Files live in GridFS because hosts like Render have no persistent disk.
  const target = bucket().openUploadStream(file.originalname);
  await pipeline(Readable.from([file.buffer]), target);

  const doc = await Document.create({
    title: file.originalname.slice(0, 200),
    type,
    size: file.size,
    fileId: target.id,
    owner: req.userId,
    collectionId,
  });
  enqueueIngest(doc._id);
  res.status(202).json(doc);
});

documentRoutes.patch('/:id', idParam, validate(z.object({ collectionId: objectId.nullable() })), async (req, res) => {
  const doc = await ownDocument(req);
  doc.collectionId = await ownCollection(req.userId, req.valid.collectionId);
  await doc.save();
  res.json(doc);
});

documentRoutes.post('/:id/retry', idParam, async (req, res) => {
  // Only a failed document can be re-queued, so a double click cannot process it twice.
  const doc = await Document.findOneAndUpdate(
    { _id: req.valid.id, owner: req.userId, status: 'failed' },
    { status: 'processing', $unset: { error: 1 } },
    { returnDocument: 'after' },
  );
  if (!doc) throw new HttpError(404, 'No failed document to retry');
  enqueueIngest(doc._id);
  res.status(202).json(doc);
});

documentRoutes.get('/:id/file', idParam, async (req, res) => {
  const doc = await ownDocument(req);
  res.type(doc.type === 'pdf' ? 'application/pdf' : 'text/plain; charset=utf-8');
  await pipeline(bucket().openDownloadStream(doc.fileId), res).catch((err) => {
    // The browser cancelling a download is not a server error.
    if (!['ERR_STREAM_PREMATURE_CLOSE', 'ERR_STREAM_UNABLE_TO_PIPE'].includes(err.code)) throw err;
  });
});

documentRoutes.delete('/:id', idParam, async (req, res) => {
  const doc = await ownDocument(req);
  await doc.deleteOne();
  await Chunk.deleteMany({ docId: doc._id });
  await bucket().delete(doc.fileId).catch((err) => console.error('File cleanup failed:', err.message));
  res.status(204).end();
});
