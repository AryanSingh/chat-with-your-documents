import { openAiCompatible } from './answer/llm.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { connect, migrate } from './db/index.js';
import { detectKind, embed, ingest } from './ingest/index.js';

const config = loadConfig();
await migrate(config.adminUrl, config.appPassword);
const db = connect(config.appUrl);
const model = config.llm && openAiCompatible(config.llm);
const { app, worker } = createApp({ db, detectKind, ingest, embed, model, cookieSecure: config.cookieSecure });

worker.start();
const server = app.listen(config.port, () => {
  console.log(`API on port ${config.port}, answers ${config.llm ? `by ${config.llm.model}` : 'off (no model configured): showing quotes only'}`);
});
// Longer than the web proxy keeps idle connections, so it never reuses one we are just closing.
server.keepAliveTimeout = 75_000;

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    void worker.stop().then(() => db.close()).then(() => process.exit(0));
  });
}
