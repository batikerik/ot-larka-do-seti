import { describe, expect, it } from 'vitest';
import {
  ADAPTATION,
  adaptDay,
  adaptiveOrder,
  estimateOf,
  ewma,
  servable,
  type AdaptationState,
  type DemandObservation,
} from './adaptation.ts';
import { runAutomation } from './automation.ts';
import {
  baselineCustomers,
  expectedCustomers,
  localTaste,
  simulateDay,
  type DayParams,
} from './simulation.ts';
import { BREAD, COFFEE, WATER, emptyGame, run } from './test-fixtures.ts';
import type { AutomationRule, GameState } from './types.ts';

const obs = (over: Partial<DemandObservation> = {}): DemandObservation => ({
  storeId: 1,
  productId: WATER,
  price: 5000,
  baseline: 10,
  sold: 10,
  missedStockout: 0,
  missedQueue: 0,
  ...over,
});

const params = (day: number, adaptation: AdaptationState): DayParams => ({
  day,
  seed: 42,
  deliveryFee: 30_000,
  stores: {
    1: { name: 'Ларёк', rent: 0, salary: 0, serviceCapacity: 45 },
    2: { name: 'Магазин', rent: 0, salary: 0, serviceCapacity: 200, traffic: 1.7 },
  },
  demand: {
    [WATER]: { baseDemand: 14, refPrice: 5000, elasticity: 1.5 },
    [BREAD]: { baseDemand: 12, refPrice: 4500, elasticity: 1.2 },
    [COFFEE]: { baseDemand: 10, refPrice: 12_000, elasticity: 1.5 },
  },
  rules: [],
  adaptation,
});

/** Runs `days` days carrying the adaptation state; returns the coefficient after every day. */
function learn(state: GameState, fromDay: number, days: number, start: AdaptationState = {}) {
  let adaptation = start;
  const history: AdaptationState[] = [];
  for (let day = fromDay; day < fromDay + days; day += 1) {
    const r = simulateDay(state, params(day, adaptation));
    state = r.state;
    adaptation = r.adaptation.state;
    history.push(adaptation);
  }
  return { state, adaptation, history };
}

const meanCoef = (history: AdaptationState[], storeId: number, productId: number) =>
  history.reduce((s, a) => s + estimateOf(a, storeId, productId).coef, 0) / history.length;

describe('EWMA step', () => {
  it('moves alpha of the way towards the evidence', () => {
    expect(ewma(1, 2)).toBeCloseTo(1.3);
    expect(ewma(1, 0, 0.5)).toBeCloseTo(0.5);
  });

  it('starts from the catalog (coef 1) and records the data behind each update', () => {
    const r = adaptDay({}, 3, [obs({ sold: 12, missedStockout: 2, missedQueue: 1 })]);
    expect(r.steps).toEqual([
      expect.objectContaining({
        day: 3,
        actual: 15,
        forecast: 10,
        ratio: 1.5,
        coefBefore: 1,
        coefAfter: 1 + ADAPTATION.alpha * 0.5,
      }),
    ]);
    expect(estimateOf(r.state, 1, WATER)).toEqual({ coef: 1.15, days: 1 });
  });

  it('is pure: the input state is not changed', () => {
    const start: AdaptationState = { 1: { [WATER]: { coef: 1.2, days: 4 } } };
    const copy = structuredClone(start);
    adaptDay(start, 5, [obs({ sold: 0 })]);
    expect(start).toEqual(copy);
  });

  it('stays within bounds: one crazy day or an empty week cannot break the model', () => {
    let state: AdaptationState = {};
    state = adaptDay(state, 1, [obs({ sold: 500 })]).state;
    expect(estimateOf(state, 1, WATER).coef).toBe(ADAPTATION.maxCoef);
    for (let day = 2; day < 10; day += 1) state = adaptDay(state, day, [obs({ sold: 0 })]).state;
    expect(estimateOf(state, 1, WATER).coef).toBe(ADAPTATION.minCoef);
  });

  it('skips products the catalog expects nothing of', () => {
    expect(adaptDay({}, 1, [obs({ baseline: 0 })]).steps).toEqual([]);
  });
});

