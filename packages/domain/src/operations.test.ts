import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.ts';
import { applyCommand, maxAffordableQty } from './operations.ts';
import { BREAD, COFFEE, WATER, emptyGame, playerCtx, run } from './test-fixtures.ts';
import type { Command } from './types.ts';

const capital = (storeId: number, amount: number): Command => ({
  type: 'capital',
  storeId,
  amount,
});

function rejected(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e;
    throw e;
  }
  throw new Error('expected a DomainError');
}

describe('purchase', () => {
  it('increases stock and inventory value, decreases cash; delivery is a separate expense', () => {
    const { state, journal } = run(emptyGame(), [
      capital(1, 100_000),
      { type: 'purchase', storeId: 1, items: [{ productId: WATER, qty: 10 }], deliveryFee: 2000 },
    ]);
    const store = state.stores[1]!;
    expect(store.stock[WATER]).toMatchObject({ qty: 10, value: 30_000 });
    expect(store.cash).toBe(100_000 - 30_000 - 2000);
    expect(journal.map((o) => [o.type, o.cashDelta, o.expenseKind])).toEqual([
      ['capital', 100_000, null],
      ['purchase', -30_000, null],
      ['expense', -2000, 'delivery'],
    ]);
    expect(journal[1]!.lines).toEqual([
      {
        productId: WATER,
        qty: 10,
        qtyDelta: 10,
        unitPrice: 3000,
        amount: 30_000,
        costDelta: 30_000,
      },
    ]);
  });

  it('rejects an order the cash cannot cover and says how much is missing and what fits', () => {
    const start = run(emptyGame(), [capital(1, 20_000)]).state;
    const err = rejected(() =>
      applyCommand(
        start,
        { type: 'purchase', storeId: 1, items: [{ productId: WATER, qty: 10 }], deliveryFee: 2000 },
        playerCtx,
      ),
    );
    expect(err.code).toBe('insufficient_cash');
    expect(err.details).toMatchObject({
      required: 32_000,
      available: 20_000,
      shortfall: 12_000,
      maxQty: 6,
    });
    expect(err.message).toBe(
      'Не хватает 120 ₽ на заказ: нужно 320 ₽, в кассе 200 ₽. Можно купить максимум 6 шт.',
    );
  });

  it('rejects an order that does not fit the storage', () => {
    const start = run(emptyGame(), [capital(2, 1_000_000)]).state;
    const err = rejected(() =>
      applyCommand(
        start,
        { type: 'purchase', storeId: 2, items: [{ productId: BREAD, qty: 51 }], deliveryFee: 0 },
        playerCtx,
      ),
    );
    expect(err.code).toBe('capacity_exceeded');
    expect(err.details).toEqual({ free: 50, requested: 51 });
  });

  it('computes the max affordable quantity', () => {
    expect(maxAffordableQty(20_000, 3000, 2000, 100)).toBe(6);
    expect(maxAffordableQty(20_000, 3000, 2000, 4)).toBe(4);
    expect(maxAffordableQty(1000, 3000, 2000, 100)).toBe(0);
  });
});

