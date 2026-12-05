// This file verife you for logging and remember after the save you when you tried to login again and it's doing with token

const bcrypt = require("bcryptjs"); // that's for hashing user's passwords and verify when user is login
const jwt = require("jsonwebtoken"); // that's creating the web token JWT and checks the token validation
const { randomUUID } = require("crypto"); // that's creating UUID everyone's UUID different between them

const START_BALANCE_MINOR = 1000000; // we provide every newly registered with an initial balance of 10 000.00 PLN

function createAuth(db, secret) {
  // that's the main function of the authentication system
  function register(email, password) {
    // for new users registration process
    const hash = bcrypt.hashSync(password, 10); // we hash the user's password with bcrypt
    const id = randomUUID(); // random UUID for new users
    db.transaction(() => {
      // for the database when the both process is successful it'll COMMIT if one of the process is wrong it'll ROLLBACK
      db.prepare(
        "INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)"
      ) //
        .run(id, email, hash, new Date().toISOString());
      db.prepare(
        "INSERT INTO wallet_balances (user_id, currency_code, amount_minor) VALUES (?, 'PLN', ?)"
      ).run(id, START_BALANCE_MINOR);
    })();
    return { id, email };
  }

  function login(email, password) {
    // users loggin function
    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email); // we search the owner's email that entered in the users table
    if (!user || !bcrypt.compareSync(password, user.password_hash)) return null;
    return {
      token: issueToken(user),
      user: { id: user.id, email: user.email },
    };
  }

  function issueToken(user) {
    // creating the token JWT and user for creating token for user informations
    return jwt.sign({ sub: user.id }, secret, { expiresIn: "12h" }); // token is storing only 12 hours then expires
  }

  function requireAuth(req, res, next) {
    // that's for requests made to protected endpoints the goal is to verify the user's identity via a jwt
    const header = req.get("Authorization") || ""; // we get authrazition's header information
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: "UNAUTHORIZED" }); // we cannot verify the user's ID if there is no token and in this case we'll return 401 unauthorized
    try {
      // we use try catch for checking token is valid or not
      req.userId = jwt.verify(token, secret).sub;
      next();
    } catch {
      res.status(401).json({ error: "UNAUTHORIZED" });
    }
  }

  return { register, login, issueToken, requireAuth };
}

module.exports = { createAuth };
