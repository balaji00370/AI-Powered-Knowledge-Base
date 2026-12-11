import 'dotenv/config';

const env = process.env;
const num = (value, fallback) => (value === undefined || value === '' ? fallback : Number(value));

export const config = {
  port: num(env.PORT, 5000),
  mongoUri: env.MONGODB_URI,
  jwtSecret: env.JWT_SECRET,
  clientOrigins: (env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
  // 'anthropic' (Claude) or 'gemini'
  llmProvider: env.LLM_PROVIDER || 'anthropic',
  geminiKey: env.GEMINI_API_KEY,
  geminiModel: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  claudeModel: env.CLAUDE_MODEL || 'claude-opus-5-5',
  voyageKey: env.VOYAGE_API_KEY,
  voyageModel: env.VOYAGE_MODEL || 'voyage-4',
  dimensions: 1024,
  vectorSearch: env.VECTOR_SEARCH || 'atlas',
  vectorIndex: 'chunk_vector_index',
  minScore: num(env.MIN_SCORE, 0.25),
  topK: num(env.TOP_K, 6),
  maxFileBytes: num(env.MAX_FILE_MB, 10) * 1024 * 1024,
  trustProxy: num(env.TRUST_PROXY, 0),
  // Offline stand-ins for Voyage and Claude. Only for tests and `npm run demo`.
  fakeAi: env.FAKE_AI === 'true',
};

export function assertConfig() {
  const required = { MONGODB_URI: config.mongoUri, JWT_SECRET: config.jwtSecret };
  // The Anthropic SDK resolves its own credentials (API key or `ant auth login`).
  if (!config.fakeAi) required.VOYAGE_API_KEY = config.voyageKey;
  if (!config.fakeAi && config.llmProvider === 'gemini') required.GEMINI_API_KEY = config.geminiKey;
  const missing = Object.keys(required).filter((key) => !required[key]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')} (see server/.env.example)`);
}
