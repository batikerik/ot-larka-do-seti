import type { Kopecks } from './money.ts';
import type { ProductId, StoreId } from './types.ts';

/**
 * Demand adaptation: an EWMA estimate of how much a store's customers really want a product,
 * relative to what the catalog predicts.
 *
 * The catalog knows base demand, store traffic, price elasticity and the weekday pattern
 * ("baseline"). It does not know the store's hidden local taste. Every simulated day gives one
 * observation per store × product: units sold + units wanted but missed (out of stock or a too
 * long queue) = everything customers asked for. Dividing it by the baseline removes the known
 * factors, so the coefficient converges to the local taste while prices, store level and
 * weekdays change.
 *
 * The forecast drives automation (adaptive reorder points and quantities), never the customer
 * flow itself: a model that fed its own output back into the simulation would only learn itself.
 */
export const ADAPTATION = {
  /** Weight of the newest day. 0.3: about the last 6 days matter. */
  alpha: 0.3,
  /** Bounds of the coefficient, so one odd week cannot break the model. */
  minCoef: 0.5,
  maxCoef: 2,
  /** An adaptive rule reorders when stock is below this many days of forecast demand… */
  reorderDays: 1.3,
  /** …and orders this many days of forecast demand. */
  orderDays: 2.5,
} as const;

export interface DemandEstimate {
  /** Observed demand / baseline demand, smoothed. 1 = exactly as the catalog predicts. */
  coef: number;
  /** Days of data the estimate has seen since the start or the last reset. */
  days: number;
}

/** Estimates by store and product; a missing entry means the initial estimate. */
export type AdaptationState = Record<StoreId, Record<ProductId, DemandEstimate>>;

export const INITIAL_ESTIMATE: DemandEstimate = { coef: 1, days: 0 };

export function estimateOf(
  state: AdaptationState,
  storeId: StoreId,
  productId: ProductId,
): DemandEstimate {
  return state[storeId]?.[productId] ?? INITIAL_ESTIMATE;
}

/** What one day showed for one product in one store. Units, not customers. */
export interface DemandObservation {
  storeId: StoreId;
  productId: ProductId;
  /** Shelf price that day. */
  price: Kopecks;
  /** Units the catalog expected that day (no local taste). */
  baseline: number;
  sold: number;
  missedStockout: number;
  missedQueue: number;
}

/** One update of the model: the data, the prediction it is compared with and the result. */
export interface AdaptationStep extends DemandObservation {
  day: number;
  /** sold + missedStockout + missedQueue: all units customers asked for. */
  actual: number;
  /** Units the model predicted for this day before seeing it: coefBefore × baseline. */
  forecast: number;
  /** actual / baseline: this day's evidence about the coefficient. */
  ratio: number;
  coefBefore: number;
  coefAfter: number;
}

export function clampCoef(coef: number): number {
  return Math.min(ADAPTATION.maxCoef, Math.max(ADAPTATION.minCoef, coef));
}

/** One EWMA step: move `alpha` of the way from the old estimate to the new evidence. */
export function ewma(previous: number, observed: number, alpha: number = ADAPTATION.alpha): number {
  return previous + alpha * (observed - previous);
}

/** Feeds one day of observations into the model. Pure: returns a new state. */
export function adaptDay(
  state: AdaptationState,
  day: number,
  observations: DemandObservation[],
): { state: AdaptationState; steps: AdaptationStep[] } {
  const next: AdaptationState = { ...state };
  const steps: AdaptationStep[] = [];
  for (const obs of observations) {
    if (obs.baseline <= 0) continue;
    const before = estimateOf(state, obs.storeId, obs.productId);
    const actual = obs.sold + obs.missedStockout + obs.missedQueue;
    const ratio = actual / obs.baseline;
    const coefAfter = clampCoef(ewma(before.coef, ratio));
    next[obs.storeId] = {
      ...next[obs.storeId],
      [obs.productId]: { coef: coefAfter, days: before.days + 1 },
    };
    steps.push({
      ...obs,
      day,
      actual,
      forecast: before.coef * obs.baseline,
      ratio,
      coefBefore: before.coef,
      coefAfter,
    });
  }
  return { state: next, steps };
}

/**
 * Customers beyond a store's service capacity leave from the queue, so stock bought for them
 * only ties up cash. Scales a store's forecasts (units/day) down in proportion so that together
 * they fit what the store can serve; forecasts that already fit are returned unchanged.
 */
export function servable(
  forecasts: Record<ProductId, number>,
  capacityUnits: number,
): Record<ProductId, number> {
  const total = Object.values(forecasts).reduce((s, f) => s + f, 0);
  if (total <= capacityUnits || total <= 0) return forecasts;
  const share = capacityUnits / total;
  return Object.fromEntries(Object.entries(forecasts).map(([id, f]) => [id, f * share]));
}

/** Reorder point and order size an adaptive rule uses for a forecast of units per day. */
export function adaptiveOrder(forecastPerDay: number): { threshold: number; orderQty: number } {
  return {
    threshold: Math.max(1, Math.ceil(forecastPerDay * ADAPTATION.reorderDays)),
    orderQty: Math.max(1, Math.ceil(forecastPerDay * ADAPTATION.orderDays)),
  };
}
