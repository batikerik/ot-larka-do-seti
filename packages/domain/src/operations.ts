import { DomainError } from './errors.ts';
import { assertKopecks, formatMoney, type Kopecks } from './money.ts';
import type {
  Command,
  CommandContext,
  GameState,
  ItemQty,
  OperationDraft,
  OperationLine,
  ProductId,
  StockItem,
  StoreId,
  StoreState,
} from './types.ts';

export interface CommandResult {
  state: GameState;
  /** Usually one operation; a purchase with a delivery fee and a transfer produce two. */
  operations: OperationDraft[];
}

/**
 * The only way the game state changes. Validates every rule of the game and either throws a
 * DomainError (nothing changes) or returns the next state together with the journal entries
 * that explain the change. The input state is never mutated.
 */
export function applyCommand(state: GameState, cmd: Command, ctx: CommandContext): CommandResult {
  const tx = new Tx(state, ctx);
  switch (cmd.type) {
    case 'capital': {
      requirePositiveMoney(cmd.amount, 'Сумма');
      const store = tx.store(cmd.storeId);
      store.cash += cmd.amount;
      tx.emit({
        storeId: cmd.storeId,
        type: 'capital',
        cashDelta: cmd.amount,
        note: 'Стартовый капитал',
      });
      break;
    }
    case 'purchase':
      purchase(tx, cmd.storeId, cmd.items, cmd.deliveryFee, cmd.note);
      break;
    case 'sale':
      sale(tx, cmd.storeId, cmd.items);
      break;
    case 'sale_missed': {
      requirePositiveInt(cmd.qty, 'Количество');
      const store = tx.store(cmd.storeId);
      const item = tx.item(store, cmd.productId);
      tx.emit({
        storeId: cmd.storeId,
        type: 'sale_missed',
        note: cmd.note ?? `Покупатель не нашёл «${tx.productName(cmd.productId)}»`,
        lines: [line(cmd.productId, cmd.qty, 0, item.price, 0)],
      });
      break;
    }
    case 'expense': {
      requirePositiveMoney(cmd.amount, 'Сумма расхода');
      const store = tx.store(cmd.storeId);
      requireCash(store, cmd.amount, 'на расход');
      store.cash -= cmd.amount;
      tx.emit({
        storeId: cmd.storeId,
        type: 'expense',
        cashDelta: -cmd.amount,
        expenseKind: cmd.kind,
        note: cmd.note ?? EXPENSE_NOTES[cmd.kind],
      });
      break;
    }
    case 'withdrawal': {
      requirePositiveMoney(cmd.amount, 'Сумма');
      const store = tx.store(cmd.storeId);
      requireCash(store, cmd.amount, 'для вывода');
      store.cash -= cmd.amount;
      tx.ownerWallet += cmd.amount;
      tx.emit({
        storeId: cmd.storeId,
        type: 'withdrawal',
        cashDelta: -cmd.amount,
        ownerDelta: cmd.amount,
        note: 'Владелец забрал деньги из кассы',
      });
      break;
    }
    case 'deposit': {
      requirePositiveMoney(cmd.amount, 'Сумма');
      const store = tx.store(cmd.storeId);
      if (tx.ownerWallet < cmd.amount) {
        throw new DomainError(
          'insufficient_owner_funds',
          `В кошельке владельца ${formatMoney(tx.ownerWallet)}, нельзя внести ${formatMoney(cmd.amount)}.`,
          { available: tx.ownerWallet, requested: cmd.amount },
        );
      }
      tx.ownerWallet -= cmd.amount;
      store.cash += cmd.amount;
      tx.emit({
        storeId: cmd.storeId,
        type: 'deposit',
        cashDelta: cmd.amount,
        ownerDelta: -cmd.amount,
        note: 'Владелец внёс деньги в кассу',
      });
      break;
    }
    case 'transfer':
      transfer(tx, cmd.fromStoreId, cmd.toStoreId, cmd.items, cmd.cash ?? 0, cmd.note);
      break;
    case 'upgrade': {
      requirePositiveMoney(cmd.cost, 'Стоимость');
      const store = tx.store(cmd.storeId);
      requireCash(store, cmd.cost, 'на расширение');
      store.cash -= cmd.cost;
      tx.emit({ storeId: cmd.storeId, type: 'upgrade', cashDelta: -cmd.cost, note: cmd.note });
      break;
    }
    case 'order_rejected': {
      requireItems(cmd.items);
      const store = tx.store(cmd.storeId);
      tx.emit({
        storeId: cmd.storeId,
        type: 'order_rejected',
        note: cmd.reason,
        lines: cmd.items.map(({ productId, qty }) => {
          requirePositiveInt(qty, 'Количество');
          tx.item(store, productId);
          const cost = tx.product(productId).unitCost;
          return line(productId, qty, 0, cost, 0);
        }),
      });
      break;
    }
    case 'price_change': {
      requirePositiveMoney(cmd.price, 'Цена');
      const store = tx.store(cmd.storeId);
      const item = tx.item(store, cmd.productId);
      tx.setItem(store, cmd.productId, { ...item, price: cmd.price });
      tx.emit({
        storeId: cmd.storeId,
        type: 'price_change',
        note: `Цена «${tx.productName(cmd.productId)}»: ${formatMoney(item.price)} → ${formatMoney(cmd.price)}`,
        lines: [line(cmd.productId, 0, 0, cmd.price, 0)],
      });
      break;
    }
  }
  return tx.result();
}

