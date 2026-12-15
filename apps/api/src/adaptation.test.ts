import {
  ADAPTATION,
  adaptiveOrder,
  STORE_LEVELS,
  UNITS_PER_CUSTOMER,
  type AdaptationResponse,
  type OperationsPage,
  type ReconciliationResponse,
  type RuleView,
  type RunDaysResponse,
} from '@game/domain';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { openDatabase, type Db } from './db/database.ts';

type App = ReturnType<typeof buildApp>;
let app: App;
let db: Db;
beforeEach(() => {
  db = openDatabase(':memory:');
  app = buildApp({ db });
});
afterEach(async () => {
  await app.close();
});

const tmp = mkdtempSync(join(tmpdir(), 'adaptation-test-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const WATER = 1;

async function call<T>(method: 'GET' | 'POST', url: string, payload?: unknown, status = 200) {
  const res = await app.inject({ method, url, payload: payload as object });
  expect(res.statusCode, res.body).toBe(status);
  return res.json() as T;
}

const adaptation = (days = 60) =>
  call<AdaptationResponse>('GET', `/api/adaptation?storeId=1&days=${days}`);
const run = async (days: number) => {
  const r = await call<RunDaysResponse>('POST', '/api/days/run', { days });
  expect(r.stoppedBy, r.stoppedBy?.message).toBeNull();
  return r;
};
const buyWater = (qty: number) =>
  call(
    'POST',
    '/api/operations',
    { type: 'purchase', storeId: 1, items: [{ productId: WATER, qty }] },
    201,
  );

describe('GET /api/adaptation', () => {
  it('starts at the catalog: coefficient 1, forecast = baseline, no history', async () => {
    const a = await adaptation();
    expect(a.day).toBe(1);
    expect(a.history).toEqual([]);
    expect(a.automationUnlocked).toBe(false);
    expect(a.settings).toMatchObject({ alpha: ADAPTATION.alpha, minCoef: 0.5, maxCoef: 2 });
    expect(a.products).toHaveLength(6);
    for (const p of a.products) {
      expect(p).toMatchObject({ coef: 1, days: 0, last: null, rule: null });
      expect(p.forecast).toBeCloseTo(p.baseline);
      expect(p.recommended).toEqual(adaptiveOrder(p.sellable));
    }
    // A stall serves only so many customers: the rules order for that, not the whole demand.
    const total = (k: 'forecast' | 'sellable') => a.products.reduce((s, p) => s + p[k], 0);
    expect(total('sellable')).toBeLessThan(total('forecast'));
    expect(total('sellable')).toBeCloseTo(STORE_LEVELS.stall.serviceCapacity * UNITS_PER_CUSTOMER);
    for (const p of a.products) {
      expect(p.sellable / p.forecast).toBeCloseTo(total('sellable') / total('forecast'));
    }
  });

  it('learns from each simulated day; its data equals the journal', async () => {
    await buyWater(40);
    await run(5);
    const a = await adaptation();
    expect(a.day).toBe(6);
    expect(a.history).toHaveLength(5 * 6);
    for (const p of a.products) {
      expect(p.days).toBe(5);
      expect(p.coef).toBeGreaterThanOrEqual(ADAPTATION.minCoef);
      expect(p.coef).toBeLessThanOrEqual(ADAPTATION.maxCoef);
      expect(p.last!.day).toBe(5);
      expect(p.coef).toBeCloseTo(p.last!.coefAfter);
    }
    // Every history point is backed by journal operations of the simulation.
    const journal = db
      .prepare(
        `SELECT o.day, l.product_id AS productId,
                SUM(CASE WHEN o.type = 'sale' THEN l.qty ELSE 0 END) AS sold,
                SUM(CASE WHEN o.type = 'sale_missed' THEN l.qty ELSE 0 END) AS missed
         FROM operations o JOIN operation_lines l ON l.operation_id = o.id
         WHERE o.source = 'simulation' AND o.type IN ('sale', 'sale_missed')
         GROUP BY o.day, l.product_id`,
      )
      .all() as { day: number; productId: number; sold: number; missed: number }[];
    const byKey = new Map(journal.map((j) => [`${j.day}:${j.productId}`, j]));
    for (const h of a.history) {
      const j = byKey.get(`${h.day}:${h.productId}`) ?? { sold: 0, missed: 0 };
      expect(h.sold).toBe(j.sold);
      expect(h.missedStockout + h.missedQueue).toBe(j.missed);
      expect(h.actual).toBe(h.sold + h.missedStockout + h.missedQueue);
      expect(h.coefAfter).toBeCloseTo(
        Math.min(
          2,
          Math.max(0.5, h.coefBefore + ADAPTATION.alpha * (h.actual / h.baseline - h.coefBefore)),
        ),
      );
    }
  });

  it('limits history to the requested window', async () => {
    await run(4);
    expect((await adaptation(2)).history.map((h) => h.day)).toEqual(
      [3, 4].flatMap((d) => Array(6).fill(d)), // day is 5: the last two days
    );
  });

  it('rejects an unknown store and a bad query', async () => {
    expect((await app.inject({ url: '/api/adaptation?storeId=9' })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/adaptation' })).statusCode).toBe(400);
  });
});

describe('POST /api/adaptation/reset', () => {
  it('returns to the catalog and leaves the journal and balances alone', async () => {
    await buyWater(40);
    await run(6);
    const before = await call<OperationsPage>('GET', '/api/operations?limit=1');
    expect((await adaptation()).products.some((p) => p.coef !== 1)).toBe(true);

    expect(await call('POST', '/api/adaptation/reset')).toEqual({ reset: 6 });
    const a = await adaptation();
    expect(a.history).toEqual([]);
    expect(a.products.every((p) => p.coef === 1 && p.days === 0)).toBe(true);
    const after = await call<OperationsPage>('GET', '/api/operations?limit=1');
    expect(after.totals).toEqual(before.totals);
    expect(after.rows[0]!.id).toBe(before.rows[0]!.id);
    expect((await call<ReconciliationResponse>('GET', '/api/reconciliation')).ok).toBe(true);

    // Learning starts again from the next day.
    await run(1);
    expect((await adaptation()).products.every((p) => p.days === 1)).toBe(true);
  });
});

describe('adaptive automation rules', () => {
  it('order by the forecast instead of their own numbers and say so', async () => {
    db.prepare("UPDATE game SET stage = 'shop' WHERE id = 1").run();
    await run(5); // let the model see some days first
    const rule = await call<RuleView>(
      'POST',
      '/api/rules',
      { storeId: 1, productId: WATER, threshold: 1, orderQty: 1, maxCashPct: null, adaptive: true },
      201,
    );
    const forecast = (await adaptation()).products.find((p) => p.productId === WATER)!;
    expect(rule.adaptive).toBe(true);
    expect(rule.effective).toEqual({ ...forecast.recommended, forecast: forecast.sellable });

    await run(1);
    const orders = await call<OperationsPage>(
      'GET',
      `/api/operations?ruleId=${rule.id}&types=purchase`,
    );
    expect(orders.rows).toHaveLength(1);
    expect(orders.rows[0]!.note).toContain('адаптивного порога');
    expect(orders.rows[0]!.lines[0]!.qty).toBeGreaterThan(1); // the manual orderQty is 1

    // Switching it off returns to the player's numbers.
    await app.inject({
      method: 'PATCH',
      url: `/api/rules/${rule.id}`,
      payload: { adaptive: false },
    });
    const manual = (await call<RuleView[]>('GET', '/api/rules'))[0]!;
    expect(manual).toMatchObject({ adaptive: false, effective: null, threshold: 1, orderQty: 1 });
  });

  it('rules are manual unless asked otherwise', async () => {
    db.prepare("UPDATE game SET stage = 'shop' WHERE id = 1").run();
    const rule = await call<RuleView>(
      'POST',
      '/api/rules',
      { storeId: 1, productId: WATER, threshold: 5, orderQty: 10, maxCashPct: null },
      201,
    );
    expect(rule).toMatchObject({ adaptive: false, effective: null });
  });
});

describe('persistence', () => {
  it('the model survives a restart', async () => {
    const path = join(tmp, 'game.db');
    let file = buildApp({ dbPath: path });
    await file.inject({ method: 'POST', url: '/api/days/run', payload: { days: 3 } });
    const before = (await file.inject({ url: '/api/adaptation?storeId=1' })).json();
    await file.close();
    file = buildApp({ dbPath: path });
    const after = (await file.inject({ url: '/api/adaptation?storeId=1' })).json();
    await file.close();
    expect(after).toEqual(before);
    expect((after as AdaptationResponse).history).toHaveLength(18);
  });
});
