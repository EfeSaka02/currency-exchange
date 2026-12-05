const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { openDb } = require("../src/db");
const { createRateService } = require("../src/rates");
const { createApp } = require("../src/server");

let server, base, rates;

before(async () => {
  const db = openDb(":memory:");
  rates = createRateService(db, { source: "fixture" });
  await rates.syncFromSource();
  const app = createApp({ db, rates, secret: "test-secret" });
  await new Promise((r) => {
    server = app.listen(0, r);
  });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});
after(() => server.close());

async function call(method, path, { token, body, key } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

async function newUser(name) {
  const r = await call("POST", "/auth/register", {
    body: { email: `${name}@example.com`, password: "password123" },
  });
  assert.equal(r.status, 201);
  return r.json.token;
}
const plnOf = async (t) =>
  (await call("GET", "/wallet", { token: t })).json.balances.find(
    (b) => b.currencyCode === "PLN"
  ).amount;

test("FR-01 register gives 10000.00 PLN, duplicate e-mail rejected, login works", async () => {
  const token = await newUser("a1");
  assert.equal(await plnOf(token), "10000.00");
  const dup = await call("POST", "/auth/register", {
    body: { email: "a1@example.com", password: "password123" },
  });
  assert.equal(dup.status, 409);
  assert.equal(
    (
      await call("POST", "/auth/login", {
        body: { email: "a1@example.com", password: "password123" },
      })
    ).status,
    200
  );
  assert.equal(
    (
      await call("POST", "/auth/login", {
        body: { email: "a1@example.com", password: "wrong-pass" },
      })
    ).status,
    401
  );
  assert.equal(
    (
      await call("POST", "/auth/register", {
        body: { email: "bad", password: "1" },
      })
    ).status,
    400
  );
});

test("FR-02 rates are public and contain bid/ask", async () => {
  const r = await call("GET", "/rates");
  assert.equal(r.status, 200);
  const usd = r.json.rates.find((x) => x.code === "USD");
  assert.equal(usd.bid, "3.6120");
  assert.equal(usd.ask, "3.6850");
  assert.equal(r.json.stale, false);
});

test("authenticated read: wallet needs a valid token", async () => {
  assert.equal((await call("GET", "/wallet")).status, 401);
  assert.equal(
    (await call("GET", "/wallet", { token: "garbage" })).status,
    401
  );
});

test("FR-05 buy 100 USD at ASK: balances change, transaction stored", async () => {
  const t = await newUser("buyer");
  const r = await call("POST", "/orders", {
    token: t,
    key: "key-buy-0001",
    body: { type: "BUY", currencyCode: "USD", amount: "100.00" },
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.transaction.plnAmount, "368.50");
  assert.equal(r.json.transaction.status, "COMPLETED");
  assert.equal(await plnOf(t), "9631.50");
  const w = (await call("GET", "/wallet", { token: t })).json.balances;
  assert.equal(w.find((b) => b.currencyCode === "USD").amount, "100.00");
});

test("FR-09 SAME KEY TWICE (lost-response scenario): executed only once, original result returned", async () => {
  const t = await newUser("retry");
  const order = { type: "BUY", currencyCode: "USD", amount: "100.00" };
  const first = await call("POST", "/orders", {
    token: t,
    key: "key-retry-001",
    body: order,
  });
  const second = await call("POST", "/orders", {
    token: t,
    key: "key-retry-001",
    body: order,
  });
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.json.duplicate, true);
  assert.equal(second.json.transaction.id, first.json.transaction.id);
  assert.equal(await plnOf(t), "9631.50");
  assert.equal(
    (await call("GET", "/orders", { token: t })).json.orders.length,
    1
  );
});

test("FR-06 sell at BID and FR-07 history", async () => {
  const t = await newUser("seller");
  await call("POST", "/orders", {
    token: t,
    key: "key-sell-b001",
    body: { type: "BUY", currencyCode: "EUR", amount: "50" },
  });
  const s = await call("POST", "/orders", {
    token: t,
    key: "key-sell-s001",
    body: { type: "SELL", currencyCode: "EUR", amount: "20.00" },
  });
  assert.equal(s.status, 201);
  assert.equal(s.json.transaction.plnAmount, "84.00");
  const h = (await call("GET", "/orders", { token: t })).json.orders;
  assert.equal(h.length, 2);
});

test("insufficient funds: 422, balance unchanged, retry with same key gives same answer", async () => {
  const t = await newUser("poor");
  const o = { type: "BUY", currencyCode: "GBP", amount: "5000.00" };
  const a = await call("POST", "/orders", {
    token: t,
    key: "key-poor-001",
    body: o,
  });
  assert.equal(a.status, 422);
  assert.equal(await plnOf(t), "10000.00");
  const b = await call("POST", "/orders", {
    token: t,
    key: "key-poor-001",
    body: o,
  });
  assert.equal(b.status, 200);
  assert.equal(b.json.transaction.status, "REJECTED");
  const sell = await call("POST", "/orders", {
    token: t,
    key: "key-poor-002",
    body: { type: "SELL", currencyCode: "USD", amount: "1" },
  });
  assert.equal(sell.status, 422);
});

test("NF-11 RATE_CHANGED when the shown rate date is not the current one", async () => {
  const t = await newUser("ratechg");
  const r = await call("POST", "/orders", {
    token: t,
    key: "key-rate-0001",
    body: {
      type: "BUY",
      currencyCode: "USD",
      amount: "10",
      rateDate: "2000-01-01",
    },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "RATE_CHANGED");
  assert.equal(await plnOf(t), "10000.00");
});

test("FR-11 status by request key: 200 if it reached the server, 404 if not", async () => {
  const t = await newUser("status");
  await call("POST", "/orders", {
    token: t,
    key: "key-stat-0001",
    body: { type: "BUY", currencyCode: "CHF", amount: "10" },
  });
  assert.equal(
    (await call("GET", "/orders/by-key/key-stat-0001", { token: t })).status,
    200
  );
  assert.equal(
    (await call("GET", "/orders/by-key/never-sent-01", { token: t })).status,
    404
  );
});

test("keys are per user: another user cannot read or collide with my key", async () => {
  const a = await newUser("owner");
  const b = await newUser("other");
  await call("POST", "/orders", {
    token: a,
    key: "key-shared-01",
    body: { type: "BUY", currencyCode: "USD", amount: "10" },
  });
  assert.equal(
    (await call("GET", "/orders/by-key/key-shared-01", { token: b })).status,
    404
  );
  const mine = await call("POST", "/orders", {
    token: b,
    key: "key-shared-01",
    body: { type: "BUY", currencyCode: "USD", amount: "10" },
  });
  assert.equal(mine.status, 201);
});

test("validation: missing key, bad amount, bad type, PLN, unknown currency", async () => {
  const t = await newUser("valid");
  const ok = { type: "BUY", currencyCode: "USD", amount: "10" };
  assert.equal(
    (await call("POST", "/orders", { token: t, body: ok })).status,
    400
  );
  assert.equal(
    (
      await call("POST", "/orders", {
        token: t,
        key: "key-val-00001",
        body: { ...ok, amount: "-5" },
      })
    ).status,
    400
  );
  assert.equal(
    (
      await call("POST", "/orders", {
        token: t,
        key: "key-val-00002",
        body: { ...ok, amount: "1.234" },
      })
    ).status,
    400
  );
  assert.equal(
    (
      await call("POST", "/orders", {
        token: t,
        key: "key-val-00003",
        body: { ...ok, type: "HOLD" },
      })
    ).status,
    400
  );
  assert.equal(
    (
      await call("POST", "/orders", {
        token: t,
        key: "key-val-00004",
        body: { ...ok, currencyCode: "PLN" },
      })
    ).status,
    400
  );
  assert.equal(
    (
      await call("POST", "/orders", {
        token: t,
        key: "key-val-00005",
        body: { ...ok, currencyCode: "XXX" },
      })
    ).status,
    404
  );
  assert.equal(await plnOf(t), "10000.00");
});
