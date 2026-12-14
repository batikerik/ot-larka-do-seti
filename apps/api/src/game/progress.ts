import {
  evaluateProgress,
  NEW_STORE,
  type NetworkStoreRow,
  type ProgressMetrics,
  type ProgressResponse,
  type Stage,
  type StoreView,
} from '@game/domain';
import type { Db } from '../db/database.ts';
import { buildPeriodReport } from './queries.ts';

export interface DayProfit {
  day: number;
  profit: number;
}

/** Profit per day (revenue − COGS − expenses), from the journal; optionally for one store. */
export function dailyProfit(db: Db, storeId?: number): DayProfit[] {
  const where = storeId === undefined ? '' : 'AND o.store_id = @storeId';
  const cash = db
    .prepare(
      `SELECT o.day, SUM(o.cash_delta) AS amount FROM operations o
       WHERE o.type IN ('sale', 'expense') ${where} GROUP BY o.day`,
    )
    .all({ storeId }) as { day: number; amount: number }[];
  const cogs = new Map(
    (
      db
        .prepare(
          `SELECT o.day, SUM(l.cost_delta) AS amount FROM operation_lines l
           JOIN operations o ON o.id = l.operation_id
           WHERE o.type = 'sale' ${where} GROUP BY o.day`,
        )
        .all({ storeId }) as { day: number; amount: number }[]
    ).map((r) => [r.day, r.amount]),
  );
  // cost_delta of a sale line is negative: the goods leave at their purchase cost.
  return cash.map((r) => ({ day: r.day, profit: r.amount + (cogs.get(r.day) ?? 0) }));
}

export function progressMetrics(db: Db, currentDay: number): ProgressMetrics {
  const capital = db
    .prepare(
      `SELECT (SELECT COALESCE(SUM(cash), 0) FROM stores) +
              (SELECT COALESCE(SUM(value), 0) FROM store_products)`,
    )
    .pluck()
    .get() as number;
  const unitsSold = db
    .prepare(
      `SELECT COALESCE(SUM(l.qty), 0) FROM operation_lines l
       JOIN operations o ON o.id = l.operation_id WHERE o.type = 'sale'`,
    )
    .pluck()
    .get() as number;
  const closed = new Set(db.prepare('SELECT day FROM day_log').pluck().all() as number[]);
  const profits = dailyProfit(db).filter((d) => closed.has(d.day));
  return {
    capital,
    unitsSold,
    daysWithoutLoss: profits.filter((d) => d.profit >= 0).length,
    profitLast7: profits
      .filter((d) => d.day >= currentDay - 7 && d.day < currentDay)
      .reduce((s, d) => s + d.profit, 0),
  };
}

/** Per-store summary over the last `days` closed days: the chain dashboard. */
export function networkSummary(
  db: Db,
  stores: StoreView[],
  currentDay: number,
  days: number,
): NetworkStoreRow[] {
  const dayFrom = Math.max(1, currentDay - days);
  const dayTo = Math.max(1, currentDay - 1);
  return stores.map((s) => {
    const r = buildPeriodReport(db, { storeId: s.id, dayFrom, dayTo });
    const stockValue = db
      .prepare('SELECT COALESCE(SUM(value), 0) FROM store_products WHERE store_id = ?')
      .pluck()
      .get(s.id) as number;
    return {
      storeId: s.id,
      name: s.name,
      levelLabel: s.levelLabel,
      hasCashier: s.hasCashier,
      cash: s.cash,
      stockValue,
      unitsOnHand: s.unitsOnHand,
      capacity: s.capacity,
      revenue: r.pnl.revenue,
      profit: r.pnl.profit,
      unitsSold: r.counts.unitsSold,
      missedUnits: r.counts.missedUnits,
    };
  });
}

export function buildProgress(
  db: Db,
  stage: Stage,
  day: number,
  stores: StoreView[],
): ProgressResponse {
  const metrics = progressMetrics(db, day);
  const canOpen =
    stage !== 'chain'
      ? 'Новые точки открываются на этапе «Торговая сеть».'
      : stores.length >= NEW_STORE.maxStores
        ? `В сети уже ${NEW_STORE.maxStores} точки — это максимум.`
        : null;
  return {
    metrics,
    progress: evaluateProgress(stage, metrics),
    network: networkSummary(db, stores, day, 7),
    newStore: { ...NEW_STORE, blockedBy: canOpen },
  };
}
