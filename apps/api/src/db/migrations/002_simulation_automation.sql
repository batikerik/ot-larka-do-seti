-- Stage 5: store level and cashier, automation rules and the per-day log.
-- The demand profile is game configuration (CATALOG in the domain), not stored data.

ALTER TABLE stores ADD COLUMN level TEXT NOT NULL DEFAULT 'stall' CHECK (level IN ('stall', 'shop'));
ALTER TABLE stores ADD COLUMN has_cashier INTEGER NOT NULL DEFAULT 0 CHECK (has_cashier IN (0, 1));

CREATE TABLE automation_rules (
  id            INTEGER PRIMARY KEY,
  store_id      INTEGER NOT NULL REFERENCES stores(id),
  product_id    INTEGER NOT NULL REFERENCES products(id),
  threshold     INTEGER NOT NULL CHECK (threshold >= 1),
  order_qty     INTEGER NOT NULL CHECK (order_qty >= 1),
  max_cash_pct  INTEGER CHECK (max_cash_pct BETWEEN 1 AND 100),
  enabled       INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_day   INTEGER NOT NULL,
  updated_at    TEXT    NOT NULL
);
CREATE INDEX operations_rule ON operations (rule_id) WHERE rule_id IS NOT NULL;

-- What happened each simulated day (customers, queue, automation outcomes). Derived data for the
-- UI; money and stock always come from the operations journal.
CREATE TABLE day_log (
  day         INTEGER PRIMARY KEY,
  summary     TEXT    NOT NULL,
  created_at  TEXT    NOT NULL
);
