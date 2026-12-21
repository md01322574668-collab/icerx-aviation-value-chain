import { fileURLToPath } from 'node:url';
import { loadResearchConfig } from './config.mjs';
import { createResearchEngine } from './engine.mjs';
import { createHttpServer } from './http.mjs';

// Exported environment values override optional local .env values.
try {
  process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)));
} catch (error) {
  if (error.code !== 'ENOENT') throw new Error('Cannot load the server environment file');
}
const env = process.env;
const port = Number(env.PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a TCP port');
const host = env.HOST || '127.0.0.1';
const timeoutMs = Number(env.AVIATION_RESEARCH_TIMEOUT_MS || 45000);
if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 85000) {
  throw new Error('AVIATION_RESEARCH_TIMEOUT_MS must be 1000–85000');
}
const engine = createResearchEngine({
  timeoutMs,
  ...loadResearchConfig(env),
  dataBase: env.AVIATION_DATA_BASE_URL || 'http://127.0.0.1:8000',
});
const server = createHttpServer({engine, timeoutMs: timeoutMs + 1000, publicOrigin: env.AVIATION_PUBLIC_ORIGIN});
server.listen(port, host, () => console.log('Aviation research API listening on ' + host + ':' + port));
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close());
}
