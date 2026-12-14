import type { Kopecks } from './money.ts';
import type { ExpenseKind, OperationDraft } from './types.ts';

export type ReportEntry = Pick<
  OperationDraft,
  'type' | 'cashDelta' | 'ownerDelta' | 'expenseKind' | 'lines'
>;

export interface PeriodReport {
  /**
   * Profit and loss (accrual view). Purchases are not an expense here: goods turn into
   * cost of goods sold (COGS) only when sold, at their moving-average purchase cost.
   */
  pnl: {
    revenue: Kopecks;
    cogs: Kopecks;
    grossProfit: Kopecks;
    expenses: Record<ExpenseKind, Kopecks>;
    expensesTotal: Kopecks;
    profit: Kopecks;
  };
  /**
   * Movement of the store's cash. Every operation type falls into exactly one bucket,
   * so `net` always equals the sum of cash deltas of the operations in the period.
   */
  cashFlow: {
    capital: Kopecks;
    sales: Kopecks;
    purchases: Kopecks;
    expenses: Kopecks;
    upgrades: Kopecks;
    withdrawals: Kopecks;
    deposits: Kopecks;
    /** Money moved between stores of the chain; zero for the chain as a whole. */
    transfers: Kopecks;
    net: Kopecks;
  };
  /** The owner's personal money: never part of revenue, expenses or profit. */
  owner: { withdrawn: Kopecks; deposited: Kopecks; net: Kopecks };
  counts: {
    operations: number;
    sales: number;
    unitsSold: number;
    missedUnits: number;
    rejectedOrders: number;
  };
}

/** Builds the report for whatever operations are passed in (already filtered by period/store). */
export function buildReport(ops: Iterable<ReportEntry>): PeriodReport {
  const expenses: Record<ExpenseKind, Kopecks> = { rent: 0, salary: 0, delivery: 0 };
  const cf = {
    capital: 0,
    sales: 0,
    purchases: 0,
    expenses: 0,
    upgrades: 0,
    withdrawals: 0,
    deposits: 0,
    transfers: 0,
  };
  const owner = { withdrawn: 0, deposited: 0 };
  const counts = { operations: 0, sales: 0, unitsSold: 0, missedUnits: 0, rejectedOrders: 0 };
  let revenue = 0;
  let cogs = 0;

  for (const op of ops) {
    counts.operations += 1;
    switch (op.type) {
      case 'sale':
        counts.sales += 1;
        revenue += op.cashDelta;
        cf.sales += op.cashDelta;
        for (const l of op.lines) {
          cogs -= l.costDelta;
          counts.unitsSold += l.qty;
        }
        break;
      case 'sale_missed':
        for (const l of op.lines) counts.missedUnits += l.qty;
        break;
      case 'purchase':
        cf.purchases += op.cashDelta;
        break;
      case 'expense':
        if (op.expenseKind) expenses[op.expenseKind] -= op.cashDelta;
        cf.expenses += op.cashDelta;
        break;
      case 'upgrade':
        cf.upgrades += op.cashDelta;
        break;
      case 'capital':
        cf.capital += op.cashDelta;
        break;
      case 'withdrawal':
        cf.withdrawals += op.cashDelta;
        owner.withdrawn += op.ownerDelta;
        break;
      case 'deposit':
        cf.deposits += op.cashDelta;
        owner.deposited -= op.ownerDelta;
        break;
      case 'order_rejected':
        counts.rejectedOrders += 1;
        break;
      case 'transfer':
        cf.transfers += op.cashDelta;
        break;
      case 'price_change':
        break;
    }
  }

  const expensesTotal = expenses.rent + expenses.salary + expenses.delivery;
  const grossProfit = revenue - cogs;
  return {
    pnl: {
      revenue,
      cogs,
      grossProfit,
      expenses,
      expensesTotal,
      profit: grossProfit - expensesTotal,
    },
    cashFlow: {
      ...cf,
      net:
        cf.capital +
        cf.sales +
        cf.purchases +
        cf.expenses +
        cf.upgrades +
        cf.withdrawals +
        cf.deposits +
        cf.transfers,
    },
    owner: { ...owner, net: owner.withdrawn - owner.deposited },
    counts,
  };
}
