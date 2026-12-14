import type {
  GameView,
  ProgressResponse,
  ReconciliationResponse,
  RunDaysResponse,
  StockRow,
} from '@game/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';

type App = ReturnType<typeof buildApp>;
let app: App;
beforeEach(() => {
  app = buildApp({ dbPath: ':memory:' });
});
afterEach(async () => {
  await app.close();
});

async function call<T>(method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  const res = await app.inject({ method, url, payload: payload as object });
  return { status: res.statusCode, body: res.json() as T };
}
const ok = async <T>(method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) => {
  const r = await call<T>(method, url, payload);
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  return r.body;
};

/** A stall player without automation: each evening restock what runs low, in one delivery. */
async function restockByHand(storeId: number, target: number) {
  const stock = await ok<StockRow[]>('GET', `/api/stores/${storeId}/stock`);
  const game = await ok<GameView>('GET', '/api/game');
  const store = game.stores.find((s) => s.id === storeId)!;
  let free = store.capacity - store.unitsOnHand;
  let budget = store.cash - store.dailyCosts - game.deliveryFee;
  const items = [];
  for (const s of stock) {
    const want = Math.min(target - s.qty, free, Math.floor(budget / s.unitCost));
    if (s.qty < target / 2 && want > 0) {
      items.push({ productId: s.productId, qty: want });
      free -= want;
      budget -= want * s.unitCost;
    }
  }
  if (items.length) await ok('POST', '/api/operations', { type: 'purchase', storeId, items });
}

const progress = () => ok<ProgressResponse>('GET', '/api/progress');

describe('stages are reachable by playing', () => {
  it('stall → shop → chain with a simple strategy; the chain still reconciles', async () => {
    const log: string[] = [];
    let day = 1;
    const nextDay = async () => {
      const r = await ok<RunDaysResponse>('POST', '/api/days/run', { days: 1 });
      expect(r.stoppedBy, `day ${day}: ${r.stoppedBy?.message}`).toBeNull();
      day = r.game.day;
    };

    // Stall: restock by hand every day until the shop requirements are met.
    while (!(await progress()).progress.next!.ready) {
      expect(day, 'shop not reached in 40 days').toBeLessThan(40);
      await restockByHand(1, 34);
      await nextDay();
    }
    const shopDay = day;
    await ok('POST', '/api/progress/advance');
    log.push(`shop on day ${shopDay}`);

    // Shop: hire a cashier and automate every product.
    await ok('PUT', '/api/stores/1/cashier', { hired: true });
    for (const p of await ok<StockRow[]>('GET', '/api/stores/1/stock')) {
      await ok('POST', '/api/rules', {
        storeId: 1,
        productId: p.productId,
        threshold: 25,
        orderQty: 60,
        maxCashPct: 40,
      });
    }
    while (!(await progress()).progress.next!.ready) {
      expect(day, 'chain not reached in 90 days').toBeLessThan(90);
      await nextDay();
    }
    const chainDay = day;
    await ok('POST', '/api/progress/advance');
    log.push(`chain on day ${chainDay}`);

    // Chain: save up the opening fee and start-up cash, then open a second store.
    const START_CASH = 2_000_000;
    const NEED = 2_500_000 + START_CASH;
    while ((await ok<GameView>('GET', '/api/game')).stores[0]!.cash < NEED + 300_000) {
      expect(day, 'no cash for a second store in 120 days').toBeLessThan(120);
      await nextDay();
    }
    const openDay = day;
    log.push(`second store on day ${openDay}`);
    const opened = await ok<{ game: GameView }>('POST', '/api/stores', {
      name: 'Магазин у парка',
      fundingStoreId: 1,
      startCash: START_CASH,
    });
    const second = opened.game.stores.find((s) => s.name === 'Магазин у парка')!;
    expect(second).toMatchObject({ cash: START_CASH, level: 'shop' });
    for (const p of await ok<StockRow[]>('GET', `/api/stores/${second.id}/stock`)) {
      await ok('POST', '/api/rules', {
        storeId: second.id,
        productId: p.productId,
        threshold: 20,
        orderQty: 40,
        maxCashPct: 30,
        // The second store relies on the demand forecast (stage 7) for its reorder points.
        adaptive: true,
      });
    }
    const run = await ok<RunDaysResponse>('POST', '/api/days/run', { days: 30 });
    expect(run.stoppedBy, run.stoppedBy?.message).toBeNull();
    const rec = await ok<ReconciliationResponse>('GET', '/api/reconciliation');
    expect(rec.ok).toBe(true);
    const network = (await progress()).network;
    expect(network).toHaveLength(2);
    console.info(
      log.join(', '),
      network.map((n) => `${n.name}: profit 7d ${n.profit / 100}`).join('; '),
    );

    // Tuned for "10–15 minutes of play": a few runs of 7 days per stage.
    expect(shopDay).toBeLessThanOrEqual(20);
    expect(chainDay - shopDay).toBeLessThanOrEqual(30);
    expect(openDay - chainDay).toBeLessThanOrEqual(15);
  });
});

describe('stage rules', () => {
  it('advancing too early explains what is missing; nothing changes', async () => {
    const r = await call<{ error: { message: string; code: string } }>(
      'POST',
      '/api/progress/advance',
    );
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('stage_locked');
    expect(r.body.error.message).toMatch(/^Пока рано: не выполнено — /);
    const p = await progress();
    expect(p.progress.stage).toBe('stall');
    expect(p.progress.next!.requirements.map((x) => x.id)).toEqual([
      'capital',
      'unitsSold',
      'daysWithoutLoss',
    ]);
    expect(p.metrics.capital).toBe(2_000_000);
  });

  it('cashier and new stores are locked at the stall', async () => {
    expect((await call('PUT', '/api/stores/1/cashier', { hired: true })).status).toBe(422);
    const r = await call<{ error: { message: string } }>('POST', '/api/stores', {
      name: 'Вторая',
      fundingStoreId: 1,
      startCash: 500_000,
    });
    expect(r.status).toBe(422);
    expect(r.body.error.message).toContain('на этапе «Торговая сеть»');
  });
});
