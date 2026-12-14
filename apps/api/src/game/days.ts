import {
  CATALOG,
  storeEconomics,
  type AutomationRule,
  type DayParams,
  type DayReport,
  type DayResult,
  type Kopecks,
} from '@game/domain';
import type { Db } from '../db/database.ts';
import { loadAdaptation } from './adaptation.ts';

interface StoreRow {
  id: number;
  name: string;
  level: 'stall' | 'shop';
  has_cashier: number;
}
interface ProductRow {
  id: number;
  sku: string;
}
interface RuleRow {
  id: number;
  store_id: number;
  product_id: number;
  threshold: number;
  order_qty: number;
  max_cash_pct: number | null;
  enabled: number;
  adaptive: number;
}

/** Demand is game configuration: looked up by SKU, so it never goes stale in a saved game. */
const CATALOG_BY_SKU = new Map(CATALOG.map((p) => [p.sku, p]));

export function loadRules(db: Db): AutomationRule[] {
  return (db.prepare('SELECT * FROM automation_rules ORDER BY id').all() as RuleRow[]).map((r) => ({
    id: r.id,
    storeId: r.store_id,
    productId: r.product_id,
    threshold: r.threshold,
    orderQty: r.order_qty,
    maxCashPct: r.max_cash_pct,
    enabled: r.enabled === 1,
    adaptive: r.adaptive === 1,
  }));
}

/** Everything the domain needs to simulate a day, read from the database. */
export function buildDayParams(db: Db, day: number, seed: number, deliveryFee: Kopecks): DayParams {
  const stores: DayParams['stores'] = {};
  for (const s of db
    .prepare('SELECT id, name, level, has_cashier FROM stores')
    .all() as StoreRow[]) {
    const e = storeEconomics(s.level, s.has_cashier === 1);
    stores[s.id] = {
      name: s.name,
      rent: e.rent,
      salary: e.salary,
      serviceCapacity: e.serviceCapacity,
      traffic: e.traffic,
    };
  }
  const demand: DayParams['demand'] = {};
  for (const p of db.prepare('SELECT id, sku FROM products').all() as ProductRow[]) {
    const spec = CATALOG_BY_SKU.get(p.sku);
    if (spec)
      demand[p.id] = {
        baseDemand: spec.baseDemand,
        refPrice: spec.price,
        elasticity: spec.elasticity,
      };
  }
  return {
    day,
    seed,
    deliveryFee,
    stores,
    demand,
    rules: loadRules(db),
    adaptation: loadAdaptation(db),
  };
}

export function toDayReport(db: Db, day: number, result: DayResult): DayReport {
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
    day,
    operations: result.operations.length,
    stores: result.stores.map((s) => ({
      ...s,
      storeName: storeNames.get(s.storeId) ?? `#${s.storeId}`,
      automation: s.automation.map((a) => ({
        ...a,
        productName: productNames.get(a.productId) ?? `#${a.productId}`,
      })),
    })),
  };
}

export function listDayReports(db: Db, limit: number): DayReport[] {
  return (
    db
      .prepare('SELECT summary FROM day_log ORDER BY day DESC LIMIT ?')
      .pluck()
      .all(limit) as string[]
  ).map((s) => JSON.parse(s) as DayReport);
}
