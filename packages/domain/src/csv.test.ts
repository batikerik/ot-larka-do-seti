import { describe, expect, it } from 'vitest';
import type { OperationView } from './api-types.ts';
import { CSV_HEADER, csvField, csvMoney, csvText, operationCsvRows } from './csv.ts';

describe('csv', () => {
  it('writes kopecks exactly, with a decimal comma', () => {
    expect(csvMoney(0)).toBe('0,00');
    expect(csvMoney(4500)).toBe('45,00');
    expect(csvMoney(-123_405)).toBe('-1234,05');
    expect(csvMoney(7)).toBe('0,07');
  });

  it('quotes only fields that need it', () => {
    expect(csvField('Вода 0,5 л')).toBe('Вода 0,5 л');
    expect(csvField('a;b')).toBe('"a;b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('two\nlines')).toBe('"two\nlines"');
    expect(csvField(null)).toBe('');
  });

  it('keeps typed text from running as a spreadsheet formula', () => {
    expect(csvText('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(csvText('+1')).toBe(`'+1`);
    expect(csvText('@SUM')).toBe(`'@SUM`);
    expect(csvText('Магазин у парка')).toBe('Магазин у парка');
  });

  const op: OperationView = {
    id: 7,
    day: 3,
    storeId: 1,
    storeName: 'Ларёк',
    type: 'expense',
    source: 'simulation',
    ruleId: null,
    cashDelta: -50_000,
    cashAfter: 150_000,
    cashBefore: 200_000,
    ownerDelta: 0,
    ownerAfter: 0,
    expenseKind: 'rent',
    linkedStoreId: null,
    note: 'Аренда',
    createdAt: '2026-12-15T00:00:00.000Z',
    lines: [],
  };

  it('gives an operation without goods one full row', () => {
    const rows = operationCsvRows(op);
    expect(rows).toHaveLength(1);
    const cells = rows[0]!.split(';');
    expect(cells).toHaveLength(CSV_HEADER.length);
    expect(cells.slice(0, 8)).toEqual([
      '7',
      '3',
      'Ларёк',
      'Расход',
      'Аренда',
      'Симуляция',
      '',
      'Аренда',
    ]);
    expect(cells.slice(-4)).toEqual(['-500,00', '1500,00', '0,00', '0,00']);
  });
});
