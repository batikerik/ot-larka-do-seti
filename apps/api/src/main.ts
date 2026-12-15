import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildApp } from './app.ts';

// API_PORT, not PORT: tools that launch the dev command often set PORT for the web server.
const port = Number(process.env.API_PORT ?? 3001);
// HOST=0.0.0.0 on a hosting service; locally the API stays reachable from this computer only.
const host = process.env.HOST ?? '127.0.0.1';
// The production build of the web app, if one was made (`npm run build`): served at `/`.
const webDir = resolve(import.meta.dirname, '../../web/dist');
// DB_PATH: another database file (e2e tests and screenshots never touch data/game.db).
const app = buildApp({
  dbPath: process.env.DB_PATH || undefined,
  webDir: existsSync(resolve(webDir, 'index.html')) ? webDir : undefined,
});

app.listen({ port, host }).then(
  (address) => console.log(`API listening on ${address}`),
  (err: unknown) => {
    console.error(err);
    process.exit(1);
  },
);
