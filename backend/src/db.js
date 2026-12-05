// This file defines data table's and rules so this file prodect the datas

const Database = require("better-sqlite3");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
 id  TEXT PRIMARY KEY,
 email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS currencies (
code TEXT PRIMARY KEY,
name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wallet_balances (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT NOT NULL REFERENCES users(id),
  currency_code TEXT NOT NULL REFERENCES currencies(code),
  amount_minor  INTEGER NOT NULL CHECK (amount_minor >= 0),
  UNIQUE (user_id, currency_code)
);
CREATE TABLE IF NOT EXISTS exchange_rates (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  currency_code  TEXT NOT NULL REFERENCES currencies(code),
  effective_date TEXT NOT NULL,
  bid_e4         INTEGER NOT NULL,
  ask_e4         INTEGER NOT NULL,
  fetched_at     TEXT NOT NULL,
  UNIQUE (currency_code, effective_date)
);
CREATE TABLE IF NOT EXISTS transactions (
  id                   TEXT PRIMARY KEY,
  user_id              TEXT NOT NULL REFERENCES users(id),
  request_key          TEXT NOT NULL,
  type                 TEXT NOT NULL CHECK (type IN ('BUY','SELL')),
  currency_code        TEXT NOT NULL REFERENCES currencies(code),
  foreign_amount_minor INTEGER NOT NULL CHECK (foreign_amount_minor > 0),
  rate_id              INTEGER REFERENCES exchange_rates(id),
  rate_e4              INTEGER,
  pln_amount_minor     INTEGER,
  status               TEXT NOT NULL CHECK (status IN ('PENDING','COMPLETED','REJECTED')),
  rejection_reason     TEXT,
  created_at           TEXT NOT NULL,
  completed_at         TEXT,
  UNIQUE (user_id, request_key)
);
`;

function openDb(file = ":memory:") {
  // That function opens the database and also use for crating. if it doesn't specified file database will create as a temporary file
  const db = new Database(file); // We open the SQLite database using the Database class
  db.pragma("foreign_keys = ON"); // it makes active the key of the foreign keys
  db.exec(SCHEMA); // it runs the commands of the sql
  db.prepare(
    // it adds the pln currency if already has pln on the table it won't be adding
    "INSERT OR IGNORE INTO currencies (code, name) VALUES ('PLN', 'złoty polski')"
  ).run();
  return db;
}

module.exports = { openDb };
