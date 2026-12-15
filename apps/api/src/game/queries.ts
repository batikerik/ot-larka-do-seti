import {
  buildReport,
  csvHeaderRow,
  operationCsvRows,
  reconcile,
  type Balances,
  type OperationLine,
  type OperationsPage,
  type OperationsQuery,
  type OperationView,
  type ReconciliationResponse,
  type ReportEntry,
  type ReportQuery,
  type ReportResponse,
} from '@game/domain';
import type { Db } from '../db/database.ts';
import { loadState } from './state.ts';

/** Read side: tables, reports and reconciliation, all computed from the journal. */

const OP_COLUMNS = `
  o.id, o.day, o.store_id AS storeId, s.name AS storeName, o.type, o.source, o.rule_id AS ruleId,
  o.cash_delta AS cashDelta, o.cash_after AS cashAfter, o.owner_delta AS ownerDelta,
  o.owner_after AS ownerAfter, o.expense_kind AS expenseKind, o.linked_store_id AS linkedStoreId,
  o.note, o.created_at AS createdAt`;

type OpRow = Omit<OperationView, 'cashBefore' | 'lines'>;

interface LineRow {
  operationId: number;
  productId: number;
  productName: string;
  qty: number;
  qtyDelta: number;
  qtyAfter: number;
  unitPrice: number;
  amount: number;
  costDelta: number;
}

function hydrate(db: Db, rows: OpRow[]): OperationView[] {
  if (rows.length === 0) return [];
  const lines = db
    .prepare(
      `SELECT l.operation_id AS operationId, l.product_id AS productId, p.name AS productName,
              l.qty, l.qty_delta AS qtyDelta, l.qty_after AS qtyAfter, l.unit_price AS unitPrice,
              l.amount, l.cost_delta AS costDelta
       FROM operation_lines l JOIN products p ON p.id = l.product_id
       WHERE l.operation_id IN (SELECT value FROM json_each(?))
       ORDER BY l.id`,
    )
    .all(JSON.stringify(rows.map((r) => r.id))) as LineRow[];
  const byOp = new Map<number, OperationView['lines']>();
  for (const { operationId, ...l } of lines) {
    const list = byOp.get(operationId) ?? [];
    list.push({ ...l, qtyBefore: l.qtyAfter - l.qtyDelta });
    byOp.set(operationId, list);
  }
  return rows.map((r) => ({
    ...r,
    cashBefore: r.cashAfter - r.cashDelta,
    lines: byOp.get(r.id) ?? [],
  }));
}

export function getOperationsByIds(db: Db, ids: number[]): OperationView[] {
  const rows = db
    .prepare(
      `SELECT ${OP_COLUMNS} FROM operations o JOIN stores s ON s.id = o.store_id
       WHERE o.id IN (SELECT value FROM json_each(?)) ORDER BY o.id`,
    )
    .all(JSON.stringify(ids)) as OpRow[];
  return hydrate(db, rows);
}

