import type { ExpenseKind, OperationSource, OperationType } from './types.ts';

/** Player-facing names, shared by the UI and the CSV export. */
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

export const EXPENSE_LABELS: Record<ExpenseKind, string> = {
  rent: 'Аренда',
  salary: 'Зарплата',
  delivery: 'Доставка',
};
