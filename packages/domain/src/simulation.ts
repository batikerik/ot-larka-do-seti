import {
  adaptDay,
  estimateOf,
  servable,
  type AdaptationState,
  type AdaptationStep,
  type DemandObservation,
} from './adaptation.ts';
import { runAutomation, type AutomationOutcome, type Forecasts } from './automation.ts';
import { WEEKDAY_FACTORS } from './config.ts';
import { DomainError } from './errors.ts';
import { formatMoney, type Kopecks } from './money.ts';
import { applyCommand } from './operations.ts';
import { createRng, hashSeed, poisson, shuffle } from './rng.ts';
import type {
  AutomationRule,
  Command,
  CommandContext,
  GameState,
  OperationDraft,
  ProductId,
  StoreId,
} from './types.ts';

export interface DemandProfile {
  /** Expected customers per day at the reference price, before local taste and weekday. */
  baseDemand: number;
  /** The catalog price the base demand refers to. */
  refPrice: Kopecks;
  elasticity: number;
}

export interface StoreDayConfig {
  name: string;
  rent: Kopecks;
  salary: Kopecks;
  /** Customers that can be served in a day. */
  serviceCapacity: number;
  /** Demand multiplier of the store's level (a shop draws more people than a stall). */
  traffic?: number;
}

export interface DayParams {
  day: number;
  seed: number;
  deliveryFee: Kopecks;
  stores: Record<StoreId, StoreDayConfig>;
  demand: Record<ProductId, DemandProfile>;
  rules: AutomationRule[];
  /** Current demand estimates; missing means the initial ones. */
  adaptation?: AdaptationState;
}

export interface StoreDaySummary {
  storeId: StoreId;
  customers: number;
  served: number;
  unitsSold: number;
  missedStockout: number;
  missedQueue: number;
  revenue: Kopecks;
  expenses: Kopecks;
  automation: AutomationOutcome[];
}

export interface DayResult {
  state: GameState;
  operations: OperationDraft[];
  stores: StoreDaySummary[];
  /** Demand estimates after this day and the updates that produced them. */
  adaptation: { state: AdaptationState; steps: AdaptationStep[] };
}

/**
 * Hidden local taste of a store for a product (0.6×–1.6×), derived from the game seed.
 * The player does not see it; the demand adaptation (stage 7) discovers it from sales data.
 */
export function localTaste(seed: number, storeId: StoreId, productId: ProductId): number {
  return 0.6 + createRng(hashSeed(seed, 0x7a57e, storeId, productId))();
}

export function weekdayFactor(day: number): number {
  return WEEKDAY_FACTORS[(day - 1) % 7]!;
}

/** Price elasticity: cheaper than the reference sells more, pricier sells less (clamped). */
export function priceFactor(profile: DemandProfile, price: Kopecks): number {
  const f = Math.pow(profile.refPrice / price, profile.elasticity);
  return Math.min(3, Math.max(0.1, f));
}

/** Share of customers who want two units instead of one. */
export const TWO_UNIT_SHARE = 0.25;
/** Average units one customer wants. */
export const UNITS_PER_CUSTOMER = 1 + TWO_UNIT_SHARE;

/**
 * Customers the game's public knowledge predicts: catalog demand × store traffic × price ×
 * weekday, without the hidden local taste. This is the adaptation's starting point.
 */
export function baselineCustomers(
  params: Pick<DayParams, 'demand' | 'stores'>,
  storeId: StoreId,
  productId: ProductId,
  price: Kopecks,
  day: number,
): number {
  const profile = params.demand[productId];
  if (!profile) return 0;
  return (
    profile.baseDemand *
    (params.stores[storeId]?.traffic ?? 1) *
    priceFactor(profile, price) *
    weekdayFactor(day)
  );
}

/** Expected customers for a product in a store on a given day: the true mean of the simulation. */
export function expectedCustomers(
  params: Pick<DayParams, 'seed' | 'demand' | 'stores'>,
  storeId: StoreId,
  productId: ProductId,
  price: Kopecks,
  day: number,
): number {
  return (
    baselineCustomers(params, storeId, productId, price, day) *
    localTaste(params.seed, storeId, productId)
  );
}

/**
 * One game day, deterministic for a given seed, state and parameters:
 * 1. morning — rent and salaries are paid; if a store cannot pay, the whole day is refused;
 * 2. customers — each wants one product (1–2 units); served while capacity lasts; a product out
 *    of stock or a too-long queue becomes missed demand (`sale_missed`, needed for adaptation);
 * 3. the demand model learns from what customers asked for (adaptation.ts);
 * 4. evening — automation rules restock for tomorrow, adaptive ones by the new forecast.
 * Returns the operations in order; nothing is persisted here.
 */
