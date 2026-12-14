import type {
  ApiErrorBody,
  OperationsPage,
  ReconciliationResponse,
  RuleView,
  RunDaysResponse,
} from '@game/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { openDatabase, type Db } from './db/database.ts';

type App = ReturnType<typeof buildApp>;
let app: App;
let db: Db;
beforeEach(() => {
  db = openDatabase(':memory:');
  app = buildApp({ db });
});

/** Rules need the shop stage; tests of rules start there directly. */
const unlockShop = () => db.prepare("UPDATE game SET stage = 'shop' WHERE id = 1").run();
afterEach(async () => {
  await app.close();
});

const WATER = 1;
const BREAD = 2;

async function call<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
  status = 200,
) {
  const res = await app.inject({ method, url, payload: payload as object });
  expect(res.statusCode, res.body).toBe(status);
  return (res.body ? res.json() : undefined) as T;
}

const run = (days: number) => call<RunDaysResponse>('POST', '/api/days/run', { days });
const reconcile = () => call<ReconciliationResponse>('GET', '/api/reconciliation');
const buy = (productId: number, qty: number) =>
  call(
    'POST',
    '/api/operations',
    { type: 'purchase', storeId: 1, items: [{ productId, qty }] },
    201,
  );

describe('day simulation over HTTP', () => {
  it('next day pays rent, sells to customers, records missed demand and advances the day', async () => {
    await buy(WATER, 40);
    const r = await run(1);
    expect(r.stoppedBy).toBeNull();
    expect(r.game.day).toBe(2);
    const s = r.reports[0]!.stores[0]!;
    expect(s).toMatchObject({ storeName: 'Ларёк у остановки', expenses: 50_000 });
    expect(s.customers).toBeGreaterThan(0);
    expect(s.unitsSold).toBeGreaterThan(0);
    expect(s.missedStockout).toBeGreaterThan(0); // only water is stocked
    const sim = await call<OperationsPage>('GET', '/api/operations?sources=simulation&limit=500');
    expect(sim.rows.every((o) => o.day === 1)).toBe(true);
    expect(sim.rows.map((o) => o.type)).toEqual(
      expect.arrayContaining(['expense', 'sale', 'sale_missed']),
    );
    expect(sim.totals.cashDelta).toBe(s.revenue - s.expenses);
    expect((await reconcile()).ok).toBe(true);
  });

  it('is reproducible: the same seed and actions give the same journal', async () => {
    const journal = async () => {
      await call('POST', '/api/game/new', { seed: 7 });
      await buy(WATER, 50);
      await buy(BREAD, 30);
      await run(5);
      const page = await call<OperationsPage>('GET', '/api/operations?limit=500&sort=id&order=asc');
      return page.rows.map((o) => ({ ...o, createdAt: '' }));
    };
    expect(await journal()).toEqual(await journal());
  });

  it('stops a multi-day run on the day rent cannot be paid and keeps the earlier days', async () => {
    // Withdraw nearly everything: 400 ₽ left, rent is 500 ₽.
    await call(
      'POST',
      '/api/operations',
      { type: 'withdrawal', storeId: 1, amount: 1_960_000 },
      201,
    );
    const r = await run(3);
    expect(r.reports).toEqual([]);
    expect(r.game.day).toBe(1);
    expect(r.stoppedBy).toMatchObject({
      code: 'insufficient_cash',
      details: { shortfall: 10_000 },
    });
    expect(r.stoppedBy!.message).toContain('Внесите деньги из кошелька владельца');
    const ops = await call<OperationsPage>('GET', '/api/operations?sources=simulation');
    expect(ops.totals.count).toBe(0);

    await call('POST', '/api/operations', { type: 'deposit', storeId: 1, amount: 100_000 }, 201);
    expect((await run(1)).stoppedBy).toBeNull();
  });

  it('keeps the day log', async () => {
    await run(3);
    const log = await call<{ day: number }[]>('GET', '/api/days?limit=2');
    expect(log.map((d) => d.day)).toEqual([3, 2]);
  });
});