describe('sale', () => {
  const stocked = () =>
    run(emptyGame(), [
      capital(1, 100_000),
      { type: 'purchase', storeId: 1, items: [{ productId: WATER, qty: 5 }], deliveryFee: 0 },
    ]).state;

  it('decreases stock, increases cash by the shelf price and records COGS', () => {
    const result = applyCommand(
      stocked(),
      { type: 'sale', storeId: 1, items: [{ productId: WATER, qty: 2 }] },
      playerCtx,
    );
    const store = result.state.stores[1]!;
    expect(store.stock[WATER]).toMatchObject({ qty: 3, value: 9000 });
    expect(store.cash).toBe(100_000 - 15_000 + 10_000);
    expect(result.operations[0]).toMatchObject({ type: 'sale', cashDelta: 10_000 });
    expect(result.operations[0]!.lines[0]).toMatchObject({
      qtyDelta: -2,
      amount: 10_000,
      costDelta: -6000,
    });
  });

  it('cannot sell what is not in stock and does not change anything', () => {
    const before = stocked();
    const err = rejected(() =>
      applyCommand(
        before,
        { type: 'sale', storeId: 1, items: [{ productId: WATER, qty: 6 }] },
        playerCtx,
      ),
    );
    expect(err.code).toBe('insufficient_stock');
    expect(err.message).toBe('Недостаточно товара «Вода»: на складе 5, запрошено 6.');
    expect(before.stores[1]!.stock[WATER]!.qty).toBe(5);
  });

  it('checks duplicate lines against the running stock', () => {
    const err = rejected(() =>
      applyCommand(
        stocked(),
        {
          type: 'sale',
          storeId: 1,
          items: [
            { productId: WATER, qty: 3 },
            { productId: WATER, qty: 3 },
          ],
        },
        playerCtx,
      ),
    );
    expect(err.details).toMatchObject({ available: 2, requested: 3 });
  });

  it('selling the last unit takes all remaining inventory value (no rounding leftovers)', () => {
    let state = run(emptyGame(), [capital(1, 100_000)]).state;
    // 3 units at different costs make an average that is not a whole kopeck.
    state.products[COFFEE] = { ...state.products[COFFEE]!, unitCost: 1000 };
    state = applyCommand(
      state,
      { type: 'purchase', storeId: 1, items: [{ productId: COFFEE, qty: 2 }], deliveryFee: 0 },
      playerCtx,
    ).state;
    state.products[COFFEE] = { ...state.products[COFFEE]!, unitCost: 1001 };
    state = applyCommand(
      state,
      { type: 'purchase', storeId: 1, items: [{ productId: COFFEE, qty: 1 }], deliveryFee: 0 },
      playerCtx,
    ).state;
    const sell = (s: typeof state) =>
      applyCommand(
        s,
        { type: 'sale', storeId: 1, items: [{ productId: COFFEE, qty: 1 }] },
        playerCtx,
      );
    const a = sell(state);
    const b = sell(a.state);
    const c = sell(b.state);
    const cogs = [a, b, c].map((r) => -r.operations[0]!.lines[0]!.costDelta);
    expect(cogs.reduce((x, y) => x + y)).toBe(3001);
    expect(c.state.stores[1]!.stock[COFFEE]).toMatchObject({ qty: 0, value: 0 });
  });
});

describe('owner money', () => {
  it('withdrawal moves money from the store cash to the owner wallet', () => {
    const { state, journal } = run(emptyGame(), [
      capital(1, 50_000),
      { type: 'withdrawal', storeId: 1, amount: 20_000 },
    ]);
    expect(state.stores[1]!.cash).toBe(30_000);
    expect(state.ownerWallet).toBe(20_000);
    expect(journal[1]).toMatchObject({
      type: 'withdrawal',
      cashDelta: -20_000,
      ownerDelta: 20_000,
    });
  });

  it('cannot withdraw more than the cash', () => {
    const start = run(emptyGame(), [capital(1, 500)]).state;
    const err = rejected(() =>
      applyCommand(start, { type: 'withdrawal', storeId: 1, amount: 501 }, playerCtx),
    );
    expect(err.code).toBe('insufficient_cash');
  });

  it('deposit moves money back and needs enough in the wallet', () => {
    const { state } = run(emptyGame(), [
      capital(1, 50_000),
      { type: 'withdrawal', storeId: 1, amount: 20_000 },
      { type: 'deposit', storeId: 2, amount: 5000 },
    ]);
    expect(state.ownerWallet).toBe(15_000);
    expect(state.stores[2]!.cash).toBe(5000);
    const err = rejected(() =>
      applyCommand(state, { type: 'deposit', storeId: 2, amount: 15_001 }, playerCtx),
    );
    expect(err.code).toBe('insufficient_owner_funds');
  });
});

