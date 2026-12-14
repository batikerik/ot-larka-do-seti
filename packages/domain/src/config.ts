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
  },
  {
    sku: 'bread',
    name: 'Хлеб',
    icon: 'Wheat',
    unitCost: rubles(35),
    price: rubles(55),
    stage: 'stall',
  },
  {
    sku: 'milk',
    name: 'Молоко 1 л',
    icon: 'Milk',
    unitCost: rubles(70),
    price: rubles(105),
    stage: 'stall',
  },
  {
    sku: 'chips',
    name: 'Чипсы',
    icon: 'Popcorn',
    unitCost: rubles(90),
    price: rubles(150),
    stage: 'stall',
  },
  {
    sku: 'gum',
    name: 'Жвачка',
    icon: 'Candy',
    unitCost: rubles(30),
    price: rubles(55),
    stage: 'stall',
  },
  {
    sku: 'coffee',
    name: 'Кофе с собой',
    icon: 'Coffee',
    unitCost: rubles(60),
    price: rubles(120),
    stage: 'stall',
  },
  {
    sku: 'apples',
    name: 'Яблоки 1 кг',
    icon: 'Apple',
    unitCost: rubles(80),
    price: rubles(130),
    stage: 'shop',
  },
  {
    sku: 'cheese',
    name: 'Сыр 200 г',
    icon: 'Pizza',
    unitCost: rubles(150),
    price: rubles(230),
    stage: 'shop',
  },
  {
    sku: 'juice',
    name: 'Сок 1 л',
    icon: 'CupSoda',
    unitCost: rubles(85),
    price: rubles(140),
    stage: 'shop',
  },
  {
    sku: 'pasta',
    name: 'Макароны',
    icon: 'Soup',
    unitCost: rubles(55),
    price: rubles(90),
    stage: 'shop',
  },
  {
    sku: 'chocolate',
    name: 'Шоколад',
    icon: 'Cookie',
    unitCost: rubles(75),
    price: rubles(125),
    stage: 'shop',
  },
  {
    sku: 'tea',
    name: 'Чай',
    icon: 'Leaf',
    unitCost: rubles(110),
    price: rubles(180),
    stage: 'shop',
  },
];

/** Starting conditions of a new game. Tuned further when simulation and stages land. */
export const START = {
  capital: rubles(20_000),
  storeName: 'Ларёк у остановки',
  capacity: 200,
  deliveryFee: rubles(300),
} as const;
