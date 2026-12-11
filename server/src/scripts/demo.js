// Runs the API with no accounts or keys: in-memory MongoDB, local vector search, fake AI.
// Data is lost when the process stops.
import { MongoMemoryServer } from 'mongodb-memory-server';

const mongo = await MongoMemoryServer.create();
Object.assign(process.env, {
  MONGODB_URI: mongo.getUri('knowledge-base'),
  JWT_SECRET: 'demo-only-secret',
  FAKE_AI: 'true',
  VECTOR_SEARCH: 'local',
  MIN_SCORE: '0.1',
});
await import('../index.js');
console.log('DEMO MODE: answers are not from an LLM and data is not saved.');
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    await mongo.stop();
    process.exit(0);
  });
}