describe('automation rules', () => {
  beforeEach(unlockShop);

  it('are locked while the business is a stall', async () => {
    db.prepare("UPDATE game SET stage = 'stall' WHERE id = 1").run();
    const res = await app.inject({
      method: 'POST',
      url: '/api/rules',
      payload: { storeId: 1, productId: 1, threshold: 5, orderQty: 10, maxCashPct: null },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json<ApiErrorBody>().error.message).toContain('когда ларёк станет магазином');
  });

  it('CRUD with validation; unknown rule is 404', async () => {
    const rule = await call<RuleView>(
      'POST',
      '/api/rules',
      { storeId: 1, productId: WATER, threshold: 10, orderQty: 40, maxCashPct: null },
      201,
    );
    expect(rule).toMatchObject({
      id: 1,
      productName: 'Вода 0,5 л',
      enabled: true,
      currentQty: 0,
      stats: { triggers: 0 },
    });
    const off = await call<RuleView>('PATCH', '/api/rules/1', { enabled: false, threshold: 5 });
    expect(off).toMatchObject({ enabled: false, threshold: 5 });
    await call('PATCH', '/api/rules/1', { threshold: 0 }, 400);
    await call('PATCH', '/api/rules/99', { enabled: true }, 404);
    await call(
      'POST',
      '/api/rules',
      { storeId: 1, productId: 999, threshold: 1, orderQty: 1, maxCashPct: null },
      422,
    );
    await call('DELETE', '/api/rules/1', undefined, 204);
    expect(await call<RuleView[]>('GET', '/api/rules')).toEqual([]);
  });

  it('a rule restocks in the evening; its operations are tagged and counted', async () => {
    await call(
      'POST',
      '/api/rules',
      { storeId: 1, productId: WATER, threshold: 15, orderQty: 40, maxCashPct: null },
      201,
    );
    const r = await run(2);
    const auto = r.reports.flatMap((d) => d.stores[0]!.automation);
    expect(auto[0]).toMatchObject({
      ruleId: 1,
      productName: 'Вода 0,5 л',
      status: 'ordered',
      stockBefore: 0,
      ordered: 40,
    });
    const ops = await call<OperationsPage>('GET', '/api/operations?sources=automation&ruleId=1');
    expect(ops.rows.length).toBeGreaterThan(0);
    expect(ops.rows.every((o) => o.ruleId === 1 && o.source === 'automation')).toBe(true);
    const [rule] = await call<RuleView[]>('GET', '/api/rules');
    expect(rule!.stats.triggers).toBeGreaterThanOrEqual(1);
    expect(rule!.stats.unitsOrdered).toBe(auto.reduce((s, a) => s + a.ordered, 0));
    expect(rule!.recent.length).toBeGreaterThan(0);
    // The automated stock was sold on day 2.
    expect(r.reports[1]!.stores[0]!.unitsSold).toBeGreaterThan(0);
    expect((await reconcile()).ok).toBe(true);
  });

  it('a rule that cannot pay records a refusal with the reason, not a silent skip', async () => {
    await call(
      'POST',
      '/api/operations',
      { type: 'withdrawal', storeId: 1, amount: 1_940_000 },
      201,
    );
    await call(
      'POST',
      '/api/rules',
      { storeId: 1, productId: COFFEE, threshold: 5, orderQty: 30, maxCashPct: 10 },
      201,
    );
    const r = await run(1);
    const [outcome] = r.reports[0]!.stores[0]!.automation;
    expect(outcome).toMatchObject({ status: 'rejected', ordered: 0 });
    const ops = await call<OperationsPage>('GET', '/api/operations?types=order_rejected');
    expect(ops.rows[0]!.note).toContain('автозаказ их не тратит');
  });

  it('a deleted rule keeps its history in the journal', async () => {
    await call(
      'POST',
      '/api/rules',
      { storeId: 1, productId: WATER, threshold: 15, orderQty: 20, maxCashPct: null },
      201,
    );
    await run(1);
    await call('DELETE', '/api/rules/1', undefined, 204);
    const ops = await call<OperationsPage>('GET', '/api/operations?ruleId=1');
    expect(ops.totals.count).toBeGreaterThan(0);
  });
});

describe('performance', () => {
  it('simulates 30 days with rules for every product quickly and the books still balance', async () => {
    unlockShop();
    for (let productId = 1; productId <= 6; productId += 1) {
      await call(
        'POST',
        '/api/rules',
        { storeId: 1, productId, threshold: 10, orderQty: 25, maxCashPct: 40 },
        201,
      );
    }
    const started = performance.now();
    const r = await run(30);
    const ms = performance.now() - started;
    console.info(
      `30 days: ${Math.round(ms)} ms, ${r.reports.reduce((s, d) => s + d.operations, 0)} operations`,
    );
    expect(r.reports.length + (r.stoppedBy ? 1 : 0)).toBeGreaterThan(0);
    expect(ms).toBeLessThan(5000);
    expect((await reconcile()).ok).toBe(true);
    const err = r.stoppedBy as ApiErrorBody['error'] | null;
    if (err) expect(err.code).toBe('insufficient_cash');
  });
});

const COFFEE = 6;