describe('forecast learns the hidden local taste from simulated days', () => {
  const tastes = [1, 2].flatMap((storeId) =>
    [WATER, BREAD, COFFEE].map((productId) => ({
      storeId,
      productId,
      taste: localTaste(42, storeId, productId),
    })),
  );

  it('the seed gives tastes far enough from 1 to make the test meaningful', () => {
    expect(Math.max(...tastes.map((t) => Math.abs(t.taste - 1)))).toBeGreaterThan(0.2);
  });

  it('converges to the true mean of the simulation (expectedCustomers)', () => {
    // Empty shelves on purpose: missed demand counts as much as sales, so the model sees
    // the real demand even when nothing could be sold.
    const { history } = learn(emptyGame(), 1, 140);
    const settled = history.slice(40);
    for (const { storeId, productId, taste } of tastes) {
      const coef = meanCoef(settled, storeId, productId);
      expect(coef, `store ${storeId} product ${productId}`).toBeGreaterThan(taste * 0.92);
      expect(coef, `store ${storeId} product ${productId}`).toBeLessThan(taste * 1.08);
      // Forecast = coef × baseline; the truth = taste × baseline.
      const p = params(141, {});
      const truth = expectedCustomers(p, storeId, productId, 5000, 141);
      const forecast = coef * baselineCustomers(p, storeId, productId, 5000, 141);
      expect(forecast / truth).toBeGreaterThan(0.92);
      expect(forecast / truth).toBeLessThan(1.08);
    }
  });

  it('a price change does not fool it: the baseline accounts for elasticity', () => {
    const first = learn(emptyGame(), 1, 60);
    const pricier = run(first.state, [
      { type: 'price_change', storeId: 1, productId: WATER, price: 6500 },
    ]).state;
    const after = learn(pricier, 61, 100, first.adaptation);
    const coef = meanCoef(after.history.slice(30), 1, WATER);
    const taste = localTaste(42, 1, WATER);
    expect(coef).toBeGreaterThan(taste * 0.9);
    expect(coef).toBeLessThan(taste * 1.1);
  });

  it('is deterministic for the same seed', () => {
    expect(learn(emptyGame(), 1, 20).adaptation).toEqual(learn(emptyGame(), 1, 20).adaptation);
  });
});

describe('adaptive automation rules', () => {
  const rule = (over: Partial<AutomationRule> = {}): AutomationRule => ({
    id: 1,
    storeId: 1,
    productId: WATER,
    threshold: 5,
    orderQty: 10,
    maxCashPct: null,
    enabled: true,
    adaptive: true,
    ...over,
  });
  const rich = run(emptyGame(), [
    { type: 'capital', storeId: 1, amount: 1_000_000 },
    { type: 'purchase', storeId: 1, items: [{ productId: WATER, qty: 8 }], deliveryFee: 0 },
  ]).state;

  it('derive the reorder point and size from the forecast', () => {
    expect(adaptiveOrder(10)).toEqual({ threshold: 13, orderQty: 25 });
    expect(adaptiveOrder(0)).toEqual({ threshold: 1, orderQty: 1 });
  });

  it('order by the forecast and say so in the journal', () => {
    // Stock 8 is above the manual threshold 5 but below the forecast's 13.
    const r = runAutomation(rich, [rule()], 1, 300, {}, { 1: { [WATER]: 10 } });
    expect(r.outcomes).toEqual([
      expect.objectContaining({
        status: 'ordered',
        threshold: 13,
        requested: 25,
        ordered: 25,
        forecast: 10,
      }),
    ]);
    expect(r.operations[0]!.note).toContain('адаптивного порога 13 (прогноз 10 шт./день)');
  });

  it('a manual rule ignores the forecast; an adaptive one without a forecast uses its numbers', () => {
    const forecasts = { 1: { [WATER]: 10 } };
    expect(
      runAutomation(rich, [rule({ adaptive: false })], 1, 300, {}, forecasts).outcomes,
    ).toEqual([]);
    expect(runAutomation(rich, [rule({ threshold: 9 })], 1, 300).outcomes).toEqual([
      expect.objectContaining({ threshold: 9, requested: 10, forecast: null }),
    ]);
  });

  it('in a simulated day the rule uses tomorrow’s forecast from the updated estimate', () => {
    const start: AdaptationState = { 1: { [WATER]: { coef: 1.5, days: 10 } } };
    const p = { ...params(1, start), rules: [rule()] };
    const r = simulateDay(rich, p);
    const coef = estimateOf(r.adaptation.state, 1, WATER).coef;
    const expected = coef * baselineCustomers(p, 1, WATER, 5000, 2) * 1.25;
    const outcome = r.stores[0]!.automation[0]!;
    expect(outcome.forecast).toBeCloseTo(expected);
    expect(outcome.threshold).toBe(adaptiveOrder(expected).threshold);
  });
});

describe('servable', () => {
  it('keeps forecasts that fit what the store can serve', () => {
    const f = { 1: 10, 2: 20 };
    expect(servable(f, 30)).toBe(f);
    expect(servable(f, 100)).toBe(f);
  });

  it('scales every product by the same share when demand exceeds the capacity', () => {
    const s = servable({ 1: 30, 2: 10 }, 20);
    expect(s[1]).toBeCloseTo(15);
    expect(s[2]).toBeCloseTo(5);
  });
});
