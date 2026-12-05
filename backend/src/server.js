// This file identifys the mobile app's endpoints

const express = require("express");
const cors = require("cors");
const path = require("path");
const { openDb } = require("./db");
const { createRateService } = require("./rates");
const { createAuth } = require("./auth");
const { createOrderService } = require("./orders");
const { parseAmount } = require("./money");

const KEY_RE = /^[A-Za-z0-9-]{8,64}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createApp({ db, rates, secret }) {
  const auth = createAuth(db, secret);
  const orders = createOrderService(db, rates);
  const app = express();
  app.use(cors());
  app.use(express.json());

  const api = express.Router();

  api.get("/health", (req, res) => res.json({ ok: true }));

  // Register and log in
  api.post("/auth/register", (req, res) => {
    const { email, password } = req.body || {};
    if (
      typeof email !== "string" ||
      !EMAIL_RE.test(email) ||
      typeof password !== "string" ||
      password.length < 8
    ) {
      return res
        .status(400)
        .json({
          error: "INVALID_INPUT",
          message:
            "Valid e-mail and password of at least 8 characters required",
        });
    }
    try {
      const user = auth.register(email.toLowerCase(), password);
      res.status(201).json({ token: auth.issueToken(user), user });
    } catch (e) {
      if (String(e.message).includes("UNIQUE"))
        return res.status(409).json({ error: "EMAIL_EXISTS" });
      throw e;
    }
  });

  api.post("/auth/login", (req, res) => {
    const { email, password } = req.body || {};
    const result =
      typeof email === "string" && typeof password === "string"
        ? auth.login(email.toLowerCase(), password)
        : null;
    if (!result) return res.status(401).json({ error: "INVALID_CREDENTIALS" });
    res.json(result);
  });

  // Current rates (public)
  api.get("/rates", (req, res) => {
    const list = rates.getLatestRates();
    if (list.length === 0)
      return res.status(503).json({ error: "RATES_UNAVAILABLE" });
    res.json({
      rateDate: list[0].rateDate,
      fetchedAt: list[0].fetchedAt,
      stale: list.some((r) => r.stale),
      rates: list.map(({ id, bid_e4, ask_e4, ...r }) => r),
    });
  });

  // Wallet (authenticated read)
  api.get("/wallet", auth.requireAuth, (req, res) => {
    res.json({ balances: orders.wallet(req.userId) });
  });

  // Buy / sell (database-backed write)
  api.post("/orders", auth.requireAuth, (req, res) => {
    const key = req.get("Idempotency-Key");
    if (!key || !KEY_RE.test(key))
      return res.status(400).json({ error: "IDEMPOTENCY_KEY_REQUIRED" });
    const { type, currencyCode, amount, rateDate } = req.body || {};
    const foreignMinor = parseAmount(amount);
    if (
      !["BUY", "SELL"].includes(type) ||
      typeof currencyCode !== "string" ||
      currencyCode === "PLN" ||
      foreignMinor === null
    ) {
      return res.status(400).json({ error: "INVALID_INPUT" });
    }
    if (!rates.getLatestRate(currencyCode.toUpperCase()))
      return res.status(404).json({ error: "UNKNOWN_CURRENCY" });
    const result = orders.placeOrder(req.userId, key, {
      type,
      currencyCode: currencyCode.toUpperCase(),
      foreignMinor,
      rateDate,
    });
    res.status(result.http).json(result.body);
  });

  // History and status by request key
  api.get("/orders", auth.requireAuth, (req, res) =>
    res.json({ orders: orders.list(req.userId) })
  );

  api.get("/orders/by-key/:key", auth.requireAuth, (req, res) => {
    const tx = orders.getByKey(req.userId, req.params.key);
    if (!tx) return res.status(404).json({ error: "NOT_FOUND" });
    res.json({ transaction: tx });
  });

  app.use("/api/v1", api);
  app.use((req, res) => res.status(404).json({ error: "NOT_FOUND" }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: "SERVER_ERROR" });
  });
  return app;
}

// Start-up (only when run directly)
async function main() {
  const port = Number(process.env.PORT || 3000);
  const source = process.env.RATES_SOURCE || "nbp";
  const db = openDb(
    process.env.DB_FILE || path.join(__dirname, "..", "data", "app.db")
  );
  const rates = createRateService(db, {
    source,
    maxAgeDays: Number(process.env.MAX_RATE_AGE_DAYS || 4),
  });
  try {
    const n = await rates.syncFromSource();
    console.log(`Rates synchronized from "${source}": ${n} currencies`);
  } catch (e) {
    console.warn(
      `Rate synchronization failed (${e.message}). Serving last stored rates, if any.`
    );
  }
  setInterval(
    () =>
      rates
        .syncFromSource()
        .catch((e) => console.warn("Sync failed:", e.message)),
    3600 * 1000
  ).unref();
  const app = createApp({
    db,
    rates,
    secret: process.env.JWT_SECRET || "dev-only-secret-change-me",
  });
  app.listen(port, "0.0.0.0", () =>
    console.log(`API listening on http://0.0.0.0:${port}/api/v1`)
  );
}

if (require.main === module) main();

module.exports = { createApp };
