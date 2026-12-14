import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.ts';
import { reconcile, replay } from './ledger.ts';
import { applyCommand, unitsOnHand } from './operations.ts';
import { buildReport } from './reports.ts';
import { BREAD, COFFEE, WATER, emptyGame } from './test-fixtures.ts';
import type { Command, GameState, OperationDraft } from './types.ts';

const storeId = fc.constantFrom(1, 2);
const productId = fc.constantFrom(WATER, BREAD, COFFEE);
const qty = fc.integer({ min: 1, max: 12 });
const money = fc.integer({ min: 1, max: 60_000 });
const items = fc.array(fc.record({ productId, qty }), { minLength: 1, maxLength: 3 });
const saleItems = fc.array(fc.record({ productId, qty: fc.integer({ min: 1, max: 4 }) }), {
  minLength: 1,
  maxLength: 2,
});

/** Any command a player, automation or simulation could send, valid or not. */
const command: fc.Arbitrary<Command> = fc.oneof(
  fc.record({ type: fc.constant('capital' as const), storeId, amount: money }),
  {
    arbitrary: fc.record({
      type: fc.constant('purchase' as const),
      storeId,
      items,
      deliveryFee: fc.constantFrom(0, 1500),
    }),
    weight: 3,
  },
  {
    arbitrary: fc.record({ type: fc.constant('sale' as const), storeId, items: saleItems }),
    weight: 4,
  },
  fc.record({ type: fc.constant('sale_missed' as const), storeId, productId, qty }),
  fc.record({
    type: fc.constant('expense' as const),
    storeId,
    kind: fc.constantFrom('rent' as const, 'salary' as const, 'delivery' as const),
    amount: money,
  }),
  fc.record({ type: fc.constant('withdrawal' as const), storeId, amount: money }),
  fc.record({ type: fc.constant('deposit' as const), storeId, amount: money }),
  fc.record({
    type: fc.constant('transfer' as const),
    fromStoreId: storeId,
    toStoreId: storeId,
    items,
  }),
  fc.record({
    type: fc.constant('upgrade' as const),
    storeId,
    cost: money,
    note: fc.constant('x'),
  }),
  fc.record({
    type: fc.constant('price_change' as const),
    storeId,
    productId,
    price: fc.integer({ min: 1, max: 20_000 }),
  }),
);

const sequence = fc.array(command, { minLength: 10, maxLength: 80 });

/** Applies commands like the game would: rejected ones leave no trace. */
function play(commands: Command[]) {
  // Both stores start funded, as in the real game; otherwise almost every purchase is rejected
  // and the properties would hold trivially.
  let state: GameState = emptyGame();
  const journal: OperationDraft[] = [];
  for (const storeId of [1, 2]) {
    const opening = applyCommand(
      state,
      { type: 'capital', storeId, amount: 300_000 },
      { day: 0, source: 'system' },
    );
    state = opening.state;
    journal.push(...opening.operations);
  }
  let rejected = 0;
  for (const [i, cmd] of commands.entries()) {
    const before = state;
    try {
      const result = applyCommand(state, cmd, { day: 1 + Math.floor(i / 5), source: 'simulation' });
      state = result.state;
      journal.push(...result.operations);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      rejected += 1;
      expect(state).toBe(before);
    }
  }
  return { state, journal, rejected };
}

const runs = { numRuns: 300 };

it('the generator is not vacuous: most kinds of operations actually succeed', () => {
  const journal = fc
    .sample(sequence, { numRuns: 200, seed: 42 })
    .flatMap((commands) => play(commands).journal);
  const byType = new Map<string, number>();
  for (const op of journal) byType.set(op.type, (byType.get(op.type) ?? 0) + 1);
  for (const type of [
    'purchase',
    'sale',
    'expense',
    'withdrawal',
    'deposit',
    'transfer',
    'upgrade',
  ]) {
    expect(byType.get(type) ?? 0, type).toBeGreaterThan(20);
  }
});

describe('invariants after any sequence of operations', () => {
  it('no negative cash, stock, inventory value or owner wallet; storage never overflows', () => {
    fc.assert(
      fc.property(sequence, (commands) => {
        const { state } = play(commands);
        expect(state.ownerWallet).toBeGreaterThanOrEqual(0);
        for (const store of Object.values(state.stores)) {
          expect(store.cash).toBeGreaterThanOrEqual(0);
          expect(unitsOnHand(store)).toBeLessThanOrEqual(store.capacity);
          for (const item of Object.values(store.stock)) {
            expect(item.qty).toBeGreaterThanOrEqual(0);
            expect(item.value).toBeGreaterThanOrEqual(0);
            if (item.qty === 0) expect(item.value).toBe(0);
            expect(Number.isSafeInteger(item.value)).toBe(true);
          }
        }
      }),
      runs,
    );
  });

  it('cash, stock and owner wallet always equal the sums of the journal', () => {
    fc.assert(
      fc.property(sequence, (commands) => {
        const { state, journal } = play(commands);
        const result = reconcile(state, replay(journal));
        expect(result.rows.filter((r) => !r.ok)).toEqual([]);
      }),
      runs,
    );
  });

  it('money is conserved: store cash + owner wallet = capital + revenue − purchases − expenses − upgrades', () => {
    fc.assert(
      fc.property(sequence, (commands) => {
        const { state, journal } = play(commands);
        const { cashFlow, pnl } = buildReport(journal);
        const totalCash = Object.values(state.stores).reduce((s, st) => s + st.cash, 0);
        expect(cashFlow.net).toBe(totalCash);
        expect(totalCash + state.ownerWallet).toBe(
          cashFlow.capital +
            pnl.revenue +
            cashFlow.purchases -
            pnl.expensesTotal +
            cashFlow.upgrades,
        );
      }),
      runs,
    );
  });

  it('every line is internally consistent: amount = qty × unit price', () => {
    fc.assert(
      fc.property(sequence, (commands) => {
        const { journal } = play(commands);
        for (const op of journal) {
          for (const l of op.lines) {
            if (op.type !== 'transfer') expect(l.amount).toBe(l.qty * l.unitPrice);
          }
          if (op.type === 'sale')
            expect(op.cashDelta).toBe(op.lines.reduce((s, l) => s + l.amount, 0));
          if (op.type === 'purchase')
            expect(op.cashDelta).toBe(-op.lines.reduce((s, l) => s + l.amount, 0));
        }
      }),
      runs,
    );
  });
});
