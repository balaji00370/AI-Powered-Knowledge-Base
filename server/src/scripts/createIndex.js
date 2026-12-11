// Creates the Atlas Vector Search index. Run once: npm run create-index
import mongoose from 'mongoose';
import { assertConfig, config } from '../config.js';
import { connectDb } from '../db.js';
import { Chunk } from '../models/index.js';

assertConfig();
await connectDb(config.mongoUri);
await Chunk.createCollection();
const existing = await Chunk.collection.listSearchIndexes().toArray();
if (existing.some((i) => i.name === config.vectorIndex)) {
  console.log(`Index "${config.vectorIndex}" already exists`);
} else {
  await Chunk.collection.createSearchIndex({
    name: config.vectorIndex,
    type: 'vectorSearch',
    definition: {
      fields: [
        { type: 'vector', path: 'embedding', numDimensions: config.dimensions, similarity: 'cosine' },
        { type: 'filter', path: 'owner' },
        { type: 'filter', path: 'docId' },
      ],
    },
  });
  console.log(`Index "${config.vectorIndex}" created. Atlas takes a minute or two to build it.`);
}
await mongoose.disconnect();
