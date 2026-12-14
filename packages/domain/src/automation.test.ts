import { describe, expect, it } from 'vitest';
import { runAutomation } from './automation.ts';
import { BREAD, WATER, emptyGame, run } from './test-fixtures.ts';
import type { AutomationRule } from './types.ts';

const rule = (over: Partial<AutomationRule> = {}): AutomationRule => ({
  id: 1,
  storeId: 1,
  productId: WATER,
  threshold: 10,
  orderQty: 30,
  maxCashPct: null,
  enabled: true,
  adaptive: false,
  ...over,
});

const withCash = (cash: number, waterQty = 0) =>
  run(emptyGame(), [
    { type: 'capital', storeId: 1, amount: cash + waterQty * 3000 },
    ...(waterQty
      ? [
          {
            type: 'purchase' as const,
            storeId: 1,
            items: [{ productId: WATER, qty: waterQty }],
            deliveryFee: 0,
          },
        ]
      : []),
  ]).state;

describe('runAutomation', () => {
  it('orders when stock is below the threshold and tags operations with the rule', () => {
    const r = runAutomation(withCash(200_000, 4), [rule()], 3, 300);
    expect(r.outcomes).toEqual([
      expect.objectContaining({ status: 'ordered', stockBefore: 4, requested: 30, ordered: 30 }),
    ]);
    expect(r.state.stores[1]!.stock[WATER]!.qty).toBe(34);
    expect(r.operations.map((o) => [o.type, o.source, o.ruleId, o.day])).toEqual([
      ['purchase', 'automation', 1, 3],
      ['expense', 'automation', 1, 3],
    ]);
    expect(r.operations[0]!.note).toBe('Автозаказ «Вода»: остаток 4 < порога 10, заказано 30 шт.');
  });

  it('does nothing when stock is at or above the threshold, or the rule is off', () => {
    expect(runAutomation(withCash(200_000, 10), [rule()], 1, 300).outcomes).toEqual([]);
    expect(
      runAutomation(withCash(200_000, 0), [rule({ enabled: false })], 1, 300).outcomes,
    ).toEqual([]);
  });

  it('orders only what the cash allows and says so', () => {
    // 10 000 kop: (10 000 − 300) / 3 000 = 3 units of 10 (a quarter is 3 — still worth it)
    const r = runAutomation(withCash(10_000), [rule({ orderQty: 10 })], 1, 300);
    expect(r.outcomes[0]).toMatchObject({ status: 'partial', ordered: 3 });
    expect(r.outcomes[0]!.note).toContain('заказано 3 из 10 шт. — в кассе 100 ₽');
    expect(r.state.stores[1]!.cash).toBe(10_000 - 9000 - 300);
  });

  it('waits instead of ordering less than a quarter: the delivery fee would eat the margin', () => {
    const r = runAutomation(withCash(10_000), [rule({ orderQty: 30 })], 1, 300);
    expect(r.outcomes[0]).toMatchObject({ status: 'rejected', ordered: 0 });
    expect(r.operations[0]!.note).toContain('хватает только на 3 шт. — меньше четверти заказа');
  });

  it('respects the rule cash limit', () => {
    // 50% of 100 000 = 50 000 → (50 000 − 300) / 3000 = 16
    const r = runAutomation(withCash(100_000), [rule({ maxCashPct: 50 })], 1, 300);
    expect(r.outcomes[0]).toMatchObject({ status: 'partial', ordered: 16 });
    expect(r.outcomes[0]!.note).toContain('лимит правила 50% кассы = 500 ₽');
  });

  it('records order_rejected with the reason when not even one unit is affordable; nothing changes', () => {
    const start = withCash(2000);
    const r = runAutomation(start, [rule()], 1, 300);
    expect(r.outcomes[0]).toMatchObject({ status: 'rejected', ordered: 0 });
    expect(r.operations).toEqual([
      expect.objectContaining({
        type: 'order_rejected',
        cashDelta: 0,
        ruleId: 1,
        source: 'automation',
      }),
    ]);
    expect(r.operations[0]!.note).toContain('не хватает денег: 1 шт. с доставкой стоит 33 ₽');
    expect(r.state.stores[1]).toEqual(start.stores[1]);
  });

  it('limits the order by free storage and rejects when the storage is full', () => {
    const almostFull = run(emptyGame(), [
      { type: 'capital', storeId: 2, amount: 1_000_000 },
      { type: 'purchase', storeId: 2, items: [{ productId: BREAD, qty: 45 }], deliveryFee: 0 },
    ]).state;
    const r = runAutomation(almostFull, [rule({ storeId: 2, orderQty: 20 })], 1, 300);
    expect(r.outcomes[0]).toMatchObject({ status: 'partial', ordered: 5 });
    expect(r.outcomes[0]!.note).toContain('на складе свободно 5 шт.');
    const full = runAutomation(
      r.state,
      [rule({ storeId: 2, productId: WATER, threshold: 100 })],
      2,
      300,
    );
    expect(full.outcomes[0]).toMatchObject({ status: 'rejected' });
    expect(full.outcomes[0]!.note).toContain('склад заполнен');
  });

  it('runs rules in id order so earlier rules get the cash first', () => {
    const r = runAutomation(
      withCash(40_000),
      [rule({ id: 2, productId: BREAD }), rule({ id: 1 })],
      1,
      300,
    );
    expect(r.outcomes.map((o) => [o.ruleId, o.status])).toEqual([
      [1, 'partial'],
      [2, 'rejected'],
    ]);
  });
});

describe('rent reserve', () => {
  it('never spends money kept for tomorrow morning and says so', () => {
    // 10 000 kop in cash, 6 000 reserved: (4 000 − 300) / 3 000 = 1 unit.
    const r = runAutomation(withCash(10_000), [rule({ orderQty: 4 })], 1, 300, { 1: 6_000 });
    expect(r.outcomes[0]).toMatchObject({ status: 'partial', ordered: 1 });
    expect(r.outcomes[0]!.note).toContain(
      'в кассе 100 ₽, из них 60 ₽ отложено на завтрашние аренду и зарплату',
    );
    expect(r.state.stores[1]!.cash).toBeGreaterThanOrEqual(6_000);
  });

  it('rejects when everything is reserved', () => {
    const r = runAutomation(withCash(5_000), [rule()], 1, 300, { 1: 5_000 });
    expect(r.outcomes[0]).toMatchObject({ status: 'rejected' });
    expect(r.operations[0]!.note).toContain(
      'в кассе 50 ₽, а на завтрашние аренду и зарплату нужно 50 ₽ — автозаказ их не тратит',
    );
  });
});
