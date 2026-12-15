import {
  ADAPTATION,
  adaptiveOrder,
  baselineCustomers,
  estimateOf,
  servable,
  stageAtLeast,
  START,
  UNITS_PER_CUSTOMER,
  type AdaptationPoint,
  type AdaptationResponse,
  type AdaptationState,
  type DayResult,
  type Forecasts,
  type ForecastRow,
  type Stage,
} from '@game/domain';
import type { Db } from '../db/database.ts';
import { buildDayParams } from './days.ts';

interface ParamRow {
  store_id: number;
  product_id: number;
  coef: number;
  days: number;
}

/** Current estimates of the demand model. */
export function loadAdaptation(db: Db): AdaptationState {
  const state: AdaptationState = {};
  for (const r of db
    .prepare('SELECT store_id, product_id, coef, days FROM adaptation_params')
    .all() as ParamRow[]) {
    (state[r.store_id] ??= {})[r.product_id] = { coef: r.coef, days: r.days };
  }
  return state;
}

/** Persists a simulated day's model updates. Must run inside the day's transaction. */
export function saveAdaptation(db: Db, day: number, adaptation: DayResult['adaptation']) {
  const upsert = db.prepare(
    `INSERT INTO adaptation_params (store_id, product_id, coef, days, updated_day)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (store_id, product_id) DO UPDATE SET
       coef = excluded.coef, days = excluded.days, updated_day = excluded.updated_day`,
  );
  const insert = db.prepare(
    `INSERT INTO adaptation_history (day, store_id, product_id, price, baseline, forecast, sold,
       missed_stockout, missed_queue, coef_before, coef_after)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const s of adaptation.steps) {
    const e = estimateOf(adaptation.state, s.storeId, s.productId);
    upsert.run(s.storeId, s.productId, e.coef, e.days, day);
    insert.run(
      day,
      s.storeId,
      s.productId,
      s.price,
      s.baseline,
      s.forecast,
      s.sold,
      s.missedStockout,
      s.missedQueue,
      s.coefBefore,
      s.coefAfter,
    );
  }
}

/** Resets the model to the catalog. The journal is not touched. Returns removed estimates. */
export function resetAdaptation(db: Db): number {
  return db
    .transaction(() => {
      db.prepare('DELETE FROM adaptation_history').run();
      return db.prepare('DELETE FROM adaptation_params').run().changes;
    })
    .immediate();
}

function gameRow(db: Db) {
  return db.prepare('SELECT seed, day, stage FROM game WHERE id = 1').get() as {
    seed: number;
    day: number;
    stage: Stage;
  };
}

/**
 * Forecast of units per day for the next simulated day, for every product of every store,
 * at the current shelf prices. The same numbers adaptive rules get in the evening.
 */
export function nextDayForecasts(db: Db): {
  day: number;
  baseline: Forecasts;
  forecast: Forecasts;
  /** The forecast limited to what each store can serve: what adaptive rules order for. */
  sellable: Forecasts;
} {
  const g = gameRow(db);
  const params = buildDayParams(db, g.day, g.seed, START.deliveryFee);
  const estimates = loadAdaptation(db);
  const baseline: Forecasts = {};
  const forecast: Forecasts = {};
  const rows = db.prepare('SELECT store_id, product_id, price FROM store_products').all() as {
    store_id: number;
    product_id: number;
    price: number;
  }[];
  for (const r of rows) {
    const base =
      baselineCustomers(params, r.store_id, r.product_id, r.price, g.day) * UNITS_PER_CUSTOMER;
    (baseline[r.store_id] ??= {})[r.product_id] = base;
    (forecast[r.store_id] ??= {})[r.product_id] =
      base * estimateOf(estimates, r.store_id, r.product_id).coef;
  }
  const sellable: Forecasts = {};
  for (const [storeId, byProduct] of Object.entries(forecast)) {
    const cfg = params.stores[Number(storeId)];
    sellable[Number(storeId)] = cfg
      ? servable(byProduct, cfg.serviceCapacity * UNITS_PER_CUSTOMER)
      : byProduct;
  }
  return { day: g.day, baseline, forecast, sellable };
}

interface HistoryRow {
  day: number;
  product_id: number;
  price: number;
  baseline: number;
  forecast: number;
  sold: number;
  missed_stockout: number;
  missed_queue: number;
  coef_before: number;
  coef_after: number;
}

const toPoint = (r: HistoryRow): AdaptationPoint => ({
  day: r.day,
  productId: r.product_id,
  price: r.price,
  baseline: r.baseline,
  forecast: r.forecast,
  actual: r.sold + r.missed_stockout + r.missed_queue,
  sold: r.sold,
  missedStockout: r.missed_stockout,
  missedQueue: r.missed_queue,
  coefBefore: r.coef_before,
  coefAfter: r.coef_after,
});

/** Everything the analytics screen shows about the demand model of one store. */
export function buildAdaptation(db: Db, storeId: number, days: number): AdaptationResponse | null {
  if (!db.prepare('SELECT 1 FROM stores WHERE id = ?').get(storeId)) return null;
  const g = gameRow(db);
  const { baseline, forecast, sellable } = nextDayForecasts(db);
  const estimates = loadAdaptation(db);

  const history = (
    db
      .prepare(
        `SELECT day, product_id, price, baseline, forecast, sold, missed_stockout, missed_queue,
                coef_before, coef_after
         FROM adaptation_history WHERE store_id = ? AND day >= ? ORDER BY day, product_id`,
      )
      .all(storeId, g.day - days) as HistoryRow[]
  ).map(toPoint);
  const lastStmt = db.prepare(
    `SELECT day, product_id, price, baseline, forecast, sold, missed_stockout, missed_queue,
            coef_before, coef_after
     FROM adaptation_history WHERE store_id = ? AND product_id = ? ORDER BY day DESC LIMIT 1`,
  );
  const ruleStmt = db.prepare(
    `SELECT id, adaptive, enabled, threshold, order_qty AS orderQty FROM automation_rules
     WHERE store_id = ? AND product_id = ? ORDER BY id LIMIT 1`,
  );

  const products = (
    db
      .prepare(
        `SELECT sp.product_id AS productId, p.name, p.icon, sp.price, sp.qty
         FROM store_products sp JOIN products p ON p.id = sp.product_id
         WHERE sp.store_id = ? ORDER BY p.id`,
      )
      .all(storeId) as Pick<ForecastRow, 'productId' | 'name' | 'icon' | 'price' | 'qty'>[]
  ).map((p): ForecastRow => {
    const f = forecast[storeId]?.[p.productId] ?? 0;
    const s = sellable[storeId]?.[p.productId] ?? 0;
    const e = estimateOf(estimates, storeId, p.productId);
    const rule = ruleStmt.get(storeId, p.productId) as
      | { id: number; adaptive: number; enabled: number; threshold: number; orderQty: number }
      | undefined;
    const last = lastStmt.get(storeId, p.productId) as HistoryRow | undefined;
    return {
      ...p,
      baseline: baseline[storeId]?.[p.productId] ?? 0,
      forecast: f,
      sellable: s,
      coef: e.coef,
      days: e.days,
      recommended: adaptiveOrder(s),
      rule: rule ? { ...rule, adaptive: rule.adaptive === 1, enabled: rule.enabled === 1 } : null,
      last: last ? toPoint(last) : null,
    };
  });

  return {
    storeId,
    day: g.day,
    settings: { ...ADAPTATION, unitsPerCustomer: UNITS_PER_CUSTOMER },
    automationUnlocked: stageAtLeast(g.stage, 'shop'),
    products,
    history,
  };
}
