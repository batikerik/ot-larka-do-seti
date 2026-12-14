import type { CommandResult, GameState, StockItem, StoreState } from '@game/domain';
import type { Db } from '../db/database.ts';

interface StoreRow {
  id: number;
  name: string;
  cash: number;
  capacity: number;
}
interface StockRowDb {
  store_id: number;
  product_id: number;
  qty: number;
  value: number;
  price: number;
}
interface ProductRow {
  id: number;
  name: string;
  unit_cost: number;
}

/** Reads the cached balances into the domain's GameState. */
export function loadState(db: Db): GameState {
  const products: GameState['products'] = {};
  for (const p of db.prepare('SELECT id, name, unit_cost FROM products').all() as ProductRow[]) {
    products[p.id] = { id: p.id, name: p.name, unitCost: p.unit_cost };
  }
  const stores: Record<number, StoreState> = {};
  for (const s of db.prepare('SELECT id, name, cash, capacity FROM stores').all() as StoreRow[]) {
    stores[s.id] = { id: s.id, name: s.name, cash: s.cash, capacity: s.capacity, stock: {} };
  }
  const stock = db
    .prepare('SELECT store_id, product_id, qty, value, price FROM store_products')
    .all() as StockRowDb[];
  for (const r of stock) {
    const store = stores[r.store_id];
    if (store) store.stock[r.product_id] = { qty: r.qty, value: r.value, price: r.price };
  }
  const ownerWallet = db.prepare('SELECT owner_wallet FROM game WHERE id = 1').pluck().get() as
    number | undefined;
  return { products, stores, ownerWallet: ownerWallet ?? 0 };
}

/**
 * Writes a domain CommandResult: appends the operations (with balances after each one, so the
 * feed can show before → after) and refreshes the cached balances. Must run inside a transaction.
 * Returns the ids of the inserted operations in order.
 */
export function commitResult(db: Db, before: GameState, result: CommandResult): number[] {
  const now = new Date().toISOString();
  const insertOp = db.prepare(`
    INSERT INTO operations (day, store_id, type, source, rule_id, cash_delta, owner_delta,
      expense_kind, linked_store_id, note, cash_after, owner_after, created_at)
    VALUES (@day, @storeId, @type, @source, @ruleId, @cashDelta, @ownerDelta,
      @expenseKind, @linkedStoreId, @note, @cashAfter, @ownerAfter, @createdAt)`);
  const insertLine = db.prepare(`
    INSERT INTO operation_lines (operation_id, product_id, qty, qty_delta, unit_price, amount,
      cost_delta, qty_after)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);

  // Running balances, starting from the state before the command.
  const cash = new Map<number, number>();
  const qty = new Map<string, number>();
  let owner = before.ownerWallet;
  const ids: number[] = [];

  for (const op of result.operations) {
    const cashAfter = (cash.get(op.storeId) ?? before.stores[op.storeId]?.cash ?? 0) + op.cashDelta;
    cash.set(op.storeId, cashAfter);
    owner += op.ownerDelta;
    const info = insertOp.run({ ...op, cashAfter, ownerAfter: owner, createdAt: now });
    const opId = Number(info.lastInsertRowid);
    ids.push(opId);
    for (const l of op.lines) {
      const key = `${op.storeId}:${l.productId}`;
      const qtyAfter =
        (qty.get(key) ?? before.stores[op.storeId]?.stock[l.productId]?.qty ?? 0) + l.qtyDelta;
      qty.set(key, qtyAfter);
      insertLine.run(
        opId,
        l.productId,
        l.qty,
        l.qtyDelta,
        l.unitPrice,
        l.amount,
        l.costDelta,
        qtyAfter,
      );
    }
  }

  writeBalances(db, before, result.state);
  return ids;
}

/** Updates the cache rows of every store the command touched (copy-on-write: new object = touched). */
function writeBalances(db: Db, before: GameState, after: GameState) {
  const updateCash = db.prepare('UPDATE stores SET cash = ? WHERE id = ?');
  const upsertStock = db.prepare(`
    INSERT INTO store_products (store_id, product_id, qty, value, price) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (store_id, product_id) DO UPDATE SET
      qty = excluded.qty, value = excluded.value, price = excluded.price`);
  for (const store of Object.values(after.stores)) {
    const prev = before.stores[store.id];
    if (prev === store) continue;
    updateCash.run(store.cash, store.id);
    for (const [key, item] of Object.entries(store.stock) as [string, StockItem][]) {
      const productId = Number(key);
      if (prev?.stock[productId] === item) continue;
      upsertStock.run(store.id, productId, item.qty, item.value, item.price);
    }
  }
  if (after.ownerWallet !== before.ownerWallet) {
    db.prepare('UPDATE game SET owner_wallet = ? WHERE id = 1').run(after.ownerWallet);
  }
}
