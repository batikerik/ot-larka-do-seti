import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Db = Database.Database;

const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations/', import.meta.url));

/** Default database file: <repo>/data/game.db. Override with DB_PATH; ':memory:' for tests. */
export const DEFAULT_DB_PATH = fileURLToPath(new URL('../../../../data/game.db', import.meta.url));

export function openDatabase(path: string = DEFAULT_DB_PATH): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');
  // Unicode-aware lower() for search: SQLite's built-in one only folds ASCII letters.
  db.function('lower_u', { deterministic: true }, (value: unknown) =>
    typeof value === 'string' ? value.toLowerCase() : null,
  );
  migrate(db);
  return db;
}

/** Applies every *.sql file in migrations/ that has not been applied yet, in name order. */
export function migrate(db: Db): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`);
  const applied = new Set(
    db.prepare('SELECT name FROM schema_migrations').pluck().all() as string[],
  );
  const pending = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql') && !applied.has(f))
    .sort();
  const record = db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)');
  for (const name of pending) {
    const sql = readFileSync(MIGRATIONS_DIR + name, 'utf8');
    db.transaction(() => {
      db.exec(sql);
      record.run(name, new Date().toISOString());
    })();
  }
  return pending;
}

/**
 * Wipes all game data by dropping every table and re-running migrations.
 * The journal is append-only (triggers forbid DELETE), so a new game means a fresh schema,
 * not deleting rows. Tables are dropped newest first so foreign keys never dangle.
 * Safe to call inside a transaction: the caller's transaction makes reset + seed atomic.
 */
export function resetDatabase(db: Db) {
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid DESC",
    )
    .pluck()
    .all() as string[];
  for (const t of tables) db.exec(`DROP TABLE "${t}"`);
  migrate(db);
}
