import { expect, type APIRequestContext, type Page } from '@playwright/test';

interface Store {
  id: number;
  cash: number;
  capacity: number;
  unitsOnHand: number;
  dailyCosts: number;
}
interface StockRow {
  productId: number;
  qty: number;
  unitCost: number;
}

/** JSON call through the web server's proxy, failing loudly with the server's message. */
export async function api<T = unknown>(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH',
  path: string,
  data?: unknown,
): Promise<T> {
  const res = await request.fetch(`/api${path}`, { method, data });
  expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBe(true);
  return (await res.json()) as T;
}

export const newGame = (request: APIRequestContext, seed = 42) =>
  api(request, 'POST', '/game/new', { seed });

const nextReady = async (request: APIRequestContext) =>
  (await api<{ progress: { next: { ready: boolean } | null } }>(request, 'GET', '/progress'))
    .progress.next?.ready ?? false;

async function runDay(request: APIRequestContext) {
  const r = await api<{ stoppedBy: { message: string } | null }>(request, 'POST', '/days/run', {
    days: 1,
  });
  expect(r.stoppedBy, r.stoppedBy?.message).toBeNull();
}

/** The stall strategy of the progression test: restock by hand each evening, one delivery. */
async function restock(request: APIRequestContext, storeId: number, target: number) {
  const stock = await api<StockRow[]>(request, 'GET', `/stores/${storeId}/stock`);
  const game = await api<{ stores: Store[]; deliveryFee: number }>(request, 'GET', '/game');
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
  if (items.length) await api(request, 'POST', '/operations', { type: 'purchase', storeId, items });
}

/** Plays the stall until the shop requirements are met and upgrades; hires a cashier. */
export async function playToShop(request: APIRequestContext) {
  for (let i = 0; !(await nextReady(request)); i += 1) {
    expect(i, 'shop not reached in 40 days').toBeLessThan(40);
    await restock(request, 1, 34);
    await runDay(request);
  }
  await api(request, 'POST', '/progress/advance');
  await api(request, 'PUT', '/stores/1/cashier', { hired: true });
}

/** Adaptive rules for every product of a store. */
export async function automateAll(request: APIRequestContext, storeId: number) {
  for (const p of await api<StockRow[]>(request, 'GET', `/stores/${storeId}/stock`)) {
    await api(request, 'POST', '/rules', {
      storeId,
      productId: p.productId,
      threshold: 25,
      orderQty: 60,
      maxCashPct: 40,
      adaptive: true,
    });
  }
}

/** From the shop to a chain of two stores, then a few more days for the second store. */
export async function playToChain(request: APIRequestContext) {
  for (let i = 0; !(await nextReady(request)); i += 1) {
    expect(i, 'chain not reached in 60 days').toBeLessThan(60);
    await runDay(request);
  }
  await api(request, 'POST', '/progress/advance');
  const need = 2_500_000 + 2_000_000 + 300_000;
  for (let i = 0; ; i += 1) {
    const g = await api<{ stores: Store[] }>(request, 'GET', '/game');
    if (g.stores[0]!.cash >= need) break;
    expect(i, 'no cash for a second store in 40 days').toBeLessThan(40);
    await runDay(request);
  }
  const opened = await api<{ game: { stores: (Store & { name: string })[] } }>(
    request,
    'POST',
    '/stores',
    { name: 'Магазин у парка', fundingStoreId: 1, startCash: 2_000_000 },
  );
  const second = opened.game.stores.find((s) => s.name === 'Магазин у парка')!;
  await automateAll(request, second.id);
  await api(request, 'POST', '/days/run', { days: 10 });
}

/** A KPI tile's value, e.g. "19 200 ₽" (the separator is a non-breaking space). */
export const tile = (page: Page, label: string) =>
  page.getByRole('group', { name: label }).locator('p').last();
