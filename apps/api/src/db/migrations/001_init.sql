-- Initial schema. Balances in stores/store_products are a cache of the operations journal,
-- updated in the same transaction as each operation; CHECK constraints are a second line
-- of defence behind the domain rules.

CREATE TABLE game (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  seed          INTEGER NOT NULL,
  day           INTEGER NOT NULL CHECK (day >= 1),
  stage         TEXT    NOT NULL CHECK (stage IN ('stall', 'shop', 'chain')),
  owner_wallet  INTEGER NOT NULL CHECK (owner_wallet >= 0),
  created_at    TEXT    NOT NULL
);

CREATE TABLE stores (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL,
  opened_day  INTEGER NOT NULL,
  cash        INTEGER NOT NULL CHECK (cash >= 0),
  capacity    INTEGER NOT NULL CHECK (capacity > 0)
);

CREATE TABLE products (
  id         INTEGER PRIMARY KEY,
  sku        TEXT    NOT NULL UNIQUE,
  name       TEXT    NOT NULL,
  icon       TEXT    NOT NULL,
  unit_cost  INTEGER NOT NULL CHECK (unit_cost > 0),
  base_price INTEGER NOT NULL CHECK (base_price > 0),
  stage      TEXT    NOT NULL CHECK (stage IN ('stall', 'shop', 'chain'))
);

CREATE TABLE store_products (
  store_id   INTEGER NOT NULL REFERENCES stores(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty        INTEGER NOT NULL CHECK (qty >= 0),
  value      INTEGER NOT NULL CHECK (value >= 0),
  price      INTEGER NOT NULL CHECK (price > 0),
  PRIMARY KEY (store_id, product_id)
) WITHOUT ROWID;

-- Append-only journal: rows are never updated or deleted (enforced by triggers below).
CREATE TABLE operations (
  id              INTEGER PRIMARY KEY,
  day             INTEGER NOT NULL,
  store_id        INTEGER NOT NULL REFERENCES stores(id),
  type            TEXT    NOT NULL CHECK (type IN ('capital', 'purchase', 'sale', 'sale_missed', 'expense',
                    'withdrawal', 'deposit', 'transfer', 'upgrade', 'order_rejected', 'price_change')),
  source          TEXT    NOT NULL CHECK (source IN ('player', 'automation', 'simulation', 'system')),
  rule_id         INTEGER,
  cash_delta      INTEGER NOT NULL,
  owner_delta     INTEGER NOT NULL,
  expense_kind    TEXT    CHECK (expense_kind IN ('rent', 'salary', 'delivery')),
  linked_store_id INTEGER REFERENCES stores(id),
  note            TEXT    NOT NULL,
  -- Balances right after this operation, so the feed can show "before -> after".
  cash_after      INTEGER NOT NULL,
  owner_after     INTEGER NOT NULL,
  created_at      TEXT    NOT NULL
);
CREATE INDEX operations_store_day ON operations (store_id, day);
CREATE INDEX operations_day ON operations (day);
CREATE INDEX operations_type ON operations (type);
CREATE INDEX operations_source ON operations (source);

CREATE TABLE operation_lines (
  id           INTEGER PRIMARY KEY,
  operation_id INTEGER NOT NULL REFERENCES operations(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  qty          INTEGER NOT NULL CHECK (qty >= 0),
  qty_delta    INTEGER NOT NULL,
  unit_price   INTEGER NOT NULL,
  amount       INTEGER NOT NULL,
  cost_delta   INTEGER NOT NULL,
  qty_after    INTEGER NOT NULL
);
CREATE INDEX operation_lines_operation ON operation_lines (operation_id);
CREATE INDEX operation_lines_product ON operation_lines (product_id);

CREATE TRIGGER operations_no_update BEFORE UPDATE ON operations
BEGIN SELECT RAISE(ABORT, 'operations journal is append-only'); END;
CREATE TRIGGER operations_no_delete BEFORE DELETE ON operations
BEGIN SELECT RAISE(ABORT, 'operations journal is append-only'); END;
CREATE TRIGGER operation_lines_no_update BEFORE UPDATE ON operation_lines
BEGIN SELECT RAISE(ABORT, 'operations journal is append-only'); END;
CREATE TRIGGER operation_lines_no_delete BEFORE DELETE ON operation_lines
BEGIN SELECT RAISE(ABORT, 'operations journal is append-only'); END;
