import {
  applyCommand,
  DomainError,
  formatMoney,
  NEW_STORE,
  stageAtLeast,
  type OpenStoreInput,
  storeEconomics,
  simulateDay,
  CATALOG,
  START,
  STORE_LEVELS,
  STAGE_LABELS,
  type Command,
  type CommandContext,
  type CommandResponse,
  type GameView,
  type DayReport,
  type RunDaysResponse,
  type StoreView,
  type OperationSource,
  type Stage,
  type StockRow,
} from '@game/domain';
import { resetDatabase, type Db } from '../db/database.ts';
import { saveAdaptation } from './adaptation.ts';
import { getOperationsByIds } from './queries.ts';
import { buildDayParams, toDayReport } from './days.ts';
import { buildProgress } from './progress.ts';
import { commitResult, loadState } from './state.ts';

export const DEFAULT_SEED = 42;

interface ExecuteContext {
  source: OperationSource;
  ruleId?: number | null;
}

interface GameRow {
  seed: number;
  day: number;
  stage: Stage;
  owner_wallet: number;
}

/** Write side of the game: every change goes through one SQL transaction. */
export class GameService {
  constructor(private readonly db: Db) {}

  /** Creates the starting game if the database is empty (first launch). */
  ensureGame() {
    if (!this.db.prepare('SELECT 1 FROM game WHERE id = 1').get()) this.newGame(DEFAULT_SEED);
  }

  /** Wipes everything and starts from a stall with the starting capital. All or nothing. */
  newGame(seed: number = DEFAULT_SEED) {
    this.db
      .transaction(() => {
        resetDatabase(this.db);
        this.db
          .prepare(
            "INSERT INTO game (id, seed, day, stage, owner_wallet, created_at) VALUES (1, ?, 1, 'stall', 0, ?)",
          )
          .run(seed, new Date().toISOString());
        const insertProduct = this.db.prepare(
          'INSERT INTO products (sku, name, icon, unit_cost, base_price, stage) VALUES (?, ?, ?, ?, ?, ?)',
        );
        for (const p of CATALOG) {
          insertProduct.run(p.sku, p.name, p.icon, p.unitCost, p.price, p.stage);
        }
        const storeId = this.openStore(START.storeName, 'stall', 1, ['stall']);
        this.applyAndCommit(
          { type: 'capital', storeId, amount: START.capital },
          { source: 'system' },
        );
      })
      .immediate();
  }

  private openStore(name: string, level: 'stall' | 'shop', day: number, stages: Stage[]) {
    const storeId = Number(
      this.db
        .prepare(
          'INSERT INTO stores (name, opened_day, cash, capacity, level) VALUES (?, ?, 0, ?, ?)',
        )
        .run(name, day, STORE_LEVELS[level].storage, level).lastInsertRowid,
    );
    this.addProducts(storeId, stages);
    return storeId;
  }

