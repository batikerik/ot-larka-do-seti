import {
  formatMoney,
  type OperationSource,
  type OperationType,
  type OperationView,
} from '@game/domain';

export { formatMoney };

/** "1 200,50" / "1200.5" / "1 200" → kopecks; null when not a valid positive amount. */
export function parseRubles(input: string): number | null {
  const cleaned = input.replace(/[\s\u00a0\u202f\u20bd]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [rub = '0', kop = ''] = cleaned.split('.');
  const value = Number(rub) * 100 + Number(kop.padEnd(2, '0'));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** Kopecks → editable rubles string without currency sign: 123450 → "1234,5". */
export function kopecksToInput(value: number): string {
  const rub = value / 100;
  return Number.isInteger(rub) ? String(rub) : rub.toFixed(2).replace('.', ',');
}

export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export const OPERATION_LABELS: Record<OperationType, string> = {
  capital: 'Стартовый капитал',
  purchase: 'Поставка',
  sale: 'Продажа',
  sale_missed: 'Упущенный спрос',
  expense: 'Расход',
  withdrawal: 'Вывод владельцу',
  deposit: 'Взнос владельца',
  transfer: 'Перемещение',
  upgrade: 'Расширение',
  order_rejected: 'Заказ отклонён',
  price_change: 'Смена цены',
};

export const SOURCE_LABELS: Record<OperationSource, string> = {
  player: 'Игрок',
  automation: 'Автоматизация',
  simulation: 'Симуляция',
  system: 'Игра',
};

export const EXPENSE_LABELS = { rent: 'Аренда', salary: 'Зарплата', delivery: 'Доставка' } as const;

/** Short human summary of the goods in an operation: "Вода ×3, Хлеб ×1". */
export function describeLines(op: Pick<OperationView, 'lines'>): string {
  return op.lines
    .filter((l) => l.qty > 0)
    .map((l) => `${l.productName} ×${l.qty}`)
    .join(', ');
}

export function signedQty(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0';
}

/** Units with one decimal at most: 18.43 → "18,4". */
export function formatUnits(n: number): string {
  return n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
}

/** Demand coefficient: 1.234 → "×1,23". */
export function formatCoef(n: number): string {
  return `×${n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
