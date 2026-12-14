import { describe, expect, it } from 'vitest';
import { formatMoney, rubles } from './money.ts';

describe('money', () => {
  it('converts rubles to integer kopecks without float drift', () => {
    expect(rubles(0.1) + rubles(0.2)).toBe(rubles(0.3));
    expect(rubles(19.99)).toBe(1999);
  });

  it('rejects non-integer kopecks', () => {
    expect(() => formatMoney(1.5)).toThrow(RangeError);
  });

  it('formats with sign and non-breaking group separator', () => {
    expect(formatMoney(123456).replace(/\s/g, ' ')).toBe('1 234,56 ₽');
    expect(formatMoney(-500)).toBe('−5 ₽');
    expect(formatMoney(500, { sign: true })).toBe('+5 ₽');
  });
});
