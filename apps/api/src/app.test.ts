import { expect, it } from 'vitest';
import { buildApp } from './app.ts';

it('responds to health check', async () => {
  const app = buildApp();
  const res = await app.inject({ method: 'GET', url: '/api/health' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ ok: true });
});
