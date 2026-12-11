import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler, makeLimiters, requireAuth } from './middleware/index.js';
import { searchRoutes } from './routes/ask.js';
import { authRoutes } from './routes/auth.js';
import { documentRoutes } from './routes/documents.js';
import { chatRoutes, collectionRoutes, statsRoutes } from './routes/library.js';

// Present after `npm run build` in client/: the API then serves the website too.
const CLIENT_DIST = fileURLToPath(new URL('../../client/dist', import.meta.url));

export function createApp() {
  const app = express();
  const limit = makeLimiters();
  app.set('trust proxy', config.trustProxy);
  // pdf.js uses WebAssembly to decode some images in PDFs.
  app.use(helmet({ contentSecurityPolicy: { directives: { 'script-src': ["'self'", "'wasm-unsafe-eval'"] } } }));
  app.use(cors({ origin: config.clientOrigins }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true, demo: config.fakeAi }));
  app.use('/api', limit.general);
  app.use('/api/auth', limit.auth, authRoutes);
  app.use('/api/documents', requireAuth, documentRoutes);
  app.use('/api/collections', requireAuth, collectionRoutes);
  app.use('/api/chats', requireAuth, chatRoutes);
  app.use('/api/stats', requireAuth, statsRoutes);
  app.use('/api', requireAuth, searchRoutes(limit.ai));
  if (existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST));
    // Page routes such as /chat are handled by React Router.
    app.get(/^\/(?!api(\/|$)).*/, (req, res) => res.sendFile('index.html', { root: CLIENT_DIST }));
  }
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(errorHandler);
  return app;
}