/** Builds a WHERE clause shared by the list and its totals, so totals always match the filter. */
function operationsFilter(q: Partial<OperationsQuery>) {
  const where: string[] = [];
  const params: Record<string, unknown> = {};
  if (q.storeId !== undefined) {
    where.push('o.store_id = @storeId');
    params.storeId = q.storeId;
  }
  if (q.types?.length) {
    where.push('o.type IN (SELECT value FROM json_each(@types))');
    params.types = JSON.stringify(q.types);
  }
  if (q.sources?.length) {
    where.push('o.source IN (SELECT value FROM json_each(@sources))');
    params.sources = JSON.stringify(q.sources);
  }
  if (q.ruleId !== undefined) {
    where.push('o.rule_id = @ruleId');
    params.ruleId = q.ruleId;
  }
  if (q.dayFrom !== undefined) {
    where.push('o.day >= @dayFrom');
    params.dayFrom = q.dayFrom;
  }
  if (q.dayTo !== undefined) {
    where.push('o.day <= @dayTo');
    params.dayTo = q.dayTo;
  }
  if (q.productId !== undefined) {
    where.push(
      'EXISTS (SELECT 1 FROM operation_lines l WHERE l.operation_id = o.id AND l.product_id = @productId)',
    );
    params.productId = q.productId;
  }
  if (q.search) {
    // lower_u is a Unicode-aware lower(): SQLite's own LIKE/lower() only fold ASCII, not Cyrillic.
    where.push(`(
      instr(lower_u(o.note), @search) > 0
      OR instr(lower_u(s.name), @search) > 0
      OR CAST(o.id AS TEXT) = @search
      OR EXISTS (SELECT 1 FROM operation_lines l JOIN products p ON p.id = l.product_id
                 WHERE l.operation_id = o.id AND instr(lower_u(p.name), @search) > 0))`);
    params.search = q.search.toLowerCase();
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

const SORT_COLUMNS = { id: 'o.id', day: 'o.day', cashDelta: 'o.cash_delta' } as const;

export function listOperations(db: Db, q: OperationsQuery): OperationsPage {
  const filter = operationsFilter(q);
  const from = 'FROM operations o JOIN stores s ON s.id = o.store_id';
  const dir = q.order === 'asc' ? 'ASC' : 'DESC';
  const rows = db
    .prepare(
      `SELECT ${OP_COLUMNS} ${from} ${filter.sql}
       ORDER BY ${SORT_COLUMNS[q.sort]} ${dir}, o.id ${dir}
       LIMIT @limit OFFSET @offset`,
    )
    .all({ ...filter.params, limit: q.limit, offset: q.offset }) as OpRow[];
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS count, COALESCE(SUM(o.cash_delta), 0) AS cashDelta,
              COALESCE(SUM(o.owner_delta), 0) AS ownerDelta ${from} ${filter.sql}`,
    )
    .get(filter.params) as { count: number; cashDelta: number; ownerDelta: number };
  let qtyDelta: number | null = null;
  if (q.productId !== undefined) {
    qtyDelta = db
      .prepare(
        `SELECT COALESCE(SUM(l.qty_delta), 0) FROM operation_lines l
         JOIN operations o ON o.id = l.operation_id JOIN stores s ON s.id = o.store_id
         ${filter.sql} AND l.product_id = @productId`,
      )
      .pluck()
      .get(filter.params) as number;
  }
  return { rows: hydrate(db, rows), totals: { ...totals, qtyDelta } };
}

/**
 * The whole filtered journal as CSV (oldest first), with the same filter as the table and its
 * totals, so the file's sums match the totals bar. Prefixed with a BOM so Excel reads UTF-8.
 */
export function exportOperationsCsv(db: Db, q: Partial<OperationsQuery>): string {
  const filter = operationsFilter(q);
  const rows = db
    .prepare(
      `SELECT ${OP_COLUMNS} FROM operations o JOIN stores s ON s.id = o.store_id ${filter.sql}
       ORDER BY o.id`,
    )
    .all(filter.params) as OpRow[];
  const out = ['\uFEFF' + csvHeaderRow()];
  const CHUNK = 1000;
  for (let i = 0; i < rows.length; i += CHUNK) {
    for (const op of hydrate(db, rows.slice(i, i + CHUNK))) out.push(...operationCsvRows(op));
  }
  return out.join('\r\n') + '\r\n';
}

export function buildPeriodReport(db: Db, q: ReportQuery): ReportResponse {
  const filter = operationsFilter(q);
  const ops = db
    .prepare(
      `SELECT o.id, o.type, o.cash_delta AS cashDelta, o.owner_delta AS ownerDelta,
              o.expense_kind AS expenseKind
       FROM operations o JOIN stores s ON s.id = o.store_id ${filter.sql}`,
    )
    .all(filter.params) as (Omit<ReportEntry, 'lines'> & { id: number })[];
  const lines = db
    .prepare(
      `SELECT l.operation_id AS operationId, l.product_id AS productId, l.qty, l.qty_delta AS qtyDelta,
              l.unit_price AS unitPrice, l.amount, l.cost_delta AS costDelta
       FROM operation_lines l JOIN operations o ON o.id = l.operation_id
       JOIN stores s ON s.id = o.store_id ${filter.sql}`,
    )
    .all(filter.params) as (OperationLine & { operationId: number })[];
  const byOp = new Map<number, OperationLine[]>();
  for (const { operationId, ...l } of lines) {
    const list = byOp.get(operationId) ?? [];
    list.push(l);
    byOp.set(operationId, list);
  }
  const report = buildReport(ops.map((o) => ({ ...o, lines: byOp.get(o.id) ?? [] })));
  return {
    ...report,
    filter: { storeId: q.storeId ?? null, dayFrom: q.dayFrom ?? null, dayTo: q.dayTo ?? null },
  };
}

/**
 * Recomputes every balance with SQL aggregates over the journal (independently of the cache)
 * and compares it with the cached balances the game uses.
 */
export function buildReconciliation(db: Db): ReconciliationResponse {
  const journal: Balances = { ownerWallet: 0, stores: {} };
  journal.ownerWallet = db
    .prepare('SELECT COALESCE(SUM(owner_delta), 0) FROM operations')
    .pluck()
    .get() as number;
  const cash = db
    .prepare(
      'SELECT store_id AS storeId, SUM(cash_delta) AS cash FROM operations GROUP BY store_id',
    )
    .all() as { storeId: number; cash: number }[];
  for (const r of cash) journal.stores[r.storeId] = { cash: r.cash, stock: {} };
  const stock = db
    .prepare(
      `SELECT o.store_id AS storeId, l.product_id AS productId,
              SUM(l.qty_delta) AS qty, SUM(l.cost_delta) AS value
       FROM operation_lines l JOIN operations o ON o.id = l.operation_id
       GROUP BY o.store_id, l.product_id`,
    )
    .all() as { storeId: number; productId: number; qty: number; value: number }[];
  for (const r of stock) {
    const store = (journal.stores[r.storeId] ??= { cash: 0, stock: {} });
    store.stock[r.productId] = { qty: r.qty, value: r.value };
  }

  const result = reconcile(loadState(db), journal);
  const storeNames = new Map(
    (db.prepare('SELECT id, name FROM stores').all() as { id: number; name: string }[]).map((s) => [
      s.id,
      s.name,
    ]),
  );
  const productNames = new Map(
    (db.prepare('SELECT id, name FROM products').all() as { id: number; name: string }[]).map(
      (p) => [p.id, p.name],
    ),
  );
  return {
    ok: result.ok,
    mismatches: result.mismatches,
    operationsChecked: db.prepare('SELECT COUNT(*) FROM operations').pluck().get() as number,
    rows: result.rows.map((r) => ({
      ...r,
      storeName: r.storeId === null ? null : (storeNames.get(r.storeId) ?? null),
      productName: r.productId === null ? null : (productNames.get(r.productId) ?? null),
    })),
  };
}