  private addProducts(storeId: number, stages: Stage[]) {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO store_products (store_id, product_id, qty, value, price)
         SELECT ?, id, 0, 0, base_price FROM products
         WHERE stage IN (${stages.map(() => '?').join(',')})`,
      )
      .run(storeId, ...stages);
  }

  /**
   * Moves the game to the next stage when every requirement is met. Stall → shop pays the
   * upgrade from the store's cash (an `upgrade` operation), enlarges the storage and adds the
   * shop's products. Shop → chain unlocks opening new stores.
   */
  advanceStage(): GameView {
    this.db
      .transaction(() => {
        const g = this.gameRow();
        const { progress } = buildProgress(this.db, g.stage, g.day, this.getGame().stores);
        const next = progress.next;
        if (!next)
          throw new DomainError('stage_locked', 'Вы уже на последнем этапе — торговая сеть.');
        if (!next.ready) {
          const missing = next.requirements.filter((r) => !r.met).map((r) => r.label.toLowerCase());
          throw new DomainError(
            'stage_locked',
            `Пока рано: не выполнено — ${missing.join(', ')}. Прогресс — на экране «Развитие».`,
            {
              missing: next.requirements
                .filter((r) => !r.met)
                .map((r) => r.id)
                .join(','),
            },
          );
        }
        if (next.to === 'shop') {
          const storeId = this.getGame().stores[0]!.id;
          this.applyAndCommit(
            {
              type: 'upgrade',
              storeId,
              cost: next.cost,
              note: 'Расширение: ларёк становится магазином',
            },
            { source: 'player' },
          );
          this.db
            .prepare("UPDATE stores SET level = 'shop', capacity = ?, name = ? WHERE id = ?")
            .run(STORE_LEVELS.shop.storage, START.shopName, storeId);
          this.addProducts(storeId, ['shop']);
        }
        this.db.prepare('UPDATE game SET stage = ? WHERE id = 1').run(next.to);
      })
      .immediate();
    return this.getGame();
  }

  /** Hires or lets go a cashier: more customers served, a salary every morning. */
  setCashier(storeId: number, hired: boolean): GameView {
    const g = this.gameRow();
    if (!stageAtLeast(g.stage, 'shop')) {
      throw new DomainError('stage_locked', 'Кассира можно нанять, когда ларёк станет магазином.');
    }
    const changed = this.db
      .prepare('UPDATE stores SET has_cashier = ? WHERE id = ?')
      .run(hired ? 1 : 0, storeId).changes;
    if (!changed)
      throw new DomainError('unknown_store', `Точка #${storeId} не найдена.`, { storeId });
    return this.getGame();
  }

  /**
   * Opens a new store of the chain in one transaction: the funding store pays the fee
   * (`upgrade`) and hands over start-up cash (`transfer`). Any refusal rolls everything back.
   */
  openNewStore(input: OpenStoreInput): CommandResponse {
    const ids = this.db
      .transaction(() => {
        const g = this.gameRow();
        const { newStore } = buildProgress(this.db, g.stage, g.day, this.getGame().stores);
        if (newStore.blockedBy) throw new DomainError('stage_locked', newStore.blockedBy);
        if (input.startCash < NEW_STORE.minStartCash) {
          throw new DomainError(
            'invalid_input',
            `Дайте новой точке хотя бы ${formatMoney(NEW_STORE.minStartCash)} на первые дни аренды.`,
          );
        }
        const funding = this.getGame().stores.find((s) => s.id === input.fundingStoreId);
        if (!funding) throw new DomainError('unknown_store', 'Точка-источник не найдена.');
        const total = NEW_STORE.fee + input.startCash;
        if (funding.cash < total) {
          throw new DomainError(
            'insufficient_cash',
            `В «${funding.name}» не хватает ${formatMoney(total - funding.cash)}: открытие ${formatMoney(NEW_STORE.fee)} + стартовая касса ${formatMoney(input.startCash)}, в кассе ${formatMoney(funding.cash)}.`,
            { required: total, available: funding.cash, shortfall: total - funding.cash },
          );
        }
        if (this.db.prepare('SELECT 1 FROM stores WHERE name = ?').get(input.name)) {
          throw new DomainError(
            'invalid_input',
            `Точка «${input.name}» уже есть — выберите другое название.`,
          );
        }
        const storeId = this.openStore(input.name, 'shop', g.day, ['stall', 'shop']);
        return [
          ...this.applyAndCommit(
            {
              type: 'upgrade',
              storeId: funding.id,
              cost: NEW_STORE.fee,
              note: `Открытие точки «${input.name}»`,
            },
            { source: 'player' },
          ),
          ...this.applyAndCommit(
            {
              type: 'transfer',
              fromStoreId: funding.id,
              toStoreId: storeId,
              items: [],
              cash: input.startCash,
              note: `Стартовая касса для «${input.name}» из «${funding.name}»`,
            },
            { source: 'player' },
          ),
        ];
      })
      .immediate();
    return { operations: getOperationsByIds(this.db, ids), game: this.getGame() };
  }

  /**
   * Validates and applies a command in one IMMEDIATE transaction: load state → domain rules →
   * append operations + update cached balances. A DomainError rolls everything back.
   */
  execute(command: Command, ctx: ExecuteContext): CommandResponse {
    const ids = this.db.transaction(() => this.applyAndCommit(command, ctx)).immediate();
    return { operations: getOperationsByIds(this.db, ids), game: this.getGame() };
  }

