/**
 * Shapes of API responses, shared by the server and the web client.
 * All money fields are integer kopecks.
 */
import type { Stage } from './config.ts';
import type { ReconciliationScope } from './ledger.ts';
import type { PeriodReport } from './reports.ts';
import type { ExpenseKind, OperationSource, OperationType } from './types.ts';

export interface StoreView {
  id: number;
  name: string;
  openedDay: number;
  cash: number;
  capacity: number;
  unitsOnHand: number;
}

export interface ProductView {
  id: number;
  sku: string;
  name: string;
  icon: string;
  unitCost: number;
  stage: Stage;
}

export interface GameView {
  seed: number;
  day: number;
  stage: Stage;
  stageLabel: string;
  ownerWallet: number;
  deliveryFee: number;
  stores: StoreView[];
  products: ProductView[];
}

export interface StockRow {
  productId: number;
  name: string;
  icon: string;
  qty: number;
  /** Total purchase cost of units on hand. */
  value: number;
  /** Moving-average purchase cost per unit, rounded; null when out of stock. */
  avgCost: number | null;
  price: number;
  unitCost: number;
}

export interface OperationLineView {
  productId: number;
  productName: string;
  qty: number;
  qtyDelta: number;
  qtyBefore: number;
  qtyAfter: number;
  unitPrice: number;
  amount: number;
  costDelta: number;
}

export interface OperationView {
  id: number;
  day: number;
  storeId: number;
  storeName: string;
  type: OperationType;
  source: OperationSource;
  ruleId: number | null;
  cashDelta: number;
  cashBefore: number;
  cashAfter: number;
  ownerDelta: number;
  ownerAfter: number;
  expenseKind: ExpenseKind | null;
  linkedStoreId: number | null;
  note: string;
  createdAt: string;
  lines: OperationLineView[];
}

export interface OperationsPage {
  rows: OperationView[];
  /** Totals over ALL rows matching the filter, not only this page. */
  totals: {
    count: number;
    cashDelta: number;
    ownerDelta: number;
    /** Sum of stock changes of the filtered product; null without a product filter. */
    qtyDelta: number | null;
  };
}

export interface CommandResponse {
  operations: OperationView[];
  game: GameView;
}

export interface ReportResponse extends PeriodReport {
  filter: { storeId: number | null; dayFrom: number | null; dayTo: number | null };
}

export interface ReconciliationRowView {
  scope: ReconciliationScope;
  storeId: number | null;
  storeName: string | null;
  productId: number | null;
  productName: string | null;
  journal: number;
  current: number;
  ok: boolean;
}

export interface ReconciliationResponse {
  ok: boolean;
  mismatches: number;
  operationsChecked: number;
  rows: ReconciliationRowView[];
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}
