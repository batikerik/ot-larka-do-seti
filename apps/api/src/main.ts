import { buildApp } from './app.ts';

// API_PORT, not PORT: tools that launch the dev command often set PORT for the web server.
const port = Number(process.env.API_PORT ?? 3001);
// DB_PATH: another database file (e2e tests and screenshots never touch data/game.db).
const app = buildApp({ dbPath: process.env.DB_PATH || undefined });

app.listen({ port, host: '127.0.0.1' }).then(
  (address) => console.log(`API listening on ${address}`),
  (err: unknown) => {
    console.error(err);
    process.exit(1);
  },
);