const EXPENSE_NOTES = {
  rent: 'Аренда',
  salary: 'Зарплата',
  delivery: 'Доставка',
} as const;

function purchase(tx: Tx, storeId: StoreId, items: ItemQty[], deliveryFee: Kopecks, note?: string) {
  requireItems(items);
  if (deliveryFee !== 0) requirePositiveMoney(deliveryFee, 'Стоимость доставки');
  const store = tx.store(storeId);

  const lines: OperationLine[] = [];
  let goodsTotal = 0;
  let units = 0;
  for (const { productId, qty } of items) {
    requirePositiveInt(qty, 'Количество');
    tx.item(store, productId);
    const cost = tx.product(productId).unitCost;
    lines.push(line(productId, qty, qty, cost, qty * cost));
    goodsTotal += qty * cost;
    units += qty;
  }

  const free = store.capacity - unitsOnHand(store);
  if (units > free) {
    throw new DomainError(
      'capacity_exceeded',
      `Склад переполнится: свободно ${free} шт., в заказе ${units} шт.`,
      { free, requested: units },
    );
  }

  const total = goodsTotal + deliveryFee;
  if (store.cash < total) {
    const details: Record<string, number> = {
      required: total,
      available: store.cash,
      shortfall: total - store.cash,
    };
    let hint = '';
    const [single] = items;
    if (items.length === 1 && single) {
      const maxQty = maxAffordableQty(
        store.cash,
        tx.product(single.productId).unitCost,
        deliveryFee,
        free,
      );
      details.maxQty = maxQty;
      hint = maxQty > 0 ? ` Можно купить максимум ${maxQty} шт.` : '';
    }
    throw new DomainError(
      'insufficient_cash',
      `Не хватает ${formatMoney(total - store.cash)} на заказ: нужно ${formatMoney(total)}, в кассе ${formatMoney(store.cash)}.${hint}`,
      details,
    );
  }

  for (const l of lines) {
    const item = tx.item(store, l.productId);
    tx.setItem(store, l.productId, {
      ...item,
      qty: item.qty + l.qtyDelta,
      value: item.value + l.costDelta,
    });
  }
  store.cash -= total;
  tx.emit({
    storeId,
    type: 'purchase',
    cashDelta: -goodsTotal,
    note: note ?? `Поставка: ${units} шт.`,
    lines,
  });
  if (deliveryFee > 0) {
    tx.emit({
      storeId,
      type: 'expense',
      cashDelta: -deliveryFee,
      expenseKind: 'delivery',
      note: 'Доставка поставки',
    });
  }
}

