import { adaptiveOrder } from './adaptation.ts';
import { formatMoney, type Kopecks } from './money.ts';
import { applyCommand, maxAffordableQty, unitsOnHand } from './operations.ts';
import type { AutomationRule, GameState, OperationDraft } from './types.ts';

export type AutomationStatus = 'ordered' | 'partial' | 'rejected';

/** What a triggered rule did; rules whose condition was not met produce no outcome. */
export interface AutomationOutcome {
  ruleId: number;
  storeId: number;
  productId: number;
  status: AutomationStatus;
  stockBefore: number;
  /** The reorder point that was applied (the forecast's for an adaptive rule). */
  threshold: number;
  requested: number;
  ordered: number;
  /** Forecast of units per day an adaptive rule used; null for a manual rule. */
  forecast: number | null;
  note: string;
}

/** Forecast units per day for tomorrow, by store and product. */
export type Forecasts = Record<number, Record<number, number>>;

const units = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });

/**
 * Evaluates enabled rules in id order against the current state. A triggered rule orders
 * `orderQty`, or as many units as cash (within the rule's % limit) and storage allow, but not
 * less than a quarter of `orderQty`. Otherwise it records an `order_rejected` operation with the reason —
 * stock and cash stay untouched, but the player sees why nothing arrived.
 * Money reserved for tomorrow morning's costs is never spent, so automation cannot leave a
 * store unable to open. An adaptive rule with a forecast uses the forecast's reorder point and
 * order size instead of its own numbers.
 */
export function runAutomation(
  state: GameState,
  rules: AutomationRule[],
  day: number,
  deliveryFee: Kopecks,
  /** Money each store keeps for tomorrow morning's rent and salary; automation never spends it. */
  reserves: Record<number, Kopecks> = {},
  /** Tomorrow's demand forecast, used by adaptive rules. */
  forecasts: Forecasts = {},
): { state: GameState; operations: OperationDraft[]; outcomes: AutomationOutcome[] } {
  const operations: OperationDraft[] = [];
  const outcomes: AutomationOutcome[] = [];

  for (const rule of [...rules].sort((a, b) => a.id - b.id)) {
    if (!rule.enabled) continue;
    const store = state.stores[rule.storeId];
    const item = store?.stock[rule.productId];
    const product = state.products[rule.productId];
    if (!store || !item || !product) continue;
    const forecast = rule.adaptive ? (forecasts[rule.storeId]?.[rule.productId] ?? null) : null;
    const { threshold, orderQty } =
      forecast === null
        ? { threshold: rule.threshold, orderQty: rule.orderQty }
        : adaptiveOrder(forecast);
    if (item.qty >= threshold) continue;

    const ctx = { day, source: 'automation' as const, ruleId: rule.id };
    const free = store.capacity - unitsOnHand(store);
    const reserve = reserves[rule.storeId] ?? 0;
    const spendable = Math.max(0, store.cash - reserve);
    const budget =
      rule.maxCashPct === null
        ? spendable
        : Math.min(spendable, Math.floor((store.cash * rule.maxCashPct) / 100));
    const limitedByReserve = budget === spendable && reserve > 0;
    const byCash = maxAffordableQty(budget, product.unitCost, deliveryFee, Number.MAX_SAFE_INTEGER);
    const qty = Math.min(orderQty, byCash, Math.max(0, free));
    const trigger =
      forecast === null
        ? `остаток ${item.qty} < порога ${threshold}`
        : `остаток ${item.qty} < адаптивного порога ${threshold} (прогноз ${units(forecast)} шт./день)`;
    const budgetText = limitedByReserve
      ? store.cash <= reserve
        ? `в кассе ${formatMoney(store.cash)}, а на завтрашние аренду и зарплату нужно ${formatMoney(reserve)} — автозаказ их не тратит`
        : `в кассе ${formatMoney(store.cash)}, из них ${formatMoney(reserve)} отложено на завтрашние аренду и зарплату`
      : rule.maxCashPct === null
        ? `в кассе ${formatMoney(store.cash)}`
        : `лимит правила ${rule.maxCashPct}% кассы = ${formatMoney(budget)}`;

    // A tiny order is not worth its delivery fee: below a quarter of the planned quantity the
    // rule waits for money instead of buying a few units at a loss.
    const minQty = Math.ceil(orderQty / 4);
    let note: string;
    let status: AutomationStatus;
    if (qty >= minQty) {
      status = qty < orderQty ? 'partial' : 'ordered';
      const limit = free < byCash ? `на складе свободно ${free} шт.` : budgetText;
      note =
        status === 'ordered'
          ? `Автозаказ «${product.name}»: ${trigger}, заказано ${qty} шт.`
          : `Автозаказ «${product.name}»: ${trigger}, заказано ${qty} из ${orderQty} шт. — ${limit}`;
      const result = applyCommand(
        state,
        {
          type: 'purchase',
          storeId: rule.storeId,
          items: [{ productId: rule.productId, qty }],
          deliveryFee,
          note,
        },
        ctx,
      );
      state = result.state;
      operations.push(...result.operations);
    } else {
      status = 'rejected';
      const why =
        free < minQty
          ? free <= 0
            ? 'склад заполнен'
            : `на складе свободно только ${free} шт.`
          : qty >= 1
            ? `хватает только на ${qty} шт. — меньше четверти заказа, доставка (${formatMoney(deliveryFee)}) съела бы прибыль; ${budgetText}`
            : `не хватает денег: 1 шт. с доставкой стоит ${formatMoney(product.unitCost + deliveryFee)}, ${budgetText}`;
      note = `Автозаказ «${product.name}» не выполнен: ${trigger}, но ${why}`;
      const result = applyCommand(
        state,
        {
          type: 'order_rejected',
          storeId: rule.storeId,
          items: [{ productId: rule.productId, qty: orderQty }],
          reason: note,
        },
        ctx,
      );
      state = result.state;
      operations.push(...result.operations);
    }
    outcomes.push({
      ruleId: rule.id,
      storeId: rule.storeId,
      productId: rule.productId,
      status,
      stockBefore: item.qty,
      threshold,
      requested: orderQty,
      ordered: status === 'rejected' ? 0 : qty,
      forecast,
      note,
    });
  }
  return { state, operations, outcomes };
}
