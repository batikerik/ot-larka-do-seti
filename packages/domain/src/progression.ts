import { rubles, type Kopecks } from './money.ts';
import type { Stage } from './config.ts';

/**
 * Stages of the game and what it takes to move on. Numbers are tuned so that a player who
 * keeps the shelves stocked reaches the shop in ~10 game days and the chain in ~25–35
 * (checked by a test that plays the game with a simple strategy).
 */

/** What progress is measured by; computed from the journal. */
export interface ProgressMetrics {
  /** Cash + stock at purchase cost, all stores. */
  capital: Kopecks;
  unitsSold: number;
  /** Closed days whose profit was ≥ 0. */
  daysWithoutLoss: number;
  /** Profit of the last 7 closed days, all stores. */
  profitLast7: Kopecks;
}

export interface Requirement {
  id: keyof ProgressMetrics;
  label: string;
  /** Formats current/target for display: money or plain number. */
  kind: 'money' | 'count';
  target: number;
}

export interface StageStep {
  from: Stage;
  to: Stage;
  /** Paid from the store's cash when the step is taken. */
  cost: Kopecks;
  requirements: Requirement[];
  unlocks: string[];
  why: string;
}

export const STAGE_STEPS: StageStep[] = [
  {
    from: 'stall',
    to: 'shop',
    cost: rubles(10_000),
    requirements: [
      {
        id: 'capital',
        label: 'Капитал (касса + товар по закупке)',
        kind: 'money',
        target: rubles(30_000),
      },
      { id: 'unitsSold', label: 'Продано товаров', kind: 'count', target: 250 },
      { id: 'daysWithoutLoss', label: 'Дней без убытка', kind: 'count', target: 5 },
    ],
    unlocks: [
      'Ещё 6 товаров: фрукты, сыр, сок, макароны, шоколад, чай',
      'Склад на 800 шт. вместо 200',
      'Правила автозаказа',
      'Покупателей заходит в 1,7 раза больше, чем в ларёк',
      'Наём кассира: +120 обслуженных покупателей в день за 900 ₽ в день',
      'Аренда растёт до 1 200 ₽ в день',
    ],
    why: 'Ларёк упирается в маленький склад и одного продавца: часть покупателей уходит.',
  },
  {
    from: 'shop',
    to: 'chain',
    cost: 0,
    requirements: [
      {
        id: 'capital',
        label: 'Капитал (касса + товар по закупке)',
        kind: 'money',
        target: rubles(60_000),
      },
      {
        id: 'profitLast7',
        label: 'Прибыль за последние 7 дней',
        kind: 'money',
        target: rubles(8_000),
      },
    ],
    unlocks: [
      'Новые точки: у каждой свои касса, склад, остатки и история',
      'Перемещение товара и денег между точками',
      'Сводная панель по сети',
    ],
    why: 'Один магазин ограничен своим районом: новые точки — новые покупатели со своим спросом.',
  },
];

/** Opening a store of the chain. */
export const NEW_STORE = {
  fee: rubles(25_000),
  /** Rent for the first days plus the first deliveries, so the new store can get going. */
  minStartCash: rubles(15_000),
  maxStores: 4,
} as const;

export interface RequirementStatus extends Requirement {
  current: number;
  met: boolean;
}

export interface StageProgress {
  stage: Stage;
  next:
    | (Omit<StageStep, 'requirements'> & { requirements: RequirementStatus[]; ready: boolean })
    | null;
}

export function evaluateProgress(stage: Stage, metrics: ProgressMetrics): StageProgress {
  const step = STAGE_STEPS.find((s) => s.from === stage);
  if (!step) return { stage, next: null };
  const requirements = step.requirements.map((r) => ({
    ...r,
    current: metrics[r.id],
    met: metrics[r.id] >= r.target,
  }));
  return { stage, next: { ...step, requirements, ready: requirements.every((r) => r.met) } };
}

const ORDER: Stage[] = ['stall', 'shop', 'chain'];
export const stageAtLeast = (stage: Stage, min: Stage) =>
  ORDER.indexOf(stage) >= ORDER.indexOf(min);
