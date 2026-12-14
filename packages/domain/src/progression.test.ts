import { describe, expect, it } from 'vitest';
import { buildReport } from './reports.ts';
import { evaluateProgress, stageAtLeast, STAGE_STEPS } from './progression.ts';
import { WATER, emptyGame, run } from './test-fixtures.ts';
import { DomainError } from './errors.ts';
import { applyCommand } from './operations.ts';

describe('stage progress', () => {
  const zero = { capital: 0, unitsSold: 0, daysWithoutLoss: 0, profitLast7: 0 };

  it('lists every requirement with current value and what is missing', () => {
    const p = evaluateProgress('stall', {
      ...zero,
      capital: 3_100_000,
      unitsSold: 100,
      daysWithoutLoss: 5,
    });
    expect(p.next!.to).toBe('shop');
    expect(p.next!.requirements.map((r) => [r.id, r.met])).toEqual([
      ['capital', true],
      ['unitsSold', false],
      ['daysWithoutLoss', true],
    ]);
    expect(p.next!.ready).toBe(false);
  });

  it('is ready when everything is met; the chain is the last stage', () => {
    const shop = STAGE_STEPS[1]!;
    const metrics = {
      ...zero,
      capital: shop.requirements[0]!.target,
      profitLast7: shop.requirements[1]!.target,
    };
    expect(evaluateProgress('shop', metrics).next!.ready).toBe(true);
    expect(evaluateProgress('chain', metrics).next).toBeNull();
    expect(stageAtLeast('chain', 'shop')).toBe(true);
    expect(stageAtLeast('stall', 'shop')).toBe(false);
  });
});

describe('transfer of money between stores', () => {
  const funded = () => run(emptyGame(), [{ type: 'capital', storeId: 1, amount: 100_000 }]).state;

  it('moves cash as two linked operations; the chain total and P&L do not change', () => {
    const r = applyCommand(
      funded(),
      { type: 'transfer', fromStoreId: 1, toStoreId: 2, items: [], cash: 40_000 },
      { day: 1, source: 'player' },
    );
    expect(r.state.stores[1]!.cash).toBe(60_000);
    expect(r.state.stores[2]!.cash).toBe(40_000);
    expect(r.operations.map((o) => [o.storeId, o.cashDelta, o.linkedStoreId])).toEqual([
      [1, -40_000, 2],
      [2, 40_000, 1],
    ]);
    const report = buildReport(r.operations);
    expect(report.pnl.profit).toBe(0);
    expect(report.cashFlow.transfers).toBe(0);
    expect(buildReport([r.operations[0]!]).cashFlow).toMatchObject({
      transfers: -40_000,
      net: -40_000,
    });
  });

  it('refuses to move more money than the store has, or nothing at all', () => {
    const ctx = { day: 1, source: 'player' as const };
    expect(() =>
      applyCommand(
        funded(),
        { type: 'transfer', fromStoreId: 1, toStoreId: 2, items: [], cash: 200_000 },
        ctx,
      ),
    ).toThrow(DomainError);
    expect(() =>
      applyCommand(funded(), { type: 'transfer', fromStoreId: 1, toStoreId: 2, items: [] }, ctx),
    ).toThrow(/Выберите товар или сумму/);
  });

  it('moves goods and money together', () => {
    const state = run(funded(), [
      { type: 'purchase', storeId: 1, items: [{ productId: WATER, qty: 10 }], deliveryFee: 0 },
    ]).state;
    const r = applyCommand(
      state,
      {
        type: 'transfer',
        fromStoreId: 1,
        toStoreId: 2,
        items: [{ productId: WATER, qty: 4 }],
        cash: 10_000,
      },
      { day: 2, source: 'player' },
    );
    expect(r.state.stores[2]!.stock[WATER]!.qty).toBe(4);
    expect(r.state.stores[2]!.cash).toBe(10_000);
    expect(r.operations[1]!.note).toContain('4 шт. и 100 ₽');
  });
});
