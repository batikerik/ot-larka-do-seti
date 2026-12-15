import { describe, expect, it } from 'vitest';
import { kopecksToInput, parseRubles, plural, signedQty } from './format.ts';

describe('parseRubles', () => {
  it.each([
    ['1200', 120_000],
    ['1 200,50', 120_050],
    ['1200.5', 120_050],
    ['0,01', 1],
    ['1\u00a0000 ₽', 100_000], // pasted from a formatted amount
  ])('%s → %i kopecks', (input, expected) => {
    expect(parseRubles(input)).toBe(expected);
  });

  it.each(['', '0', '-5', '1,234', 'abc', '1e3'])('rejects %s', (input) => {
    expect(parseRubles(input)).toBeNull();
  });

  it('round-trips with kopecksToInput', () => {
    for (const k of [1, 50, 100, 123_45, 2_000_000]) expect(parseRubles(kopecksToInput(k))).toBe(k);
  });
});

describe('plural', () => {
  it('picks Russian plural forms', () => {
    const f = (n: number) => plural(n, 'операция', 'операции', 'операций');
    expect([1, 2, 5, 11, 21, 22, 25, 111].map(f)).toEqual([
      'операция',
      'операции',
      'операций',
      'операций',
      'операция',
      'операции',
      'операций',
      'операций',
    ]);
  });
});

it('formats signed quantities', () => {
  expect([3, -2, 0].map(signedQty)).toEqual(['+3', '−2', '0']);
});