describe('other operations', () => {
  it('expense needs cash and is tagged with its kind', () => {
    const start = run(emptyGame(), [capital(1, 1000)]).state;
    const ok = applyCommand(
      start,
      { type: 'expense', storeId: 1, kind: 'rent', amount: 1000 },
      playerCtx,
    );
    expect(ok.operations[0]).toMatchObject({
      expenseKind: 'rent',
      cashDelta: -1000,
      note: 'Аренда',
    });
    expect(
      rejected(() =>
        applyCommand(
          ok.state,
          { type: 'expense', storeId: 1, kind: 'salary', amount: 1 },
          playerCtx,
        ),
      ).code,
    ).toBe('insufficient_cash');
  });

  it('transfer moves units and their value between stores as two linked operations', () => {
    const { state, journal } = run(emptyGame(), [
      capital(1, 100_000),
      { type: 'purchase', storeId: 1, items: [{ productId: BREAD, qty: 10 }], deliveryFee: 0 },
      { type: 'transfer', fromStoreId: 1, toStoreId: 2, items: [{ productId: BREAD, qty: 4 }] },
    ]);
    expect(state.stores[1]!.stock[BREAD]).toMatchObject({ qty: 6, value: 16_800 });
    expect(state.stores[2]!.stock[BREAD]).toMatchObject({ qty: 4, value: 11_200 });
    const [out, inn] = journal.slice(-2);
    expect(out).toMatchObject({ storeId: 1, linkedStoreId: 2, cashDelta: 0 });
    expect(inn).toMatchObject({ storeId: 2, linkedStoreId: 1, cashDelta: 0 });
  });

  it('missed sale and rejected order change neither stock nor cash', () => {
    const start = run(emptyGame(), [capital(1, 1000)]).state;
    const { state, journal } = run(start, [
      { type: 'sale_missed', storeId: 1, productId: WATER, qty: 3 },
      {
        type: 'order_rejected',
        storeId: 1,
        items: [{ productId: WATER, qty: 50 }],
        reason: 'Не хватает денег',
      },
    ]);
    expect(state.stores[1]).toEqual(start.stores[1]);
    expect(journal.every((o) => o.cashDelta === 0 && o.lines.every((l) => l.qtyDelta === 0))).toBe(
      true,
    );
    expect(journal[0]!.lines[0]).toMatchObject({ qty: 3, amount: 15_000 });
  });

  it('price change only affects future sales', () => {
    const { state, journal } = run(emptyGame(), [
      capital(1, 100_000),
      { type: 'purchase', storeId: 1, items: [{ productId: WATER, qty: 2 }], deliveryFee: 0 },
      { type: 'sale', storeId: 1, items: [{ productId: WATER, qty: 1 }] },
      { type: 'price_change', storeId: 1, productId: WATER, price: 6000 },
      { type: 'sale', storeId: 1, items: [{ productId: WATER, qty: 1 }] },
    ]);
    expect(journal.filter((o) => o.type === 'sale').map((o) => o.cashDelta)).toEqual([5000, 6000]);
    expect(journal[3]!.note).toBe('Цена «Вода»: 50 ₽ → 60 ₽');
    expect(state.stores[1]!.stock[WATER]!.price).toBe(6000);
  });

  it('never mutates the input state', () => {
    const start = run(emptyGame(), [capital(1, 100_000)]).state;
    const snapshot = structuredClone(start);
    applyCommand(
      start,
      { type: 'purchase', storeId: 1, items: [{ productId: WATER, qty: 3 }], deliveryFee: 100 },
      playerCtx,
    );
    expect(start).toEqual(snapshot);
  });

  it.each<[string, Command]>([
    ['zero quantity', { type: 'sale', storeId: 1, items: [{ productId: WATER, qty: 0 }] }],
    ['fractional quantity', { type: 'sale', storeId: 1, items: [{ productId: WATER, qty: 1.5 }] }],
    ['empty order', { type: 'purchase', storeId: 1, items: [], deliveryFee: 0 }],
    ['negative withdrawal', { type: 'withdrawal', storeId: 1, amount: -5 }],
    ['fractional kopecks', { type: 'deposit', storeId: 1, amount: 0.5 }],
    [
      'same-store transfer',
      { type: 'transfer', fromStoreId: 1, toStoreId: 1, items: [{ productId: WATER, qty: 1 }] },
    ],
  ])('rejects invalid input: %s', (_name, cmd) => {
    expect(rejected(() => applyCommand(emptyGame(), cmd, playerCtx)).code).toBe('invalid_input');
  });

  it('rejects unknown stores and products', () => {
    expect(rejected(() => applyCommand(emptyGame(), capital(9, 1), playerCtx)).code).toBe(
      'unknown_store',
    );
    expect(
      rejected(() =>
        applyCommand(
          emptyGame(),
          { type: 'sale_missed', storeId: 1, productId: 99, qty: 1 },
          playerCtx,
        ),
      ).code,
    ).toBe('unknown_product');
  });

  it('stamps every operation with day, source and rule', () => {
    const { operations } = applyCommand(emptyGame(), capital(1, 1), {
      day: 7,
      source: 'automation',
      ruleId: 3,
    });
    expect(operations[0]).toMatchObject({ day: 7, source: 'automation', ruleId: 3 });
  });
});