export function simulateDay(state: GameState, params: DayParams): DayResult {
  const operations: OperationDraft[] = [];
  const ctx: CommandContext = { day: params.day, source: 'simulation' };
  const apply = (cmd: Command) => {
    const r = applyCommand(state, cmd, ctx);
    state = r.state;
    operations.push(...r.operations);
    return r.operations;
  };
  const storeIds = Object.keys(state.stores)
    .map(Number)
    .filter((id) => params.stores[id])
    .sort((a, b) => a - b);

  // 1. Morning expenses. Checked for every store first so a refused day leaves no trace.
  for (const storeId of storeIds) {
    const cfg = params.stores[storeId]!;
    const due = cfg.rent + cfg.salary;
    const cash = state.stores[storeId]!.cash;
    if (cash < due) {
      const what = cfg.salary > 0 ? 'аренду и зарплату' : 'аренду';
      throw new DomainError(
        'insufficient_cash',
        `Не удалось провести день ${params.day}: в «${cfg.name}» не хватает ${formatMoney(due - cash)} на ${what} (нужно ${formatMoney(due)}, в кассе ${formatMoney(cash)}). Внесите деньги из кошелька владельца или продайте товар.`,
        { storeId, required: due, available: cash, shortfall: due - cash },
      );
    }
  }
  const summaries = new Map<StoreId, StoreDaySummary>();
  for (const storeId of storeIds) {
    const cfg = params.stores[storeId]!;
    if (cfg.rent > 0)
      apply({
        type: 'expense',
        storeId,
        kind: 'rent',
        amount: cfg.rent,
        note: `Аренда за день ${params.day}`,
      });
    if (cfg.salary > 0)
      apply({
        type: 'expense',
        storeId,
        kind: 'salary',
        amount: cfg.salary,
        note: `Зарплата кассира за день ${params.day}`,
      });
    summaries.set(storeId, {
      storeId,
      customers: 0,
      served: 0,
      unitsSold: 0,
      missedStockout: 0,
      missedQueue: 0,
      revenue: 0,
      expenses: cfg.rent + cfg.salary,
      automation: [],
    });
  }

  // 2. Customers. Everything they asked for (sold or missed) is the adaptation's evidence.
  const observations: DemandObservation[] = [];
  for (const storeId of storeIds) {
    const cfg = params.stores[storeId]!;
    const summary = summaries.get(storeId)!;
    const rng = createRng(hashSeed(params.seed, params.day, storeId));
    const wants: { productId: ProductId; qty: number }[] = [];
    const stock = state.stores[storeId]!.stock;
    for (const productId of Object.keys(stock)
      .map(Number)
      .sort((a, b) => a - b)) {
      const lambda = expectedCustomers(
        params,
        storeId,
        productId,
        stock[productId]!.price,
        params.day,
      );
      const n = poisson(rng, lambda);
      for (let i = 0; i < n; i += 1) wants.push({ productId, qty: rng() < TWO_UNIT_SHARE ? 2 : 1 });
    }
    const queue = shuffle(rng, wants);
    summary.customers = queue.length;

    const sold = new Map<ProductId, number>();
    const missedStock = new Map<ProductId, number>();
    const missedQueue = new Map<ProductId, number>();
    queue.forEach((c, index) => {
      if (index >= cfg.serviceCapacity) {
        missedQueue.set(c.productId, (missedQueue.get(c.productId) ?? 0) + c.qty);
        return;
      }
      const onHand = state.stores[storeId]!.stock[c.productId]!.qty;
      const sell = Math.min(onHand, c.qty);
      if (sell > 0) {
        const [op] = apply({
          type: 'sale',
          storeId,
          items: [{ productId: c.productId, qty: sell }],
        });
        summary.served += 1;
        summary.unitsSold += sell;
        sold.set(c.productId, (sold.get(c.productId) ?? 0) + sell);
        summary.revenue += op!.cashDelta;
      }
      if (sell < c.qty) {
        missedStock.set(c.productId, (missedStock.get(c.productId) ?? 0) + c.qty - sell);
      }
    });
    for (const [productId, qty] of missedStock) {
      apply({
        type: 'sale_missed',
        storeId,
        productId,
        qty,
        note: 'Товара не хватило — покупатели ушли без покупки',
      });
      summary.missedStockout += qty;
    }
    for (const [productId, qty] of missedQueue) {
      apply({
        type: 'sale_missed',
        storeId,
        productId,
        qty,
        note: 'Не дождались своей очереди — не хватает рук на кассе',
      });
      summary.missedQueue += qty;
    }
    for (const productId of Object.keys(stock).map(Number)) {
      const price = stock[productId]!.price;
      observations.push({
        storeId,
        productId,
        price,
        baseline:
          baselineCustomers(params, storeId, productId, price, params.day) * UNITS_PER_CUSTOMER,
        sold: sold.get(productId) ?? 0,
        missedStockout: missedStock.get(productId) ?? 0,
        missedQueue: missedQueue.get(productId) ?? 0,
      });
    }
  }
  const adaptation = adaptDay(params.adaptation ?? {}, params.day, observations);

  // Tomorrow's forecast for adaptive rules: the learned coefficient × tomorrow's baseline,
  // limited to what the store can serve (the queue takes the rest).
  const demand: Forecasts = {};
  for (const obs of observations) {
    const coef = estimateOf(adaptation.state, obs.storeId, obs.productId).coef;
    (demand[obs.storeId] ??= {})[obs.productId] =
      coef *
      baselineCustomers(params, obs.storeId, obs.productId, obs.price, params.day + 1) *
      UNITS_PER_CUSTOMER;
  }
  const forecasts: Forecasts = {};
  for (const [storeId, byProduct] of Object.entries(demand)) {
    const capacity = params.stores[Number(storeId)]!.serviceCapacity * UNITS_PER_CUSTOMER;
    forecasts[Number(storeId)] = servable(byProduct, capacity);
  }

  // 3. Evening automation.
  const reserves: Record<StoreId, Kopecks> = {};
  for (const storeId of storeIds) {
    const cfg = params.stores[storeId]!;
    reserves[storeId] = cfg.rent + cfg.salary;
  }
  const auto = runAutomation(
    state,
    params.rules,
    params.day,
    params.deliveryFee,
    reserves,
    forecasts,
  );
  state = auto.state;
  operations.push(...auto.operations);
  for (const outcome of auto.outcomes) summaries.get(outcome.storeId)?.automation.push(outcome);

  return { state, operations, stores: [...summaries.values()], adaptation };
}
