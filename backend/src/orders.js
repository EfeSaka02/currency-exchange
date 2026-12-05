// This file moves the money so it's so important

const { randomUUID } = require("crypto");
const { formatMinor, formatE4, plnForForeign } = require("./money");

function toDto(t) {
  // That's the data transfer object this function sends the data from API to frontend format I mean it changes the format
  return {
    id: t.id,
    requestKey: t.request_key,
    type: t.type,
    currencyCode: t.currency_code,
    amount: formatMinor(t.foreign_amount_minor),
    rate: t.rate_e4 == null ? null : formatE4(t.rate_e4),
    plnAmount:
      t.pln_amount_minor == null ? null : formatMinor(t.pln_amount_minor),
    status: t.status,
    rejectionReason: t.rejection_reason,
    createdAt: t.created_at,
    completedAt: t.completed_at,
  };
}

function createOrderService(db, rates) {
  // That's the main function of the foreign currency buy and sell
  const findByKey = db.prepare(
    "SELECT * FROM transactions WHERE user_id = ? AND request_key = ?"
  );
  const getBalance = db.prepare(
    "SELECT amount_minor FROM wallet_balances WHERE user_id = ? AND currency_code = ?"
  );
  const setBalance = db.prepare(`
    INSERT INTO wallet_balances (user_id, currency_code, amount_minor) VALUES (?, ?, ?)
    ON CONFLICT (user_id, currency_code) DO UPDATE SET amount_minor = excluded.amount_minor`);
  const insertTx = db.prepare(`
    INSERT INTO transactions (id, user_id, request_key, type, currency_code, foreign_amount_minor,
                              rate_id, rate_e4, pln_amount_minor, status, rejection_reason, created_at, completed_at)
    VALUES (@id, @user_id, @request_key, @type, @currency_code, @foreign_amount_minor,
            @rate_id, @rate_e4, @pln_amount_minor, @status, @rejection_reason, @created_at, @completed_at)`);

  function placeOrder(
    userId,
    requestKey,
    { type, currencyCode, foreignMinor, rateDate }
  ) {
    return db.transaction(() => {
      // 1. Same key seen before Return the stored result, do NOT execute again.
      const existing = findByKey.get(userId, requestKey);
      if (existing)
        return {
          http: 200,
          body: { duplicate: true, transaction: toDto(existing) },
        };

      // 2. Rate must exist and be fresh.
      const rate = rates.getLatestRate(currencyCode);
      if (!rate || rate.stale)
        return { http: 503, body: { error: "RATES_UNAVAILABLE" } };
      if (rateDate && rateDate !== rate.rateDate) {
        return {
          http: 409,
          body: {
            error: "RATE_CHANGED",
            rate: { rateDate: rate.rateDate, bid: rate.bid, ask: rate.ask },
          },
        };
      }

      // 3. Price: buy at ASK, sell at BID.
      const rateE4 = type === "BUY" ? rate.ask_e4 : rate.bid_e4;
      const plnMinor = plnForForeign(foreignMinor, rateE4);
      const plnBalance = (getBalance.get(userId, "PLN") || { amount_minor: 0 })
        .amount_minor;
      const fxBalance = (
        getBalance.get(userId, currencyCode) || { amount_minor: 0 }
      ).amount_minor;

      const base = {
        id: randomUUID(),
        user_id: userId,
        request_key: requestKey,
        type,
        currency_code: currencyCode,
        foreign_amount_minor: foreignMinor,
        rate_id: rate.id,
        rate_e4: rateE4,
        pln_amount_minor: plnMinor,
        created_at: new Date().toISOString(),
      };

      // 4. Enough money? A rejected order is stored too.
      const enough =
        type === "BUY" ? plnBalance >= plnMinor : fxBalance >= foreignMinor;
      if (!enough) {
        const tx = {
          ...base,
          status: "REJECTED",
          rejection_reason: "INSUFFICIENT_FUNDS",
          completed_at: null,
        };
        insertTx.run(tx);
        return {
          http: 422,
          body: { error: "INSUFFICIENT_FUNDS", transaction: toDto(tx) },
        };
      }

      // 5. Move the money and write the transaction.
      if (type === "BUY") {
        setBalance.run(userId, "PLN", plnBalance - plnMinor);
        setBalance.run(userId, currencyCode, fxBalance + foreignMinor);
      } else {
        setBalance.run(userId, currencyCode, fxBalance - foreignMinor);
        setBalance.run(userId, "PLN", plnBalance + plnMinor);
      }
      const tx = {
        ...base,
        status: "COMPLETED",
        rejection_reason: null,
        completed_at: new Date().toISOString(),
      };
      insertTx.run(tx);
      return { http: 201, body: { duplicate: false, transaction: toDto(tx) } };
    })();
  }

  function getByKey(userId, requestKey) {
    const t = findByKey.get(userId, requestKey);
    return t ? toDto(t) : null;
  }

  function list(userId, limit = 50) {
    return db
      .prepare(
        "SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?"
      )
      .all(userId, limit)
      .map(toDto);
  }

  function wallet(userId) {
    return db
      .prepare(
        "SELECT currency_code, amount_minor FROM wallet_balances WHERE user_id = ? ORDER BY currency_code"
      )
      .all(userId)
      .map((r) => ({
        currencyCode: r.currency_code,
        amount: formatMinor(r.amount_minor),
      }));
  }

  return { placeOrder, getByKey, list, wallet };
}

module.exports = { createOrderService };
