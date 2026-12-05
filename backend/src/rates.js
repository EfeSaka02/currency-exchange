// This file is responsible for the exchange rate board

const fs = require("fs");
const path = require("path");
const { rateToE4, formatE4 } = require("./money");

const NBP_URL = "https://api.nbp.pl/api/exchangerates/tables/C/?format=json";

async function nbpClient() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(NBP_URL, { signal: controller.signal });
    if (!res.ok) throw new Error(`NBP answered HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fixtureClient() {
  const file = path.join(__dirname, "..", "data", "rates-fixture.json");
  const table = JSON.parse(fs.readFileSync(file, "utf8"));
  const today = new Date().toISOString().slice(0, 10);
  table[0].effectiveDate = today;
  table[0].tradingDate = today;
  return table;
}

function createRateService(db, { source = "nbp", maxAgeDays = 4 } = {}) {
  const fetchTable = source === "fixture" ? fixtureClient : nbpClient;

  async function syncFromSource() {
    const table = (await fetchTable())[0];
    const now = new Date().toISOString();
    const insertCur = db.prepare(
      "INSERT OR IGNORE INTO currencies (code, name) VALUES (?, ?)"
    );
    const upsert = db.prepare(`
      INSERT INTO exchange_rates (currency_code, effective_date, bid_e4, ask_e4, fetched_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (currency_code, effective_date)
      DO UPDATE SET bid_e4 = excluded.bid_e4, ask_e4 = excluded.ask_e4, fetched_at = excluded.fetched_at`);
    db.transaction(() => {
      for (const r of table.rates) {
        insertCur.run(r.code, r.currency);
        upsert.run(
          r.code,
          table.effectiveDate,
          rateToE4(r.bid),
          rateToE4(r.ask),
          now
        );
      }
    })();
    return table.rates.length;
  }

  function getLatestRates() {
    const rows = db
      .prepare(
        `
      SELECT r.id, r.currency_code AS code, c.name, r.effective_date AS rateDate,
             r.bid_e4, r.ask_e4, r.fetched_at AS fetchedAt
      FROM exchange_rates r
      JOIN currencies c ON c.code = r.currency_code
      WHERE r.effective_date = (SELECT MAX(effective_date) FROM exchange_rates WHERE currency_code = r.currency_code)
      ORDER BY r.currency_code`
      )
      .all();
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      rateDate: r.rateDate,
      fetchedAt: r.fetchedAt,
      bid: formatE4(r.bid_e4),
      ask: formatE4(r.ask_e4),
      bid_e4: r.bid_e4,
      ask_e4: r.ask_e4,
      stale: isStale(r.rateDate),
    }));
  }

  function isStale(rateDate) {
    const ageDays =
      (Date.now() - new Date(rateDate + "T00:00:00Z").getTime()) / 86400000;
    return ageDays > maxAgeDays;
  }

  function getLatestRate(code) {
    return getLatestRates().find((r) => r.code === code) || null;
  }

  return { syncFromSource, getLatestRates, getLatestRate };
}

module.exports = { createRateService };
