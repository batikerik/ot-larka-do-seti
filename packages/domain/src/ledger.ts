import type { Kopecks } from './money.ts';
import type { GameState, OperationDraft, ProductId, StoreId } from './types.ts';

export type LedgerEntry = Pick<OperationDraft, 'storeId' | 'cashDelta' | 'ownerDelta' | 'lines'>;

export interface Balances {
  ownerWallet: Kopecks;
  stores: Record<
    StoreId,
    { cash: Kopecks; stock: Record<ProductId, { qty: number; value: Kopecks }> }
  >;
}

/** Rebuilds every balance from scratch by summing the journal. The journal starts from zero. */
export function replay(ops: Iterable<LedgerEntry>): Balances {
  const balances: Balances = { ownerWallet: 0, stores: {} };
  for (const op of ops) {
    const store = (balances.stores[op.storeId] ??= { cash: 0, stock: {} });
    store.cash += op.cashDelta;
    balances.ownerWallet += op.ownerDelta;
    for (const l of op.lines) {
      const item = (store.stock[l.productId] ??= { qty: 0, value: 0 });
      item.qty += l.qtyDelta;
      item.value += l.costDelta;
    }
  }
  return balances;
}

export type ReconciliationScope = 'owner' | 'cash' | 'qty' | 'value';

export interface ReconciliationRow {
  scope: ReconciliationScope;
  storeId: StoreId | null;
  productId: ProductId | null;
  /** Value recomputed from the journal. */
  journal: number;
  /** Value currently stored (the cache the game reads). */
  current: number;
  ok: boolean;
}

export interface Reconciliation {
  ok: boolean;
  rows: ReconciliationRow[];
  mismatches: number;
}

/**
 * Compares the cached state against balances recomputed from the journal, row by row:
 * owner wallet, each store's cash, and quantity and inventory value of every product.
 * Also flags any negative balance, which the rules must never allow.
 */
export function reconcile(current: GameState, journal: Balances): Reconciliation {
  const rows: ReconciliationRow[] = [];
  const push = (
    scope: ReconciliationScope,
    storeId: StoreId | null,
    productId: ProductId | null,
    journalValue: number,
    currentValue: number,
  ) => {
    rows.push({
      scope,
      storeId,
      productId,
      journal: journalValue,
      current: currentValue,
      ok: journalValue === currentValue && currentValue >= 0,
    });
  };

  push('owner', null, null, journal.ownerWallet, current.ownerWallet);

  const storeIds = new Set([...keys(current.stores), ...keys(journal.stores)]);
  for (const storeId of [...storeIds].sort((a, b) => a - b)) {
    const cur = current.stores[storeId];
    const jr = journal.stores[storeId];
    push('cash', storeId, null, jr?.cash ?? 0, cur?.cash ?? 0);
    const productIds = new Set([...keys(cur?.stock ?? {}), ...keys(jr?.stock ?? {})]);
    for (const productId of [...productIds].sort((a, b) => a - b)) {
      const c = cur?.stock[productId];
      const j = jr?.stock[productId];
      push('qty', storeId, productId, j?.qty ?? 0, c?.qty ?? 0);
      push('value', storeId, productId, j?.value ?? 0, c?.value ?? 0);
    }
  }

  const mismatches = rows.filter((r) => !r.ok).length;
  return { ok: mismatches === 0, rows, mismatches };
}

function keys(record: Record<number, unknown>): number[] {
  return Object.keys(record).map(Number);
}
