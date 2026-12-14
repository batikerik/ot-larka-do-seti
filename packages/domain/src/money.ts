/**
 * Money is always an integer number of kopecks (1 ₽ = 100 kopecks).
 * Floats never touch balances: every helper here takes and returns integers.
 */
export type Kopecks = number;

export const KOPECKS_PER_RUBLE = 100;

export function rubles(amount: number): Kopecks {
  const kopecks = Math.round(amount * KOPECKS_PER_RUBLE);
  assertKopecks(kopecks);
  return kopecks;
}

export function assertKopecks(value: number): asserts value is Kopecks {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Money must be a safe integer of kopecks, got ${value}`);
  }
}

const formatter = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** 123456 -> "1 234,56 ₽"; whole rubles are shown without decimals. */
export function formatMoney(value: Kopecks, opts: { sign?: boolean } = {}): string {
  assertKopecks(value);
  const abs = formatter.format(Math.abs(value) / KOPECKS_PER_RUBLE);
  const sign = value < 0 ? '−' : opts.sign && value > 0 ? '+' : '';
  return `${sign}${abs} ₽`;
}
