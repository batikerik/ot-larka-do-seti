import { z } from 'zod';
import { OPERATION_SOURCES, OPERATION_TYPES } from './types.ts';

/**
 * Request schemas shared by the API (validation) and the web client (types).
 * Money is always integer kopecks; quantities are positive integers.
 */
const id = z.number().int().positive();
const qty = z.number().int().positive().max(100_000);
const kopecks = z.number().int().positive().max(10_000_000_000);
const items = z
  .array(z.object({ productId: id, qty }))
  .min(1)
  .max(50);

/** Commands a player may send. `capital` and `upgrade` are issued by the game itself. */
export const playerCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('purchase'), storeId: id, items }),
  z.object({ type: z.literal('sale'), storeId: id, items }),
  z.object({ type: z.literal('withdrawal'), storeId: id, amount: kopecks }),
  z.object({ type: z.literal('deposit'), storeId: id, amount: kopecks }),
  z.object({
    type: z.literal('transfer'),
    fromStoreId: id,
    toStoreId: id,
    items: z
      .array(z.object({ productId: id, qty }))
      .max(50)
      .default([]),
    cash: kopecks.optional(),
  }),
  z.object({ type: z.literal('price_change'), storeId: id, productId: id, price: kopecks }),
]);
export type PlayerCommand = z.infer<typeof playerCommandSchema>;

const csvOf = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.enum(values)));

export const operationsQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  types: csvOf(OPERATION_TYPES).optional(),
  sources: csvOf(OPERATION_SOURCES).optional(),
  ruleId: z.coerce.number().int().positive().optional(),
  storeId: z.coerce.number().int().positive().optional(),
  productId: z.coerce.number().int().positive().optional(),
  dayFrom: z.coerce.number().int().min(0).optional(),
  dayTo: z.coerce.number().int().min(0).optional(),
  sort: z.enum(['id', 'day', 'cashDelta']).default('id'),
  order: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
export type OperationsQuery = z.infer<typeof operationsQuerySchema>;

export const reportQuerySchema = z.object({
  storeId: z.coerce.number().int().positive().optional(),
  dayFrom: z.coerce.number().int().min(0).optional(),
  dayTo: z.coerce.number().int().min(0).optional(),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export const newGameSchema = z.object({
  seed: z
    .number()
    .int()
    .min(0)
    .max(2 ** 31 - 1)
    .optional(),
});

const ruleFields = {
  threshold: z.number().int().min(1).max(10_000),
  orderQty: z.number().int().min(1).max(10_000),
  maxCashPct: z.number().int().min(1).max(100).nullable(),
};

export const ruleCreateSchema = z.object({
  storeId: id,
  productId: id,
  ...ruleFields,
  /** Take threshold and order size from the demand forecast. */
  adaptive: z.boolean().default(false),
});
export type RuleCreateInput = z.input<typeof ruleCreateSchema>;
export type RuleCreate = z.infer<typeof ruleCreateSchema>;

export const ruleUpdateSchema = z
  .object({ ...ruleFields, enabled: z.boolean(), adaptive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Нечего менять');
export type RuleUpdate = z.infer<typeof ruleUpdateSchema>;

export const adaptationQuerySchema = z.object({
  storeId: z.coerce.number().int().positive(),
  /** How many past days of history to return. */
  days: z.coerce.number().int().min(1).max(365).default(60),
});

export const runDaysSchema = z.object({ days: z.number().int().min(1).max(365).default(1) });

export const hireSchema = z.object({ hired: z.boolean() });

export const openStoreSchema = z.object({
  name: z.string().trim().min(2, 'Название — от 2 символов').max(40),
  /** The store that pays the opening fee and gives the start-up cash. */
  fundingStoreId: id,
  startCash: kopecks,
});
export type OpenStoreInput = z.infer<typeof openStoreSchema>;
