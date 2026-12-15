import {
  adaptiveOrder,
  DomainError,
  stageAtLeast,
  type Stage,
  type RuleCreate,
  type RuleUpdate,
  type RuleView,
} from '@game/domain';
import type { Db } from '../db/database.ts';
import { nextDayForecasts } from './adaptation.ts';
import { getOperationsByIds } from './queries.ts';

const RECENT = 5;

/** Automation rules: plain CRUD plus statistics computed from the journal. */
export function listRules(db: Db): RuleView[] {
  const rows = db
    .prepare(
      `SELECT r.id, r.store_id AS storeId, s.name AS storeName, r.product_id AS productId,
              p.name AS productName, p.icon AS productIcon, r.threshold, r.order_qty AS orderQty,
              r.max_cash_pct AS maxCashPct, r.enabled, r.adaptive, r.created_day AS createdDay,
              COALESCE(sp.qty, 0) AS currentQty
       FROM automation_rules r
       JOIN stores s ON s.id = r.store_id
       JOIN products p ON p.id = r.product_id
       LEFT JOIN store_products sp ON sp.store_id = r.store_id AND sp.product_id = r.product_id
       ORDER BY r.id`,
    )
    .all() as (Omit<RuleView, 'enabled' | 'adaptive' | 'effective' | 'stats' | 'recent'> & {
    enabled: number;
    adaptive: number;
  })[];
  const { sellable } = nextDayForecasts(db);

  const stats = db.prepare(
    `SELECT COUNT(DISTINCT o.day) AS triggers,
            COALESCE(SUM(CASE WHEN o.type = 'purchase' THEN l.qty END), 0) AS unitsOrdered,
            COUNT(DISTINCT CASE WHEN o.type = 'order_rejected' THEN o.id END) AS rejected,
            MAX(o.day) AS lastDay
     FROM operations o LEFT JOIN operation_lines l ON l.operation_id = o.id
     WHERE o.rule_id = ? AND o.type IN ('purchase', 'order_rejected')`,
  );
  const recentIds = db.prepare(
    `SELECT id FROM operations WHERE rule_id = ? AND type IN ('purchase', 'order_rejected')
     ORDER BY id DESC LIMIT ${RECENT}`,
  );
  return rows.map((r) => {
    const f = sellable[r.storeId]?.[r.productId];
    return {
      ...r,
      enabled: r.enabled === 1,
      adaptive: r.adaptive === 1,
      effective: r.adaptive === 1 && f !== undefined ? { ...adaptiveOrder(f), forecast: f } : null,
      stats: stats.get(r.id) as RuleView['stats'],
      recent: getOperationsByIds(db, recentIds.pluck().all(r.id) as number[]).reverse(),
    };
  });
}

export function createRule(db: Db, input: RuleCreate, day: number): number {
  const stage = db.prepare('SELECT stage FROM game WHERE id = 1').pluck().get() as Stage;
  if (!stageAtLeast(stage, 'shop')) {
    throw new DomainError(
      'stage_locked',
      'Правила автозаказа откроются, когда ларёк станет магазином. Условия — на экране «Развитие».',
    );
  }
  const known = db
    .prepare(
      'SELECT s.name FROM store_products sp JOIN stores s ON s.id = sp.store_id WHERE sp.store_id = ? AND sp.product_id = ?',
    )
    .get(input.storeId, input.productId);
  if (!known) {
    throw new DomainError('unknown_product', 'Этот товар не продаётся в выбранной точке.', {
      storeId: input.storeId,
      productId: input.productId,
    });
  }
  return Number(
    db
      .prepare(
        `INSERT INTO automation_rules (store_id, product_id, threshold, order_qty, max_cash_pct, enabled, adaptive, created_day, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .run(
        input.storeId,
        input.productId,
        input.threshold,
        input.orderQty,
        input.maxCashPct,
        input.adaptive ? 1 : 0,
        day,
        new Date().toISOString(),
      ).lastInsertRowid,
  );
}

export function updateRule(db: Db, id: number, patch: RuleUpdate): boolean {
  const columns: Record<keyof RuleUpdate, string> = {
    threshold: 'threshold',
    orderQty: 'order_qty',
    maxCashPct: 'max_cash_pct',
    enabled: 'enabled',
    adaptive: 'adaptive',
  };
  const sets: string[] = ['updated_at = @updatedAt'];
  const params: Record<string, unknown> = { id, updatedAt: new Date().toISOString() };
  for (const [key, column] of Object.entries(columns) as [keyof RuleUpdate, string][]) {
    if (patch[key] === undefined) continue;
    sets.push(`${column} = @${key}`);
    params[key] = typeof patch[key] === 'boolean' ? Number(patch[key]) : patch[key];
  }
  return (
    db.prepare(`UPDATE automation_rules SET ${sets.join(', ')} WHERE id = @id`).run(params)
      .changes > 0
  );
}

/** Deleting a rule keeps its past operations: rule_id stays in the journal as history. */
export function deleteRule(db: Db, id: number): boolean {
  return db.prepare('DELETE FROM automation_rules WHERE id = ?').run(id).changes > 0;
}
