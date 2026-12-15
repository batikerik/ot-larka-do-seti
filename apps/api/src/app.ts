import {
  adaptationQuerySchema,
  DomainError,
  newGameSchema,
  operationsQuerySchema,
  playerCommandSchema,
  reportQuerySchema,
  ruleCreateSchema,
  ruleUpdateSchema,
  runDaysSchema,
  hireSchema,
  openStoreSchema,
  type ApiErrorBody,
} from '@game/domain';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { z, ZodError } from 'zod';
import { openDatabase, type Db } from './db/database.ts';
import { buildAdaptation, resetAdaptation } from './game/adaptation.ts';
import {
  buildPeriodReport,
  buildReconciliation,
  exportOperationsCsv,
  listOperations,
} from './game/queries.ts';
import { listDayReports } from './game/days.ts';
import { buildProgress } from './game/progress.ts';
import { createRule, deleteRule, listRules, updateRule } from './game/rules.ts';
import { GameService } from './game/service.ts';

const idParams = z.object({ id: z.coerce.number().int().positive() });

export interface AppOptions {
  /** SQLite file path, or ':memory:' for tests. Defaults to data/game.db. */
  dbPath?: string;
  /** An already open database (tests that need to prepare state directly). */
  db?: Db;
  /** Folder with the built web app (apps/web/dist) to serve at `/`, so one process runs the game. */
  webDir?: string;
}

export function buildApp(options: AppOptions = {}) {
  const app = Fastify({ logger: false });
  const db: Db = options.db ?? openDatabase(options.dbPath);
  const game = new GameService(db);
  game.ensureGame();

  app.addHook('onClose', () => {
    db.close();
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof DomainError) {
      const body: ApiErrorBody = {
        error: { code: err.code, message: err.message, details: err.details },
      };
      return reply.status(422).send(body);
    }
    if (err instanceof ZodError) {
      const body: ApiErrorBody = {
        error: {
          code: 'invalid_request',
          message: 'Некорректный запрос: проверьте введённые значения.',
          details: { issues: z.treeifyError(err) },
        },
      };
      return reply.status(400).send(body);
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) console.error(err);
    const body: ApiErrorBody = {
      error: {
        code: status >= 500 ? 'internal_error' : 'bad_request',
        message: status >= 500 ? 'Внутренняя ошибка сервера.' : (err as Error).message,
      },
    };
    return reply.status(status).send(body);
  });

  if (options.webDir) app.register(fastifyStatic, { root: options.webDir });

  app.get('/api/health', () => ({ ok: true }));

  app.get('/api/game', () => game.getGame());

  app.post('/api/game/new', (req) => {
    const { seed } = newGameSchema.parse(req.body ?? {});
    game.newGame(seed);
    return game.getGame();
  });

  app.get('/api/stores/:storeId/stock', (req, reply) => {
    const { storeId } = z.object({ storeId: z.coerce.number().int().positive() }).parse(req.params);
    const stock = game.getStock(storeId);
    if (!stock) {
      return reply
        .status(404)
        .send({ error: { code: 'unknown_store', message: `Точка #${storeId} не найдена.` } });
    }
    return stock;
  });

  /** The player's actions. Each request becomes one or more journal operations, atomically. */
  app.post('/api/operations', (req, reply) => {
    const command = playerCommandSchema.parse(req.body);
    const full =
      command.type === 'purchase'
        ? { ...command, deliveryFee: game.getGame().deliveryFee }
        : command;
    return reply.status(201).send(game.execute(full, { source: 'player' }));
  });

  app.get('/api/operations', (req) => listOperations(db, operationsQuerySchema.parse(req.query)));

  // The journal table's filters; paging and sorting do not apply to a file.
  app.get('/api/operations.csv', (req, reply) => {
    const q = operationsQuerySchema.parse(req.query);
    const day = game.getGame().day;
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="journal-day-${day}.csv"`)
      .send(exportOperationsCsv(db, q));
  });

  app.get('/api/reports', (req) => buildPeriodReport(db, reportQuerySchema.parse(req.query)));

  app.get('/api/reconciliation', () => buildReconciliation(db));

  /** Simulates 1..365 days; each day is atomic, the run stops at the first refused day. */
  /** Demand model of a store: forecast per product, rule suggestions and day-by-day history. */
  app.get('/api/adaptation', (req, reply) => {
    const { storeId, days } = adaptationQuerySchema.parse(req.query);
    const view = buildAdaptation(db, storeId, days);
    if (!view) {
      return reply
        .status(404)
        .send({ error: { code: 'unknown_store', message: `Точка #${storeId} не найдена.` } });
    }
    return view;
  });

  /** Back to the catalog's demand for every store. The operations journal is not touched. */
  app.post('/api/adaptation/reset', () => ({ reset: resetAdaptation(db) }));

  app.post('/api/days/run', (req) => game.runDays(runDaysSchema.parse(req.body ?? {}).days));

  app.get('/api/days', (req) => {
    const { limit } = z
      .object({ limit: z.coerce.number().int().min(1).max(365).default(30) })
      .parse(req.query);
    return listDayReports(db, limit);
  });

  app.get('/api/progress', () => {
    const g = game.getGame();
    return buildProgress(db, g.stage, g.day, g.stores);
  });

  app.post('/api/progress/advance', () => game.advanceStage());

  app.post('/api/stores', (req, reply) =>
    reply.status(201).send(game.openNewStore(openStoreSchema.parse(req.body))),
  );

  app.put('/api/stores/:id/cashier', (req) => {
    const { id } = idParams.parse(req.params);
    return game.setCashier(id, hireSchema.parse(req.body).hired);
  });

  const ruleNotFound = (id: number) => ({
    error: { code: 'unknown_rule', message: `Правило #${id} не найдено.` },
  });

  app.get('/api/rules', () => listRules(db));

  app.post('/api/rules', (req, reply) => {
    const id = createRule(db, ruleCreateSchema.parse(req.body), game.getGame().day);
    return reply.status(201).send(listRules(db).find((r) => r.id === id));
  });

  app.patch('/api/rules/:id', (req, reply) => {
    const { id } = idParams.parse(req.params);
    if (!updateRule(db, id, ruleUpdateSchema.parse(req.body)))
      return reply.status(404).send(ruleNotFound(id));
    return listRules(db).find((r) => r.id === id);
  });

  app.delete('/api/rules/:id', (req, reply) => {
    const { id } = idParams.parse(req.params);
    if (!deleteRule(db, id)) return reply.status(404).send(ruleNotFound(id));
    return reply.status(204).send();
  });

  return app;
}
