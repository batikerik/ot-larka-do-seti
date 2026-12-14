import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.ts';
import { reconcile, replay } from './ledger.ts';
import { applyCommand } from './operations.ts';
import { buildReport } from './reports.ts';
import { createRng, hashSeed, poisson } from './rng.ts';
import { localTaste, priceFactor, simulateDay, type DayParams } from './simulation.ts';
import { BREAD, COFFEE, WATER, emptyGame, run } from './test-fixtures.ts';
import type { GameState, OperationDraft } from './types.ts';

const params = (day: number, overrides: Partial<DayParams> = {}): DayParams => ({
  day,
  seed: 42,
  deliveryFee: 300,
  stores: {
    1: { name: 'Ларёк', rent: 50_000, salary: 0, serviceCapacity: 45 },
    2: { name: 'Магазин', rent: 50_000, salary: 0, serviceCapacity: 45 },
  },
  demand: {
    [WATER]: { baseDemand: 14, refPrice: 5000, elasticity: 1.5 },
    [BREAD]: { baseDemand: 12, refPrice: 4500, elasticity: 1.2 },
    [COFFEE]: { baseDemand: 10, refPrice: 12_000, elasticity: 1.5 },
  },
  rules: [],
  ...overrides,
});

function stocked(): { state: GameState; journal: OperationDraft[] } {
  return run(emptyGame(), [
    { type: 'capital', storeId: 1, amount: 2_000_000 },
    { type: 'capital', storeId: 2, amount: 2_000_000 },
    {
      type: 'purchase',
      storeId: 1,
      items: [
        { productId: WATER, qty: 40 },
        { productId: BREAD, qty: 30 },
        { productId: COFFEE, qty: 25 },
      ],
      deliveryFee: 0,
    },
    { type: 'purchase', storeId: 2, items: [{ productId: WATER, qty: 10 }], deliveryFee: 0 },
  ]);
}

function simulate(days: number, p: (day: number) => DayParams = params) {
  let { state, journal } = stocked();
  const summaries = [];
  for (let day = 1; day <= days; day += 1) {
    const r = simulateDay(state, p(day));
    state = r.state;
    journal = [...journal, ...r.operations];
    summaries.push(r.stores);
  }
  return { state, journal, summaries };
}

describe('rng', () => {
  it('is deterministic and roughly uniform', () => {
    const a = createRng(7);
    const b = createRng(7);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b()));
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
    expect(hashSeed(1, 2)).not.toBe(hashSeed(2, 1));
  });

  it('poisson has the requested mean', () => {
    const rng = createRng(1);
    for (const lambda of [3, 12, 60]) {
      const n = 4000;
      let sum = 0;
      for (let i = 0; i < n; i += 1) sum += poisson(rng, lambda);
      expect(sum / n).toBeGreaterThan(lambda * 0.95);
      expect(sum / n).toBeLessThan(lambda * 1.05);
    }
  });
});

describe('demand model', () => {
  it('local taste stays within 0.6×–1.6× and depends on store and product', () => {
    const tastes = [1, 2].flatMap((s) => [WATER, BREAD, COFFEE].map((p) => localTaste(42, s, p)));
    for (const t of tastes) {
      expect(t).toBeGreaterThanOrEqual(0.6);
      expect(t).toBeLessThan(1.6);
    }
    expect(new Set(tastes).size).toBe(tastes.length);
  });

  it('higher price means fewer customers', () => {
    const profile = { baseDemand: 10, refPrice: 5000, elasticity: 1.5 };
    expect(priceFactor(profile, 5000)).toBe(1);
    expect(priceFactor(profile, 10_000)).toBeLessThan(0.4);
    expect(priceFactor(profile, 4000)).toBeGreaterThan(1.3);
  });
});

describe('simulateDay', () => {
  it('same seed and state give exactly the same operations', () => {
    expect(simulate(5).journal).toEqual(simulate(5).journal);
  });

  it('a different seed gives a different day', () => {
    const other = simulate(1, (d) => params(d, { seed: 43 }));
    expect(other.journal).not.toEqual(simulate(1).journal);
  });

  it('pays rent in the morning, sells, records missed demand; all ops tagged as simulation', () => {
    const { journal, summaries } = simulate(1);
    // Fixture setup is also stamped day 1 (by the player), so take what the day itself produced.
    const day = journal.slice(stocked().journal.length);
    expect(day[0]).toMatchObject({
      type: 'expense',
      expenseKind: 'rent',
      cashDelta: -50_000,
      source: 'simulation',
    });
    expect(day.every((o) => o.source === 'simulation')).toBe(true);
    const [s1, s2] = summaries[0]!;
    expect(s1!.customers).toBeGreaterThan(20);
    expect(s1!.served).toBeGreaterThan(0);
    expect(s1!.revenue).toBe(
      day.filter((o) => o.type === 'sale' && o.storeId === 1).reduce((s, o) => s + o.cashDelta, 0),
    );
    // Store 2 has only 10 water: bread and coffee customers must become missed demand.
    expect(s2!.missedStockout).toBeGreaterThan(0);
    expect(day.some((o) => o.type === 'sale_missed' && o.storeId === 2)).toBe(true);
  });

  it('never oversells and the journal still reconciles after 30 days', () => {
    const { state, journal } = simulate(30);
    for (const store of Object.values(state.stores)) {
      for (const item of Object.values(store.stock)) expect(item.qty).toBeGreaterThanOrEqual(0);
    }
    expect(reconcile(state, replay(journal)).ok).toBe(true);
    const { cashFlow } = buildReport(journal);
    expect(cashFlow.net).toBe(state.stores[1]!.cash + state.stores[2]!.cash);
  });

  it('customers above the service capacity leave and are recorded as missed (queue)', () => {
    const { summaries, journal } = simulate(1, (d) =>
      params(d, { stores: { 1: { name: 'Ларёк', rent: 0, salary: 0, serviceCapacity: 5 } } }),
    );
    const s = summaries[0]![0]!;
    expect(s.served).toBeLessThanOrEqual(5);
    expect(s.missedQueue).toBeGreaterThan(0);
    expect(journal.some((o) => o.note.startsWith('Не дождались'))).toBe(true);
  });

  it('refuses the whole day when a store cannot pay rent, with the shortfall', () => {
    const poor = run(emptyGame(), [{ type: 'capital', storeId: 1, amount: 10_000 }]).state;
    let error: unknown;
    try {
      simulateDay(poor, params(1));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).details).toMatchObject({ storeId: 1, shortfall: 40_000 });
    expect((error as DomainError).message).toMatch(
      /^Не удалось провести день 1: в «Ларёк» не хватает 400 ₽/,
    );
  });

  it('a deposit from the owner lets the day start', () => {
    let state = run(emptyGame(), [
      { type: 'capital', storeId: 1, amount: 100_000 },
      { type: 'withdrawal', storeId: 1, amount: 90_000 },
    ]).state;
    state = applyCommand(
      state,
      { type: 'deposit', storeId: 1, amount: 60_000 },
      { day: 1, source: 'player' },
    ).state;
    expect(() =>
      simulateDay(
        state,
        params(1, {
          stores: { 1: { name: 'Ларёк', rent: 50_000, salary: 0, serviceCapacity: 45 } },
        }),
      ),
    ).not.toThrow();
  });
});
