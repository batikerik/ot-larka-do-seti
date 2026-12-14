import { buildApp } from './app.ts';

const port = Number(process.env.PORT ?? 3001);
const app = buildApp();

app.listen({ port, host: '127.0.0.1' }).then(
  (address) => console.log(`API listening on ${address}`),
  (err: unknown) => {
    console.error(err);
    process.exit(1);
  },
);
