import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { HttpError, objectId, validate } from '../middleware/index.js';
import { Chat, Collection, Document, QueryLog } from '../models/index.js';

const idParam = validate(z.object({ id: objectId }), 'params');

export const collectionRoutes = Router();

collectionRoutes.get('/', async (req, res) => {
  res.json(await Collection.find({ owner: req.userId }).sort({ name: 1 }).lean());
});

collectionRoutes.post('/', validate(z.object({ name: z.string().trim().min(1).max(80) })), async (req, res) => {
  res.status(201).json(await Collection.create({ name: req.valid.name, owner: req.userId }));
});

// Deleting a collection keeps its documents.
collectionRoutes.delete('/:id', idParam, async (req, res) => {
  const { deletedCount } = await Collection.deleteOne({ _id: req.valid.id, owner: req.userId });
  if (!deletedCount) throw new HttpError(404, 'Collection not found');
  await Document.updateMany({ owner: req.userId, collectionId: req.valid.id }, { collectionId: null });
  res.status(204).end();
});

export const chatRoutes = Router();

chatRoutes.get('/', async (req, res) => {
  res.json(await Chat.find({ owner: req.userId }, 'title collectionId updatedAt').sort({ updatedAt: -1 }).limit(100).lean());
});

chatRoutes.get('/:id', idParam, async (req, res) => {
  const chat = await Chat.findOne({ _id: req.valid.id, owner: req.userId }).lean();
  if (!chat) throw new HttpError(404, 'Chat not found');
  res.json(chat);
});

chatRoutes.delete('/:id', idParam, async (req, res) => {
  const { deletedCount } = await Chat.deleteOne({ _id: req.valid.id, owner: req.userId });
  if (!deletedCount) throw new HttpError(404, 'Chat not found');
  res.status(204).end();
});

export const statsRoutes = Router();

statsRoutes.get('/', async (req, res) => {
  const owner = new mongoose.Types.ObjectId(req.userId);
  const [docs, queries] = await Promise.all([
    Document.aggregate([{ $match: { owner } }, { $group: { _id: null, documents: { $sum: 1 }, chunks: { $sum: '$chunkCount' } } }]),
    QueryLog.countDocuments({ owner }),
  ]);
  res.json({ documents: docs[0]?.documents ?? 0, chunks: docs[0]?.chunks ?? 0, queries });
});
