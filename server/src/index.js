import { createApp } from './app.js';
import { assertConfig, config } from './config.js';
import { connectDb } from './db.js';
import { resumeIngestion } from './services/ingest.js';

assertConfig();
await connectDb(config.mongoUri);
await resumeIngestion();
createApp().listen(config.port, (err) => {
  if (err) throw err;
  console.log(`API listening on http://localhost:${config.port}`);
});
