import { describe, expect, it } from 'vitest';
import { reconcile, replay } from './ledger.ts';
import { buildReport } from './reports.ts';
import { BREAD, WATER, emptyGame, run } from './test-fixtures.ts';

const scenario = () =>
  run(emptyGame(), [
    { type: 'capital', storeId: 1, amount: 100_000 },
    {
      type: 'purchase',
      storeId: 1,
      items: [
        { productId: WATER, qty: 10 },
        { productId: BREAD, qty: 5 },
      ],
      deliveryFee: 1500,
    },
    { type: 'sale', storeId: 1, items: [{ productId: WATER, qty: 4 }] },
    { type: 'sale', storeId: 1, items: [{ productId: BREAD, qty: 2 }] },
    { type: 'sale_missed', storeId: 1, productId: BREAD, qty: 3 },
    { type: 'expense', storeId: 1, kind: 'rent', amount: 5000 },
    { type: 'withdrawal', storeId: 1, amount: 10_000 },
    { type: 'upgrade', storeId: 1, cost: 20_000, note: 'Расширение' },
  ]);

describe('buildReport', () => {
  it('computes P&L: revenue − COGS − operating expenses; purchases, upgrades and owner money are not expenses', () => {
    const { pnl, owner, counts } = buildReport(scenario().journal);
    expect(pnl.revenue).toBe(4 * 5000 + 2 * 4500);
    expect(pnl.cogs).toBe(4 * 3000 + 2 * 2800);
    expect(pnl.grossProfit).toBe(29_000 - 17_600);
    expect(pnl.expenses).toEqual({ rent: 5000, salary: 0, delivery: 1500 });
    expect(pnl.profit).toBe(11_400 - 6500);
    expect(owner).toEqual({ withdrawn: 10_000, deposited: 0, net: 10_000 });
    expect(counts).toMatchObject({ sales: 2, unitsSold: 6, missedUnits: 3 });
  });

  it('cash flow buckets add up to the change of cash', () => {
    const { state, journal } = scenario();
    const { cashFlow } = buildReport(journal);
    expect(cashFlow).toMatchObject({
      capital: 100_000,
      purchases: -44_000,
      upgrades: -20_000,
      withdrawals: -10_000,
    });
    expect(cashFlow.net).toBe(state.stores[1]!.cash);
  });
});

describe('reconcile', () => {
  it('reports every balance as matching when the state came from the journal', () => {
    const { state, journal } = scenario();
    const result = reconcile(state, replay(journal));
    expect(result.ok).toBe(true);
    expect(result.rows.find((r) => r.scope === 'cash' && r.storeId === 1)).toMatchObject({
      // 100 000 capital − 44 000 goods − 1 500 delivery + 29 000 sales − 5 000 rent − 10 000 owner − 20 000 upgrade
      journal: 48_500,
      current: 48_500,
    });
  });

  it('pinpoints a tampered balance', () => {
    const { state, journal } = scenario();
    const tampered = structuredClone(state);
    tampered.stores[1]!.stock[WATER]!.qty += 1;
    const result = reconcile(tampered, replay(journal));
    expect(result.ok).toBe(false);
    expect(result.mismatches).toBe(1);
    expect(result.rows.find((r) => !r.ok)).toMatchObject({
      scope: 'qty',
      storeId: 1,
      productId: WATER,
      journal: 6,
      current: 7,
    });
  });

  it('flags an operation missing from the journal', () => {
    const { state, journal } = scenario();
    const result = reconcile(state, replay(journal.slice(0, -1)));
    expect(result.rows.filter((r) => !r.ok).map((r) => r.scope)).toEqual(['cash']);
  });
});
