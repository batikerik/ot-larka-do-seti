import { CSV_HEADER, type OperationsPage } from '@game/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { openDatabase } from './db/database.ts';

let app: ReturnType<typeof buildApp>;
beforeEach(() => {
  app = buildApp({ db: openDatabase(':memory:') });
});
afterEach(async () => {
  await app.close();
});

async function post(url: string, payload: object) {
  const res = await app.inject({ method: 'POST', url, payload });
  expect(res.statusCode, res.body).toBeLessThan(300);
}

async function csv(query = '') {
  const res = await app.inject({ method: 'GET', url: `/api/operations.csv${query}` });
  expect(res.statusCode, res.body).toBe(200);
  return res;
}

const totals = async (query = '') =>
  (
    (
      await app.inject({ method: 'GET', url: `/api/operations?limit=1${query}` })
    ).json() as OperationsPage
  ).totals;

/** Parses the export back: no field in these tests is quoted, so a plain split is exact. */
function parse(body: string) {
  expect(body.startsWith('﻿')).toBe(true);
  const lines = body.slice(1).split('\r\n');
  expect(lines.pop()).toBe(''); // the file ends with a line break
  const [header, ...rows] = lines.map((l) => l.split(';'));
  return { header: header!, rows };
}

const col = (name: (typeof CSV_HEADER)[number]) => CSV_HEADER.indexOf(name);
const kopecks = (s: string | undefined) => (s ? Math.round(Number(s.replace(',', '.')) * 100) : 0);

describe('GET /api/operations.csv', () => {
  beforeEach(async () => {
    await post('/api/operations', {
      type: 'purchase',
      storeId: 1,
      items: [
        { productId: 1, qty: 30 },
        { productId: 2, qty: 20 },
      ],
    });
    await post('/api/operations', { type: 'withdrawal', storeId: 1, amount: 100_000 });
    await post('/api/days/run', { days: 3 });
  });

  it('is a CSV download named after the day', async () => {
    const res = await csv();
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe('attachment; filename="journal-day-4.csv"');
    expect(parse(res.body).header).toEqual([...CSV_HEADER]);
  });

  it('has every operation, and its sums equal the journal totals', async () => {
    const { rows } = parse((await csv()).body);
    const t = await totals();
    const ids = new Set(rows.map((r) => r[col('№ операции')]));
    expect(ids.size).toBe(t.count);
    const sum = (name: (typeof CSV_HEADER)[number]) =>
      rows.reduce((s, r) => s + kopecks(r[col(name)]), 0);
    expect(sum('Изменение кассы, ₽')).toBe(t.cashDelta);
    expect(sum('Изменение кошелька владельца, ₽')).toBe(t.ownerDelta);
    expect(t.ownerDelta).toBe(100_000);

    // The two-line purchase: two rows, money only on the first.
    const purchase = rows.filter((r) => r[col('Заметка')] === 'Поставка: 50 шт.');
    expect(purchase.map((r) => r[col('Товар')])).toEqual(['Вода 0,5 л', 'Хлеб']);
    expect(purchase[0]![col('Изменение кассы, ₽')]).toBe('-1450,00');
    expect(purchase[1]![col('Изменение кассы, ₽')]).toBe('');
    expect(purchase[1]![col('Цена за шт., ₽')]).toBe('35,00');
  });

  it('applies the journal filters, so a filtered file matches the filtered totals', async () => {
    const { rows } = parse((await csv('?types=sale&productId=1')).body);
    const t = await totals('&types=sale&productId=1');
    expect(new Set(rows.map((r) => r[col('№ операции')])).size).toBe(t.count);
    expect(t.count).toBeGreaterThan(0);
    expect(rows.every((r) => r[col('Тип')] === 'Продажа')).toBe(true);
    const water = rows.filter((r) => r[col('Товар')] === 'Вода 0,5 л');
    expect(water.reduce((s, r) => s + Number(r[col('Изменение остатка, шт.')]), 0)).toBe(
      t.qtyDelta,
    );
  });

  it('rejects a bad filter like the table does', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/operations.csv?types=nope' });
    expect(res.statusCode).toBe(400);
  });
});
