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
  requested: number;
  ordered: number;
  note: string;
}

/**
 * Evaluates enabled rules in id order against the current state. A triggered rule orders
 * `orderQty`, or as many units as cash (within the rule's % limit) and storage allow. If not
 * even one unit is possible, it records an `order_rejected` operation with the reason —
 * stock and cash stay untouched, but the player sees why nothing arrived.
 */
export function runAutomation(
  state: GameState,
  rules: AutomationRule[],
  day: number,
  deliveryFee: Kopecks,
): { state: GameState; operations: OperationDraft[]; outcomes: AutomationOutcome[] } {
  const operations: OperationDraft[] = [];
  const outcomes: AutomationOutcome[] = [];

  for (const rule of [...rules].sort((a, b) => a.id - b.id)) {
    if (!rule.enabled) continue;
    const store = state.stores[rule.storeId];
    const item = store?.stock[rule.productId];
    const product = state.products[rule.productId];
    if (!store || !item || !product) continue;
    if (item.qty >= rule.threshold) continue;

    const ctx = { day, source: 'automation' as const, ruleId: rule.id };
    const free = store.capacity - unitsOnHand(store);
    const budget =
      rule.maxCashPct === null ? store.cash : Math.floor((store.cash * rule.maxCashPct) / 100);
    const byCash = maxAffordableQty(budget, product.unitCost, deliveryFee, Number.MAX_SAFE_INTEGER);
    const qty = Math.min(rule.orderQty, byCash, Math.max(0, free));
    const trigger = `остаток ${item.qty} < порога ${rule.threshold}`;
    const budgetText =
      rule.maxCashPct === null
        ? `в кассе ${formatMoney(store.cash)}`
        : `лимит правила ${rule.maxCashPct}% кассы = ${formatMoney(budget)}`;

    let note: string;
    let status: AutomationStatus;
    if (qty >= 1) {
      status = qty < rule.orderQty ? 'partial' : 'ordered';
      const limit = free < byCash ? `на складе свободно ${free} шт.` : budgetText;
      note =
        status === 'ordered'
          ? `Автозаказ «${product.name}»: ${trigger}, заказано ${qty} шт.`
          : `Автозаказ «${product.name}»: ${trigger}, заказано ${qty} из ${rule.orderQty} шт. — ${limit}`;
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
        free <= 0
          ? 'склад заполнен'
          : `не хватает денег: 1 шт. с доставкой стоит ${formatMoney(product.unitCost + deliveryFee)}, ${budgetText}`;
      note = `Автозаказ «${product.name}» не выполнен: ${trigger}, но ${why}`;
      const result = applyCommand(
        state,
        {
          type: 'order_rejected',
          storeId: rule.storeId,
          items: [{ productId: rule.productId, qty: rule.orderQty }],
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
      requested: rule.orderQty,
      ordered: status === 'rejected' ? 0 : qty,
      note,
    });
  }
  return { state, operations, outcomes };
}