  /** Must run inside a transaction. */
  private applyAndCommit(command: Command, ctx: ExecuteContext): number[] {
    const before = loadState(this.db);
    const full: CommandContext = { ...ctx, day: this.gameRow().day };
    return commitResult(this.db, before, applyCommand(before, command, full));
  }

  /**
   * Simulates the current day (rent, customers, automation) in one IMMEDIATE transaction and
   * moves the game to the next day. A refused day (rent not covered) changes nothing.
   */
  private simulateOneDay(): DayReport {
    return this.db
      .transaction(() => {
        const g = this.gameRow();
        const before = loadState(this.db);
        const params = buildDayParams(this.db, g.day, g.seed, START.deliveryFee);
        const result = simulateDay(before, params);
        commitResult(this.db, before, result);
        saveAdaptation(this.db, g.day, result.adaptation);
        const report = toDayReport(this.db, g.day, result);
        this.db
          .prepare('INSERT INTO day_log (day, summary, created_at) VALUES (?, ?, ?)')
          .run(g.day, JSON.stringify(report), new Date().toISOString());
        this.db.prepare('UPDATE game SET day = day + 1 WHERE id = 1').run();
        return report;
      })
      .immediate();
  }

  /**
   * Runs up to `days` days. Each day is its own transaction, so a run that stops on day k keeps
   * days 1..k−1 and reports why it stopped (usually: a store cannot pay its rent).
   */
  runDays(days: number): RunDaysResponse {
    const reports: DayReport[] = [];
    let stoppedBy: RunDaysResponse['stoppedBy'] = null;
    for (let i = 0; i < days; i += 1) {
      try {
        reports.push(this.simulateOneDay());
      } catch (e) {
        if (!(e instanceof DomainError)) throw e;
        stoppedBy = { code: e.code, message: e.message, details: e.details };
        break;
      }
    }
    return { reports, stoppedBy, game: this.getGame() };
  }

  getGame(): GameView {
    const g = this.gameRow();
    const stores = this.db
      .prepare(
        `SELECT s.id, s.name, s.opened_day AS openedDay, s.cash, s.capacity, s.level,
                s.has_cashier AS hasCashier, COALESCE(SUM(sp.qty), 0) AS unitsOnHand
         FROM stores s LEFT JOIN store_products sp ON sp.store_id = s.id
         GROUP BY s.id ORDER BY s.id`,
      )
      .all() as (Omit<StoreView, 'hasCashier'> & { hasCashier: number })[];
    const products = this.db
      .prepare('SELECT id, sku, name, icon, unit_cost AS unitCost, stage FROM products ORDER BY id')
      .all() as GameView['products'];
    return {
      seed: g.seed,
      day: g.day,
      stage: g.stage,
      stageLabel: STAGE_LABELS[g.stage],
      ownerWallet: g.owner_wallet,
      deliveryFee: START.deliveryFee,
      stores: stores.map((s) => ({
        ...s,
        ...storeEconomics(s.level, s.hasCashier === 1),
        hasCashier: s.hasCashier === 1,
      })),
      products,
    };
  }

  getStock(storeId: number): StockRow[] | null {
    if (!this.db.prepare('SELECT 1 FROM stores WHERE id = ?').get(storeId)) return null;
    const rows = this.db
      .prepare(
        `SELECT sp.product_id AS productId, p.name, p.icon, sp.qty, sp.value, sp.price,
                p.unit_cost AS unitCost
         FROM store_products sp JOIN products p ON p.id = sp.product_id
         WHERE sp.store_id = ? ORDER BY p.id`,
      )
      .all(storeId) as Omit<StockRow, 'avgCost'>[];
    return rows.map((r) => ({ ...r, avgCost: r.qty > 0 ? Math.round(r.value / r.qty) : null }));
  }

  private gameRow(): GameRow {
    const row = this.db
      .prepare('SELECT seed, day, stage, owner_wallet FROM game WHERE id = 1')
      .get() as GameRow | undefined;
    if (!row) throw new Error('Game is not initialised');
    return row;
  }
}
