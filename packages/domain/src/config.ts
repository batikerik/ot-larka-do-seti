import { rubles } from './money.ts';

export const STAGES = ['stall', 'shop', 'chain'] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  stall: 'Ларёк',
  shop: 'Магазин',
  chain: 'Торговая сеть',
};

export interface ProductSpec {
  sku: string;
  name: string;
  /** lucide-react icon name used by the UI. */
  icon: string;
  unitCost: number;
  /** Default shelf price for a new store. */
  price: number;
  /** The stage at which the product becomes available. */
  stage: Stage;
  /** Expected units wanted per day at the default price, before the store's local taste. */
  baseDemand: number;
  /** Price sensitivity: demand × (defaultPrice / price) ^ elasticity. */
  elasticity: number;
}

/** Supplier catalog. Prices are in kopecks. */
export const CATALOG: readonly ProductSpec[] = [
  {
    sku: 'water',
    name: 'Вода 0,5 л',
    icon: 'GlassWater',
    unitCost: rubles(25),
    price: rubles(45),
    stage: 'stall',
    baseDemand: 14,
    elasticity: 1.6,
  },
  {
    sku: 'bread',
    name: 'Хлеб',
    icon: 'Wheat',
    unitCost: rubles(35),
    price: rubles(55),
    stage: 'stall',
    baseDemand: 12,
    elasticity: 1.2,
  },
  {
    sku: 'milk',
    name: 'Молоко 1 л',
    icon: 'Milk',
    unitCost: rubles(70),
    price: rubles(105),
    stage: 'stall',
    baseDemand: 8,
    elasticity: 1.1,
  },
  {
    sku: 'chips',
    name: 'Чипсы',
    icon: 'Popcorn',
    unitCost: rubles(90),
    price: rubles(150),
    stage: 'stall',
    baseDemand: 7,
    elasticity: 1.8,
  },
  {
    sku: 'gum',
    name: 'Жвачка',
    icon: 'Candy',
    unitCost: rubles(30),
    price: rubles(55),
    stage: 'stall',
    baseDemand: 9,
    elasticity: 1.7,
  },
  {
    sku: 'coffee',
    name: 'Кофе с собой',
    icon: 'Coffee',
    unitCost: rubles(60),
    price: rubles(120),
    stage: 'stall',
    baseDemand: 10,
    elasticity: 1.5,
  },
  {
    sku: 'apples',
    name: 'Яблоки 1 кг',
    icon: 'Apple',
    unitCost: rubles(80),
    price: rubles(130),
    stage: 'shop',
    baseDemand: 9,
    elasticity: 1.3,
  },
  {
    sku: 'cheese',
    name: 'Сыр 200 г',
    icon: 'Pizza',
    unitCost: rubles(150),
    price: rubles(230),
    stage: 'shop',
    baseDemand: 6,
    elasticity: 1.4,
  },
  {
    sku: 'juice',
    name: 'Сок 1 л',
    icon: 'CupSoda',
    unitCost: rubles(85),
    price: rubles(140),
    stage: 'shop',
    baseDemand: 7,
    elasticity: 1.6,
  },
  {
    sku: 'pasta',
    name: 'Макароны',
    icon: 'Soup',
    unitCost: rubles(55),
    price: rubles(90),
    stage: 'shop',
    baseDemand: 8,
    elasticity: 1.0,
  },
  {
    sku: 'chocolate',
    name: 'Шоколад',
    icon: 'Cookie',
    unitCost: rubles(75),
    price: rubles(125),
    stage: 'shop',
    baseDemand: 8,
    elasticity: 1.9,
  },
  {
    sku: 'tea',
    name: 'Чай',
    icon: 'Leaf',
    unitCost: rubles(110),
    price: rubles(180),
    stage: 'shop',
    baseDemand: 5,
    elasticity: 1.2,
  },
];

/**
 * Economics of a store by its level. Rent is paid every morning; without a cashier the owner
 * serves customers alone, so only `serviceCapacity` customers a day get served — the rest leave.
 */
export interface StoreLevelSpec {
  label: string;
  rent: number;
  storage: number;
  serviceCapacity: number;
  /** A bigger store draws more people: multiplies every product's demand. */
  traffic: number;
}

export const STORE_LEVELS: Record<'stall' | 'shop', StoreLevelSpec> = {
  stall: { label: 'Ларёк', rent: rubles(500), storage: 200, serviceCapacity: 45, traffic: 1 },
  shop: { label: 'Магазин', rent: rubles(1_200), storage: 800, serviceCapacity: 90, traffic: 1.7 },
};

/** A hired cashier serves customers alongside the owner. */
export const CASHIER = { salary: rubles(900), extraCapacity: 120 } as const;

export type StoreLevel = keyof typeof STORE_LEVELS;

/** Daily costs and service capacity of a store; the single place these rules live. */
export function storeEconomics(level: StoreLevel, hasCashier: boolean) {
  const spec = STORE_LEVELS[level];
  const salary = hasCashier ? CASHIER.salary : 0;
  return {
    levelLabel: spec.label,
    rent: spec.rent,
    salary,
    dailyCosts: spec.rent + salary,
    serviceCapacity: spec.serviceCapacity + (hasCashier ? CASHIER.extraCapacity : 0),
    traffic: spec.traffic,
  };
}

/** Day 1 is a Monday; weekends are busier. */
export const WEEKDAY_FACTORS = [1, 0.95, 1, 1.05, 1.2, 1.35, 1.15] as const;
export const WEEKDAY_LABELS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'] as const;

/** Starting conditions of a new game. Tuned further when stages land. */
export const START = {
  capital: rubles(20_000),
  storeName: 'Ларёк у остановки',
  /** The same place after the upgrade. */
  shopName: 'Магазин у остановки',
  capacity: 200,
  deliveryFee: rubles(300),
} as const;