function sale(tx: Tx, storeId: StoreId, items: ItemQty[]) {
  requireItems(items);
  const store = tx.store(storeId);
  const lines: OperationLine[] = [];
  let revenue = 0;
  for (const { productId, qty } of items) {
    requirePositiveInt(qty, 'Количество');
    const item = tx.item(store, productId);
    if (item.qty < qty) {
      throw new DomainError(
        'insufficient_stock',
        `Недостаточно товара «${tx.productName(productId)}»: на складе ${item.qty}, запрошено ${qty}.`,
        { productId, available: item.qty, requested: qty },
      );
    }
    const cogs = costOfUnits(item, qty);
    tx.setItem(store, productId, { ...item, qty: item.qty - qty, value: item.value - cogs });
    lines.push(line(productId, qty, -qty, item.price, -cogs));
    revenue += qty * item.price;
  }
  store.cash += revenue;
  tx.emit({ storeId, type: 'sale', cashDelta: revenue, note: 'Продажа', lines });
}

/**
 * Moves goods and/or money between two stores of the chain: two linked operations, one per store.
 * Goods keep their purchase cost (no profit inside the chain); money moved is not revenue.
 */
function transfer(
  tx: Tx,
  fromId: StoreId,
  toId: StoreId,
  items: ItemQty[],
  cash: Kopecks,
  note?: string,
) {
  if (fromId === toId) {
    throw new DomainError('invalid_input', 'Нельзя переместить в ту же точку.');
  }
  if (cash !== 0) requirePositiveMoney(cash, 'Сумма');
  if (items.length === 0 && cash === 0) {
    throw new DomainError('invalid_input', 'Выберите товар или сумму для перемещения.');
  }
  for (const { qty } of items) requirePositiveInt(qty, 'Количество');
  const from = tx.store(fromId);
  const to = tx.store(toId);
  if (cash > 0) requireCash(from, cash, 'на перемещение денег');

  const units = items.reduce((sum, i) => sum + i.qty, 0);
  const free = to.capacity - unitsOnHand(to);
  if (units > free) {
    throw new DomainError(
      'capacity_exceeded',
      `На складе получателя свободно ${free} шт., перемещается ${units} шт.`,
      { free, requested: units },
    );
  }

  const outLines: OperationLine[] = [];
  const inLines: OperationLine[] = [];
  for (const { productId, qty } of items) {
    const src = tx.item(from, productId);
    const dst = tx.item(to, productId);
    if (src.qty < qty) {
      throw new DomainError(
        'insufficient_stock',
        `Недостаточно товара «${tx.productName(productId)}» для перемещения: на складе ${src.qty}, запрошено ${qty}.`,
        { productId, available: src.qty, requested: qty },
      );
    }
    const value = costOfUnits(src, qty);
    const unitCost = Math.round(value / qty);
    tx.setItem(from, productId, { ...src, qty: src.qty - qty, value: src.value - value });
    tx.setItem(to, productId, { ...dst, qty: dst.qty + qty, value: dst.value + value });
    outLines.push({
      productId,
      qty,
      qtyDelta: -qty,
      unitPrice: unitCost,
      amount: value,
      costDelta: -value,
    });
    inLines.push({
      productId,
      qty,
      qtyDelta: qty,
      unitPrice: unitCost,
      amount: value,
      costDelta: value,
    });
  }
  from.cash -= cash;
  to.cash += cash;

  const what = [units > 0 ? `${units} шт.` : '', cash > 0 ? formatMoney(cash) : '']
    .filter(Boolean)
    .join(' и ');
  tx.emit({
    storeId: fromId,
    type: 'transfer',
    linkedStoreId: toId,
    cashDelta: -cash || 0, // avoid -0 when only goods move
    note: note ?? `Перемещение в «${tx.storeName(toId)}»: ${what}`,
    lines: outLines,
  });
  tx.emit({
    storeId: toId,
    type: 'transfer',
    linkedStoreId: fromId,
    cashDelta: cash,
    note: note ?? `Перемещение из «${tx.storeName(fromId)}»: ${what}`,
    lines: inLines,
  });
}

/** Purchase cost of `qty` units at the moving-average cost. Selling the last unit takes all remaining value. */
export function costOfUnits(item: StockItem, qty: number): Kopecks {
  if (qty >= item.qty) return item.value;
  return Math.round((item.value * qty) / item.qty);
}

