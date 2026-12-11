import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { makePdf } from './helpers/pdf.js';

Object.assign(process.env, { FAKE_AI: 'true', VECTOR_SEARCH: 'local', JWT_SECRET: 'test-secret', MIN_SCORE: '0.1', MAX_FILE_MB: '1' });

let mongo, api, alice, bob, doc;
const auth = (token) => ({ Authorization: `Bearer ${token}` });

before(async () => {
  mongo = await MongoMemoryServer.create();
  // Imported after the environment is set, because config is read on import.
  const { createApp } = await import('../src/app.js');
  const { User } = await import('../src/models/index.js');
  await mongoose.connect(mongo.getUri('test'));
  await User.init();
  api = request(createApp());
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

const register = async (email) =>
  (await api.post('/api/auth/register').send({ name: 'T', email, password: 'password123' }).expect(201)).body.token;

async function waitUntilDone(token) {
  for (let i = 0; i < 100; i++) {
    const { body } = await api.get('/api/documents').set(auth(token));
    if (body.every((d) => d.status !== 'processing')) return body;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('ingestion timed out');
}

const ask = async (token, body) => {
  const res = await api.post('/api/ask').set(auth(token)).send(body).expect(200);
  const events = res.text.trim().split('\n\n').map((block) => {
    const [event, data] = block.split('\n');
    return { event: event.slice(7), data: JSON.parse(data.slice(6)) };
  });
  const of = (name) => events.filter((e) => e.event === name).map((e) => e.data);
  return {
    answer: of('token').map((t) => t.text).join(''),
    sources: of('sources')[0].sources,
    citations: of('citation'),
    chatId: of('done')[0]?.chatId,
  };
};

test('register, login and protected routes', async () => {
  alice = await register('alice@example.com');
  bob = await register('bob@example.com');
  await api.post('/api/auth/register').send({ name: 'T', email: 'ALICE@example.com', password: 'password123' }).expect(409);
  await api.post('/api/auth/register').send({ name: 'T', email: 'bad', password: 'short' }).expect(400);
  await api.post('/api/auth/login').send({ email: 'alice@example.com', password: 'wrong-password' }).expect(401);
  await api.post('/api/auth/login').send({ email: 'alice@example.com', password: 'password123' }).expect(200);
  await api.get('/api/documents').expect(401);
  await api.get('/api/documents').set(auth('garbage')).expect(401);
});

test('upload rejects bad files', async () => {
  await api.post('/api/documents').set(auth(alice)).attach('file', Buffer.from('x'), 'a.exe').expect(415);
  await api.post('/api/documents').set(auth(alice)).attach('file', Buffer.from('not a pdf'), 'a.pdf').expect(415);
  await api.post('/api/documents').set(auth(alice)).attach('file', Buffer.alloc(1024 * 1024 + 1, 'a'), 'big.txt').expect(413);
});

test('a PDF is processed with page numbers; an empty file fails', async () => {
  const pdf = makePdf(['The warranty period for the Falcon drone is two years.', 'Penguins live in Antarctica and eat fish.']);
  doc = (await api.post('/api/documents').set(auth(alice)).attach('file', pdf, 'manual.pdf').expect(202)).body;
  await api.post('/api/documents').set(auth(alice)).attach('file', Buffer.from('   '), 'empty.txt').expect(202);
  const docs = await waitUntilDone(alice);
  const manual = docs.find((d) => d.title === 'manual.pdf');
  assert.equal(manual.status, 'ready');
  assert.equal(manual.pageCount, 2);
  assert.equal(manual.chunkCount, 2);
  const empty = docs.find((d) => d.title === 'empty.txt');
  assert.equal(empty.status, 'failed');
  await api.post(`/api/documents/${empty._id}/retry`).set(auth(bob)).expect(404);
  await api.post(`/api/documents/${empty._id}/retry`).set(auth(alice)).expect(202);
  await waitUntilDone(alice);
  await api.post(`/api/documents/${manual._id}/retry`).set(auth(alice)).expect(404);
});

test('search returns the right page, only to the owner', async () => {
  const mine = await api.post('/api/search').set(auth(alice)).send({ query: 'where do penguins live' }).expect(200);
  assert.equal(mine.body.results[0].page, 2);
  const theirs = await api.post('/api/search').set(auth(bob)).send({ query: 'where do penguins live' }).expect(200);
  assert.deepEqual(theirs.body.results, []);
  await api.get(`/api/documents/${doc._id}/file`).set(auth(bob)).expect(404);
  await api.delete(`/api/documents/${doc._id}`).set(auth(bob)).expect(404);
});

test('ask streams a cited answer and saves history', async () => {
  const first = await ask(alice, { question: 'What is the warranty period of the Falcon drone?' });
  assert.match(first.answer, /two years/);
  assert.match(first.answer, /\[1\]/);
  assert.equal(first.sources[0].page, 1);
  assert.equal(first.citations[0].n, 1);
  await ask(alice, { question: 'And where do penguins live?', chatId: first.chatId });
  const chat = (await api.get(`/api/chats/${first.chatId}`).set(auth(alice)).expect(200)).body;
  assert.equal(chat.messages.length, 4);
  assert.equal(chat.messages[1].sources[0].cited.length, 1);
  await api.get(`/api/chats/${first.chatId}`).set(auth(bob)).expect(404);
  await api.post('/api/ask').set(auth(bob)).send({ question: 'hello there', chatId: first.chatId }).expect(404);
});

test('says so when nothing relevant is found', async () => {
  const { answer, sources } = await ask(alice, { question: 'Explain quantum chromodynamics' });
  assert.equal(answer, "I couldn't find this in your documents");
  assert.deepEqual(sources, []);
});

test('collections limit the search', async () => {
  const collection = (await api.post('/api/collections').set(auth(alice)).send({ name: 'Animals' }).expect(201)).body;
  const query = { query: 'penguins', collectionId: collection._id };
  assert.equal((await api.post('/api/search').set(auth(alice)).send(query)).body.results.length, 0);
  await api.patch(`/api/documents/${doc._id}`).set(auth(alice)).send({ collectionId: collection._id }).expect(200);
  assert.equal((await api.post('/api/search').set(auth(alice)).send(query)).body.results.length, 1);
  await api.patch(`/api/documents/${doc._id}`).set(auth(bob)).send({ collectionId: collection._id }).expect(404);
  await api.delete(`/api/collections/${collection._id}`).set(auth(alice)).expect(204);
  const docs = (await api.get('/api/documents').set(auth(alice))).body;
  assert.ok(docs.every((d) => d.collectionId === null));
});

test('stats, file download and delete', async () => {
  const stats = (await api.get('/api/stats').set(auth(alice))).body;
  assert.equal(stats.documents, 2);
  assert.equal(stats.chunks, 2);
  assert.ok(stats.queries >= 4);
  const file = await api.get(`/api/documents/${doc._id}/file`).set(auth(alice)).expect(200);
  assert.equal(file.headers['content-type'], 'application/pdf');
  await api.delete(`/api/documents/${doc._id}`).set(auth(alice)).expect(204);
  assert.equal((await api.get('/api/stats').set(auth(alice))).body.chunks, 0);
});
