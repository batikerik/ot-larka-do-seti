import type {
  ApiErrorBody,
  CommandResponse,
  GameView,
  OperationsPage,
  ReconciliationResponse,
  ReportResponse,
  StockRow,
} from '@game/domain';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { openDatabase } from './db/database.ts';

type App = ReturnType<typeof buildApp>;

// One temp folder for file-backed tests, removed at the end (Windows keeps SQLite files locked
// until every connection is closed, so cleanup per test would mask the real failure).
const tmp = mkdtempSync(join(tmpdir(), 'stall-'));
let dbCounter = 0;
const tempDbPath = () => join(tmp, `game-${(dbCounter += 1)}.db`);
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let app: App;

beforeEach(() => {
  app = buildApp({ dbPath: ':memory:' });
});
afterEach(async () => {
  await app.close();
});

async function get<T>(url: string): Promise<T> {
  const res = await app.inject({ method: 'GET', url });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<T>();
}

async function post(url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as object });
}

const WATER = 1;
const BREAD = 2;

async function buy(productId: number, qty: number) {
  const res = await post('/api/operations', {
    type: 'purchase',
    storeId: 1,
    items: [{ productId, qty }],
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<CommandResponse>();
}

async function sell(productId: number, qty: number) {
  return post('/api/operations', { type: 'sale', storeId: 1, items: [{ productId, qty }] });
}

describe('new game', () => {
  it('starts as a stall with 20 000 ₽, six products and the capital in the journal', async () => {
    const game = await get<GameView>('/api/game');
    expect(game).toMatchObject({ day: 1, stage: 'stall', stageLabel: 'Ларёк', ownerWallet: 0 });
    expect(game.stores).toEqual([
      expect.objectContaining({
        id: 1,
        name: 'Ларёк у остановки',
        cash: 2_000_000,
        unitsOnHand: 0,
      }),
    ]);
    const stock = await get<StockRow[]>('/api/stores/1/stock');
    expect(stock.map((s) => s.name)).toEqual([
      'Вода 0,5 л',
      'Хлеб',
      'Молоко 1 л',
      'Чипсы',
      'Жвачка',
      'Кофе с собой',
    ]);
    const ops = await get<OperationsPage>('/api/operations');
    expect(ops.rows.map((o) => [o.type, o.source, o.cashDelta])).toEqual([
      ['capital', 'system', 2_000_000],
    ]);
  });

  it('POST /api/game/new wipes progress and restarts with the given seed', async () => {
    await buy(WATER, 10);
    const res = await post('/api/game/new', { seed: 7 });
    expect(res.statusCode).toBe(200);
    expect(res.json<GameView>()).toMatchObject({ seed: 7, stores: [{ cash: 2_000_000 }] });
    expect((await get<OperationsPage>('/api/operations')).totals.count).toBe(1);
  });
});

describe('purchase and sale (the main scenario)', () => {
  it('purchase adds stock and takes money; sale takes stock and adds money; feed shows before → after', async () => {
    const bought = await buy(WATER, 20);
    // 20 × 25 ₽ goods + 300 ₽ delivery
    expect(bought.operations.map((o) => [o.type, o.cashBefore, o.cashAfter])).toEqual([
      ['purchase', 2_000_000, 1_950_000],
      ['expense', 1_950_000, 1_920_000],
    ]);
    expect(bought.operations[0]!.lines[0]).toMatchObject({
      productName: 'Вода 0,5 л',
      qtyBefore: 0,
      qtyAfter: 20,
    });

    const res = await sell(WATER, 3);
    expect(res.statusCode).toBe(201);
    const sold = res.json<CommandResponse>();
    expect(sold.operations[0]).toMatchObject({
      type: 'sale',
      cashDelta: 13_500,
      cashAfter: 1_933_500,
    });
    expect(sold.operations[0]!.lines[0]).toMatchObject({ qtyBefore: 20, qtyAfter: 17 });
    expect(sold.game.stores[0]).toMatchObject({ cash: 1_933_500, unitsOnHand: 17 });

    const stock = await get<StockRow[]>('/api/stores/1/stock');
    expect(stock.find((s) => s.productId === WATER)).toMatchObject({ qty: 17, avgCost: 2500 });
  });

  it('cannot sell more than in stock: 422 with a clear message and nothing written', async () => {
    await buy(WATER, 3);
    const before = await get<OperationsPage>('/api/operations');
    const res = await sell(WATER, 5);
    expect(res.statusCode).toBe(422);
    expect(res.json<ApiErrorBody>().error).toMatchObject({
      code: 'insufficient_stock',
      message: 'Недостаточно товара «Вода 0,5 л»: на складе 3, запрошено 5.',
      details: { available: 3, requested: 5 },
    });
    const after = await get<OperationsPage>('/api/operations');
    expect(after.totals).toEqual(before.totals);
  });

  it('an order the cash cannot cover is refused with the shortfall and the max affordable quantity', async () => {
    // Leave 1 000 ₽ in the till; 20 chips × 90 ₽ + 300 ₽ delivery = 2 100 ₽.
    await post('/api/operations', { type: 'withdrawal', storeId: 1, amount: 1_900_000 });
    const before = await get<OperationsPage>('/api/operations');
    const res = await post('/api/operations', {
      type: 'purchase',
      storeId: 1,
      items: [{ productId: 4, qty: 20 }],
    });
    expect(res.statusCode).toBe(422);
    const { error } = res.json<ApiErrorBody>();
    // Intl puts a non-breaking space between thousands; compare with plain spaces.
    expect({ ...error, message: error.message.replace(/\s/g, ' ') }).toEqual({
      code: 'insufficient_cash',
      message:
        'Не хватает 1 100 ₽ на заказ: нужно 2 100 ₽, в кассе 1 000 ₽. Можно купить максимум 7 шт.',
      details: { required: 210_000, available: 100_000, shortfall: 110_000, maxQty: 7 },
    });
    expect((await get<OperationsPage>('/api/operations')).totals).toEqual(before.totals);
  });

  it('rejects malformed input with 400 before touching the game', async () => {
    const res = await post('/api/operations', {
      type: 'sale',
      storeId: 1,
      items: [{ productId: 1, qty: 1.5 }],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<ApiErrorBody>().error.code).toBe('invalid_request');
    const forbidden = await post('/api/operations', { type: 'capital', storeId: 1, amount: 100 });
    expect(forbidden.statusCode).toBe(400);
  });
});

describe('owner money', () => {
  it('withdrawal moves money to the owner wallet, shown separately and not counted as an expense', async () => {
    const res = await post('/api/operations', { type: 'withdrawal', storeId: 1, amount: 500_000 });
    expect(res.statusCode).toBe(201);
    expect(res.json<CommandResponse>().game).toMatchObject({
      ownerWallet: 500_000,
      stores: [{ cash: 1_500_000 }],
    });
    const report = await get<ReportResponse>('/api/reports');
    expect(report.pnl.expensesTotal).toBe(0);
    expect(report.owner.withdrawn).toBe(500_000);
    expect(report.cashFlow.withdrawals).toBe(-500_000);
  });
});

describe('operations table', () => {
  beforeEach(async () => {
    await buy(WATER, 30);
    await buy(BREAD, 10);
    for (let i = 0; i < 5; i += 1) expect((await sell(WATER, 2)).statusCode).toBe(201);
    expect((await sell(BREAD, 1)).statusCode).toBe(201);
  });

  it('filters by type and product; totals cover all matching rows, not only the page', async () => {
    const page = await get<OperationsPage>(`/api/operations?types=sale&productId=${WATER}&limit=2`);
    expect(page.rows).toHaveLength(2);
    expect(page.totals).toEqual({ count: 5, cashDelta: 5 * 9000, ownerDelta: 0, qtyDelta: -10 });
  });

  it('totals equal the sum of the rows when all rows fit the page', async () => {
    const page = await get<OperationsPage>('/api/operations?limit=500');
    expect(page.totals.count).toBe(page.rows.length);
    expect(page.totals.cashDelta).toBe(page.rows.reduce((s, r) => s + r.cashDelta, 0));
    const game = await get<GameView>('/api/game');
    expect(page.totals.cashDelta).toBe(game.stores[0]!.cash);
  });

  it('searches Cyrillic text case-insensitively in notes and product names', async () => {
    const byProduct = await get<OperationsPage>(
      `/api/operations?search=${encodeURIComponent('ХЛЕБ')}`,
    );
    expect(byProduct.totals.count).toBe(2); // the bread purchase and the bread sale
    const byNote = await get<OperationsPage>(
      `/api/operations?search=${encodeURIComponent('доставка')}`,
    );
    expect(byNote.rows.every((r) => r.expenseKind === 'delivery')).toBe(true);
    expect(byNote.totals.count).toBe(2);
  });

  it('paginates and sorts on the server', async () => {
    const first = await get<OperationsPage>('/api/operations?sort=cashDelta&order=asc&limit=3');
    expect(first.rows.map((r) => r.cashDelta)).toEqual([-75_000, -35_000, -30_000]);
    const next = await get<OperationsPage>(
      '/api/operations?sort=cashDelta&order=asc&limit=3&offset=3',
    );
    expect(next.rows[0]!.id).not.toBe(first.rows[2]!.id);
  });

  it('rejects unknown filter values', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/operations?types=gift' });
    expect(res.statusCode).toBe(400);
  });
});

describe('report', () => {
  it('computes P&L with COGS at purchase cost and delivery as an expense', async () => {
    await buy(WATER, 10);
    await sell(WATER, 4);
    const r = await get<ReportResponse>('/api/reports?storeId=1&dayFrom=1&dayTo=1');
    expect(r.pnl).toMatchObject({
      revenue: 18_000,
      cogs: 10_000,
      grossProfit: 8000,
      expensesTotal: 30_000,
      profit: -22_000,
    });
    expect(r.filter).toEqual({ storeId: 1, dayFrom: 1, dayTo: 1 });
  });
});

describe('reconciliation and storage integrity', () => {
  it('reports every balance as matching after a series of operations', async () => {
    await buy(WATER, 10);
    await sell(WATER, 4);
    await post('/api/operations', { type: 'withdrawal', storeId: 1, amount: 1000 });
    const rec = await get<ReconciliationResponse>('/api/reconciliation');
    expect(rec).toMatchObject({ ok: true, mismatches: 0, operationsChecked: 5 });
    expect(rec.rows.find((r) => r.scope === 'qty' && r.productId === WATER)).toMatchObject({
      productName: 'Вода 0,5 л',
      journal: 6,
      current: 6,
    });
  });

  it('detects a cache that was changed outside the journal', async () => {
    const dbPath = tempDbPath();
    {
      const fileApp = buildApp({ dbPath });
      await fileApp.inject({
        method: 'POST',
        url: '/api/operations',
        payload: { type: 'purchase', storeId: 1, items: [{ productId: WATER, qty: 5 }] },
      });
      await fileApp.close();

      const raw = openDatabase(dbPath);
      raw.prepare('UPDATE stores SET cash = cash + 100 WHERE id = 1').run();
      raw.close();

      const reopened = buildApp({ dbPath });
      const rec = (
        await reopened.inject({ method: 'GET', url: '/api/reconciliation' })
      ).json<ReconciliationResponse>();
      expect(rec.ok).toBe(false);
      expect(rec.rows.filter((r) => !r.ok)).toEqual([
        expect.objectContaining({
          scope: 'cash',
          storeId: 1,
          journal: 1_957_500, // 20 000 ₽ − 5 × 25 ₽ − 300 ₽ delivery
          current: 1_957_600,
        }),
      ]);
      await reopened.close();
    }
  });

  it('keeps progress across a restart', async () => {
    const dbPath = tempDbPath();
    {
      const first = buildApp({ dbPath });
      await first.inject({
        method: 'POST',
        url: '/api/operations',
        payload: { type: 'purchase', storeId: 1, items: [{ productId: BREAD, qty: 7 }] },
      });
      const before = (await first.inject({ method: 'GET', url: '/api/game' })).json<GameView>();
      await first.close();

      const second = buildApp({ dbPath });
      const after = (await second.inject({ method: 'GET', url: '/api/game' })).json<GameView>();
      expect(after).toEqual(before);
      expect(after.stores[0]!.unitsOnHand).toBe(7);
      await second.close();
    }
  });

  it('the database itself refuses negative balances and edits to the journal', async () => {
    const db = openDatabase(':memory:');
    db.prepare(
      "INSERT INTO stores (id, name, opened_day, cash, capacity) VALUES (1, 'x', 1, 0, 10)",
    ).run();
    expect(() => db.prepare('UPDATE stores SET cash = -1 WHERE id = 1').run()).toThrow(/CHECK/);
    db.prepare(
      `INSERT INTO operations (day, store_id, type, source, cash_delta, owner_delta, note,
         cash_after, owner_after, created_at)
       VALUES (1, 1, 'capital', 'system', 5, 0, '', 5, 0, '')`,
    ).run();
    expect(() => db.prepare('UPDATE operations SET cash_delta = 6').run()).toThrow(/append-only/);
    expect(() => db.prepare('DELETE FROM operations').run()).toThrow(/append-only/);
    db.close();
  });
});
