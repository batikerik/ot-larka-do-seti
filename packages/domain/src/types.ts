import type { Kopecks } from './money.ts';

export type StoreId = number;
export type ProductId = number;

export interface Product {
  id: ProductId;
  name: string;
  /** Supplier price per unit. The player cannot negotiate it. */
  unitCost: Kopecks;
}

/** One product in one store. `value` is the total purchase cost of units on hand. */
export interface StockItem {
  qty: number;
  value: Kopecks;
  /** Shelf price per unit. */
  price: Kopecks;
}

export interface StoreState {
  id: StoreId;
  /** For messages only. */
  name?: string;
  cash: Kopecks;
  /** Max total units across all products. */
  capacity: number;
  stock: Record<ProductId, StockItem>;
}

export interface GameState {
  products: Record<ProductId, Product>;
  stores: Record<StoreId, StoreState>;
  ownerWallet: Kopecks;
}

export const OPERATION_TYPES = [
  'capital',
  'purchase',
  'sale',
  'sale_missed',
  'expense',
  'withdrawal',
  'deposit',
  'transfer',
  'upgrade',
  'order_rejected',
  'price_change',
] as const;
export type OperationType = (typeof OPERATION_TYPES)[number];

export const OPERATION_SOURCES = ['player', 'automation', 'simulation', 'system'] as const;
export type OperationSource = (typeof OPERATION_SOURCES)[number];

export const EXPENSE_KINDS = ['rent', 'salary', 'delivery'] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];

export interface OperationLine {
  productId: ProductId;
  /** Units the line is about (sold, bought, wanted but missing, refused to order). Unsigned. */
  qty: number;
  /** Signed change of units on hand. Zero for missed sales, rejected orders and price changes. */
  qtyDelta: number;
  /** Price per unit relevant to the operation (sale price, supplier cost, new shelf price). */
  unitPrice: Kopecks;
  /** qty × unitPrice, unsigned: the money figure of the line. For a transfer: value moved. */
  amount: Kopecks;
  /** Signed change of inventory value (purchase cost of units). For a sale: −COGS. */
  costDelta: Kopecks;
}

/** An operation as produced by the domain, before it gets an id from the database. */
export interface OperationDraft {
  day: number;
  storeId: StoreId;
  type: OperationType;
  source: OperationSource;
  ruleId: number | null;
  /** Signed change of the store's cash. */
  cashDelta: Kopecks;
  /** Signed change of the owner's personal wallet. */
  ownerDelta: Kopecks;
  /** Only for expenses. */
  expenseKind: ExpenseKind | null;
  /** The other store of a transfer. */
  linkedStoreId: StoreId | null;
  note: string;
  lines: OperationLine[];
}

export interface CommandContext {
  day: number;
  source: OperationSource;
  ruleId?: number | null;
}

export interface ItemQty {
  productId: ProductId;
  qty: number;
}

export type Command =
  | { type: 'capital'; storeId: StoreId; amount: Kopecks }
  | { type: 'purchase'; storeId: StoreId; items: ItemQty[]; deliveryFee: Kopecks; note?: string }
  | { type: 'sale'; storeId: StoreId; items: ItemQty[] }
  | { type: 'sale_missed'; storeId: StoreId; productId: ProductId; qty: number; note?: string }
  | { type: 'expense'; storeId: StoreId; kind: ExpenseKind; amount: Kopecks; note?: string }
  | { type: 'withdrawal'; storeId: StoreId; amount: Kopecks }
  | { type: 'deposit'; storeId: StoreId; amount: Kopecks }
  | {
      type: 'transfer';
      fromStoreId: StoreId;
      toStoreId: StoreId;
      items: ItemQty[];
      /** Money moved along with (or instead of) goods, kopecks. */
      cash?: Kopecks;
      note?: string;
    }
  | { type: 'upgrade'; storeId: StoreId; cost: Kopecks; note: string }
  | { type: 'order_rejected'; storeId: StoreId; items: ItemQty[]; reason: string }
  | { type: 'price_change'; storeId: StoreId; productId: ProductId; price: Kopecks };

/** A player's automation rule: "if stock of X in store Y < threshold, order Z units". */
export interface AutomationRule {
  id: number;
  storeId: StoreId;
  productId: ProductId;
  threshold: number;
  orderQty: number;
  /** Optional cap: never spend more than this percentage of the store's cash on one order. */
  maxCashPct: number | null;
  enabled: boolean;
  /**
   * Adaptive rules take the threshold and order size from the demand forecast
   * (see adaptation.ts); `threshold` and `orderQty` are then only the fallback.
   */
  adaptive: boolean;
}
