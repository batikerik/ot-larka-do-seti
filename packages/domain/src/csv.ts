import type { OperationView } from './api-types.ts';
import { EXPENSE_LABELS, OPERATION_LABELS, SOURCE_LABELS } from './labels.ts';
import type { Kopecks } from './money.ts';

/**
 * The journal as CSV for a spreadsheet: one row per goods line of an operation (an operation
 * without goods takes one row). Cash and wallet columns are filled only on an operation's first
 * row, so the column sums equal the journal totals. Layout for Excel in a Russian locale:
 * `;` between fields, decimal comma, CRLF line ends.
 */
export const CSV_HEADER = [
  '№ операции',
  'День',
  'Точка',
  'Тип',
  'Вид расхода',
  'Источник',
  'Правило',
  'Заметка',
  'Товар',
  'Количество, шт.',
  'Изменение остатка, шт.',
  'Остаток после, шт.',
  'Цена за шт., ₽',
  'Сумма строки, ₽',
  'Изменение кассы, ₽',
  'Касса после, ₽',
  'Изменение кошелька владельца, ₽',
  'Кошелёк владельца после, ₽',
] as const;

/** Kopecks → "1234,50" / "-45,00": exact, no float, no thousands separator. */
export function csvMoney(value: Kopecks): string {
  const abs = Math.abs(value);
  const kop = String(abs % 100).padStart(2, '0');
  return `${value < 0 ? '-' : ''}${Math.floor(abs / 100)},${kop}`;
}

/** Quotes a field when it holds the separator, a quote or a line break. */
export function csvField(value: string | number | null): string {
  const s = value === null ? '' : String(value);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Text a player typed (a store name) could start with "=" and run as a formula in a
 * spreadsheet: such text gets a leading apostrophe, which spreadsheets show as plain text.
 */
export function csvText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function operationCsvRows(op: OperationView): string[] {
  const head = [
    op.id,
    op.day,
    csvText(op.storeName),
    OPERATION_LABELS[op.type],
    op.expenseKind ? EXPENSE_LABELS[op.expenseKind] : '',
    SOURCE_LABELS[op.source],
    op.ruleId ?? '',
    csvText(op.note),
  ];
  const money = [
    csvMoney(op.cashDelta),
    csvMoney(op.cashAfter),
    csvMoney(op.ownerDelta),
    csvMoney(op.ownerAfter),
  ];
  const lines = op.lines.length ? op.lines : [null];
  return lines.map((l, i) =>
    [
      ...head,
      ...(l
        ? [
            csvText(l.productName),
            l.qty,
            l.qtyDelta,
            l.qtyAfter,
            csvMoney(l.unitPrice),
            csvMoney(l.amount),
          ]
        : ['', '', '', '', '', '']),
      ...(i === 0 ? money : ['', '', '', '']),
    ]
      .map(csvField)
      .join(';'),
  );
}

export const csvHeaderRow = () => CSV_HEADER.map(csvField).join(';');
