/**
 * Shapes of API responses, shared by the server and the web client.
 * All money fields are integer kopecks.
 */
import type { Stage, StoreLevel } from './config.ts';
import type { ReconciliationScope } from './ledger.ts';
import type { ADAPTATION } from './adaptation.ts';
import type { StoreDaySummary } from './simulation.ts';
import type { NEW_STORE, ProgressMetrics, StageProgress } from './progression.ts';
import type { PeriodReport } from './reports.ts';
import type { ExpenseKind, OperationSource, OperationType } from './types.ts';

export interface StoreView {
  id: number;
  name: string;
  openedDay: number;
  cash: number;
  capacity: number;
  unitsOnHand: number;
  level: StoreLevel;
  levelLabel: string;
  hasCashier: boolean;
  rent: number;
  salary: number;
  /** Rent + salary charged every morning. */
  dailyCosts: number;
  /** Customers that can be served per day. */
  serviceCapacity: number;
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

export interface DayStoreReport extends StoreDaySummary {
  storeName: string;
  automation: (StoreDaySummary['automation'][number] & { productName: string })[];
}

/** Result of one simulated day; also stored in the day log. */
export interface DayReport {
  day: number;
  operations: number;
  stores: DayStoreReport[];
}

export interface RunDaysResponse {
  /** Reports of the days actually simulated, oldest first. */
  reports: DayReport[];
  /** Why the run stopped early (e.g. a store could not pay rent); null if all days ran. */
  stoppedBy: ApiErrorBody['error'] | null;
  game: GameView;
}

export interface RuleView {
  id: number;
  storeId: number;
  storeName: string;
  productId: number;
  productName: string;
  productIcon: string;
  threshold: number;
  orderQty: number;
  maxCashPct: number | null;
  enabled: boolean;
  adaptive: boolean;
  /**
   * What an adaptive rule will use on the next simulated day: the forecast's reorder point and
   * order size. Null for a manual rule.
   */
  effective: {
    threshold: number;
    orderQty: number;
    /** Units per day the rule orders for: the forecast limited to what the store can serve. */
    forecast: number;
  } | null;
  createdDay: number;
  /** Current stock of the product in the store. */
  currentQty: number;
  stats: { triggers: number; unitsOrdered: number; rejected: number; lastDay: number | null };
  /** Latest operations the rule produced (orders and refusals), newest first. */
  recent: OperationView[];
}

export interface NetworkStoreRow {
  storeId: number;
  name: string;
  levelLabel: string;
  hasCashier: boolean;
  cash: number;
  /** Stock at purchase cost. */
  stockValue: number;
  unitsOnHand: number;
  capacity: number;
  /** For the last 7 closed days. */
  revenue: number;
  profit: number;
  unitsSold: number;
  missedUnits: number;
}

export interface ProgressResponse {
  metrics: ProgressMetrics;
  progress: StageProgress;
  network: NetworkStoreRow[];
  newStore: typeof NEW_STORE & {
    /** Why a new store cannot be opened now; null when it can. */
    blockedBy: string | null;
  };
}

/** One day of the demand model for one product: what it predicted, saw and learned. */
export interface AdaptationPoint {
  day: number;
  productId: number;
  price: number;
  /** Units the catalog expects (no local taste). */
  baseline: number;
  /** Units the model predicted before the day: coefBefore × baseline. */
  forecast: number;
  /** Units customers asked for: sold + missed. */
  actual: number;
  sold: number;
  missedStockout: number;
  missedQueue: number;
  coefBefore: number;
  coefAfter: number;
}

export interface ForecastRow {
  productId: number;
  name: string;
  icon: string;
  price: number;
  qty: number;
  /** Tomorrow (the next simulated day), units. */
  baseline: number;
  /** Demand forecast: everything customers are expected to ask for. */
  forecast: number;
  /**
   * The part of the forecast the store can serve: when all products together exceed the
   * service capacity, the queue takes the rest. Adaptive rules order for this.
   */
  sellable: number;
  coef: number;
  /** Days of data since the start or the last reset. */
  days: number;
  /** Reorder point and order size derived from the sellable forecast. */
  recommended: { threshold: number; orderQty: number };
  /** The first rule for this product in this store, if any. */
  rule: {
    id: number;
    adaptive: boolean;
    enabled: boolean;
    threshold: number;
    orderQty: number;
  } | null;
  /** The latest update of the estimate; null before the first simulated day. */
  last: AdaptationPoint | null;
}

export interface AdaptationResponse {
  storeId: number;
  /** The next day to simulate: the forecast is for this day. */
  day: number;
  settings: typeof ADAPTATION & { unitsPerCustomer: number };
  /** Automation rules (and so applying the forecast) are available from the shop stage. */
  automationUnlocked: boolean;
  products: ForecastRow[];
  /** Oldest first. */
  history: AdaptationPoint[];
}