export function unitsOnHand(store: StoreState): number {
  let total = 0;
  for (const item of Object.values(store.stock)) total += item.qty;
  return total;
}

/** How many units fit both the cash (after the delivery fee) and the free space. */
export function maxAffordableQty(
  cash: Kopecks,
  unitCost: Kopecks,
  deliveryFee: Kopecks,
  freeCapacity: number,
): number {
  if (unitCost <= 0) return Math.max(0, freeCapacity);
  const byCash = Math.floor((cash - deliveryFee) / unitCost);
  return Math.max(0, Math.min(byCash, freeCapacity));
}

function line(
  productId: ProductId,
  qty: number,
  qtyDelta: number,
  unitPrice: Kopecks,
  costDelta: Kopecks,
): OperationLine {
  return { productId, qty, qtyDelta, unitPrice, amount: qty * unitPrice, costDelta };
}

function requireItems(items: ItemQty[]) {
  if (items.length === 0) throw new DomainError('invalid_input', 'Не выбрано ни одного товара.');
}

function requirePositiveInt(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new DomainError('invalid_input', `${label} должно быть целым числом больше нуля.`);
  }
}

function requirePositiveMoney(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new DomainError('invalid_input', `${label} должна быть больше нуля (в копейках).`);
  }
  assertKopecks(value);
}

function requireCash(store: StoreState, amount: Kopecks, purpose: string) {
  if (store.cash < amount) {
    throw new DomainError(
      'insufficient_cash',
      `Не хватает ${formatMoney(amount - store.cash)} ${purpose}: нужно ${formatMoney(amount)}, в кассе ${formatMoney(store.cash)}.`,
      { required: amount, available: store.cash, shortfall: amount - store.cash },
    );
  }
}

type DraftInput = Partial<Omit<OperationDraft, 'day' | 'source' | 'ruleId'>> &
  Pick<OperationDraft, 'storeId' | 'type' | 'note'>;

/**
 * Copy-on-write working set for one command: stores are cloned the first time they are touched,
 * stock items are always replaced, never mutated. The input state stays untouched.
 */
class Tx {
  readonly stores: Record<StoreId, StoreState>;
  ownerWallet: Kopecks;
  private readonly cloned = new Set<StoreId>();
  private readonly ops: OperationDraft[] = [];

  constructor(
    private readonly base: GameState,
    private readonly ctx: CommandContext,
  ) {
    this.stores = { ...base.stores };
    this.ownerWallet = base.ownerWallet;
  }

  store(id: StoreId): StoreState {
    const current = this.stores[id];
    if (!current)
      throw new DomainError('unknown_store', `Точка #${id} не найдена.`, { storeId: id });
    if (this.cloned.has(id)) return current;
    const copy = { ...current, stock: { ...current.stock } };
    this.stores[id] = copy;
    this.cloned.add(id);
    return copy;
  }

  item(store: StoreState, productId: ProductId): StockItem {
    const item = store.stock[productId];
    if (!item) {
      throw new DomainError(
        'unknown_product',
        `Товар «${this.productName(productId)}» недоступен в этой точке.`,
        { productId },
      );
    }
    return item;
  }

  setItem(store: StoreState, productId: ProductId, item: StockItem) {
    store.stock[productId] = item;
  }

  product(productId: ProductId) {
    const product = this.base.products[productId];
    if (!product) {
      throw new DomainError('unknown_product', `Товар #${productId} не найден.`, { productId });
    }
    return product;
  }

  storeName(storeId: StoreId): string {
    return this.base.stores[storeId]?.name ?? `точка #${storeId}`;
  }

  productName(productId: ProductId): string {
    return this.base.products[productId]?.name ?? `#${productId}`;
  }

  emit(input: DraftInput) {
    this.ops.push({
      day: this.ctx.day,
      source: this.ctx.source,
      ruleId: this.ctx.ruleId ?? null,
      cashDelta: 0,
      ownerDelta: 0,
      expenseKind: null,
      linkedStoreId: null,
      lines: [],
      ...input,
    });
  }

  result(): CommandResult {
    return {
      state: { products: this.base.products, stores: this.stores, ownerWallet: this.ownerWallet },
      operations: this.ops,
    };
  }
}
