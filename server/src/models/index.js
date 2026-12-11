import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = (name, extra = {}) => ({ type: Schema.Types.ObjectId, ref: name, ...extra });
const options = { timestamps: true };

export const User = model('User', new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true },
}, options));

export const Collection = model('Collection', new Schema({
  name: { type: String, required: true },
  owner: ref('User', { required: true, index: true }),
}, options));

export const Document = model('Document', new Schema({
  title: { type: String, required: true },
  type: { type: String, enum: ['pdf', 'txt', 'md'], required: true },
  size: { type: Number, required: true },
  status: { type: String, enum: ['processing', 'ready', 'failed'], default: 'processing' },
  error: String,
  pageCount: Number,
  chunkCount: { type: Number, default: 0 },
  fileId: { type: Schema.Types.ObjectId, required: true },
  owner: ref('User', { required: true, index: true }),
  collectionId: ref('Collection', { default: null }),
}, options));

export const Chunk = model('Chunk', new Schema({
  docId: ref('Document', { required: true, index: true }),
  owner: ref('User', { required: true }),
  text: { type: String, required: true },
  page: { type: Number, required: true },
  index: { type: Number, required: true },
  embedding: { type: [Number], required: true },
}));

// A source is a retrieved passage; `n` is the number shown in the answer.
const source = new Schema({
  n: Number,
  docId: Schema.Types.ObjectId,
  title: String,
  type: { type: String },
  page: Number,
  text: String,
  score: Number,
  cited: [String],
}, { _id: false });

const message = new Schema({
  role: { type: String, enum: ['user', 'assistant'], required: true },
  content: { type: String, required: true },
  sources: [source],
  suggestions: [String],
}, { _id: false, timestamps: true });

export const Chat = model('Chat', new Schema({
  owner: ref('User', { required: true, index: true }),
  title: { type: String, required: true },
  collectionId: ref('Collection', { default: null }),
  messages: [message],
}, options));

export const QueryLog = model('QueryLog', new Schema({
  owner: ref('User', { required: true, index: true }),
  kind: { type: String, enum: ['ask', 'search'], required: true },
}, options));
