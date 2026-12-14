-- Stage 7: demand adaptation. Model state, never money: the operations journal is untouched,
-- and "reset adaptation" simply deletes these rows.

ALTER TABLE automation_rules ADD COLUMN adaptive INTEGER NOT NULL DEFAULT 0 CHECK (adaptive IN (0, 1));

-- Current estimate per store and product; a missing row means the initial one (coef 1).
CREATE TABLE adaptation_params (
  store_id     INTEGER NOT NULL REFERENCES stores(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  coef         REAL    NOT NULL CHECK (coef BETWEEN 0.5 AND 2),
  days         INTEGER NOT NULL CHECK (days >= 0),
  updated_day  INTEGER NOT NULL,
  PRIMARY KEY (store_id, product_id)
) WITHOUT ROWID;

-- One row per simulated day, store and product: the data the model saw and what it changed.
CREATE TABLE adaptation_history (
  id               INTEGER PRIMARY KEY,
  day              INTEGER NOT NULL,
  store_id         INTEGER NOT NULL REFERENCES stores(id),
  product_id       INTEGER NOT NULL REFERENCES products(id),
  price            INTEGER NOT NULL,
  baseline         REAL    NOT NULL,
  forecast         REAL    NOT NULL,
  sold             INTEGER NOT NULL,
  missed_stockout  INTEGER NOT NULL,
  missed_queue     INTEGER NOT NULL,
  coef_before      REAL    NOT NULL,
  coef_after       REAL    NOT NULL
);
CREATE INDEX adaptation_history_store_day ON adaptation_history (store_id, day);
