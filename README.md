# Mobile Currency Exchange System

Course project "Networking Issues in Mobile Systems" (NIMB2026), Project A.
Virtual currency exchange with NBP rates, designed to stay correct on an unreliable mobile network.

## Repository layout

| Folder | Content |
|---|---|
| `docs/M1/` | M1 design report (PDF) and editable PlantUML diagram sources |
| `backend/` | Web service (Node.js, Express) and database (SQLite) |
| `mobile/` | Mobile client (Expo / React Native) |

Milestones are marked with tags: `m1-design`, `m2-prototype`.

## Run the backend

Requires Node.js 20 or newer.

```bash
cd backend
npm install
npm test                          # 11 automated API tests (use the test substitute for NBP)
npm start                         # real NBP rates, API on http://localhost:3000/api/v1
RATES_SOURCE=fixture npm start    # static test rates (no internet needed)
```

| Environment variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | HTTP port |
| `RATES_SOURCE` | `nbp` | `nbp` = real NBP Web API, `fixture` = test substitute (`backend/data/rates-fixture.json`) |
| `DB_FILE` | `backend/data/app.db` | SQLite database file (created automatically) |
| `JWT_SECRET` | dev value | Secret for signing tokens, set your own outside development |
| `MAX_RATE_AGE_DAYS` | 4 | Orders are refused if the stored rates are older than this |

## Run the mobile client

See `mobile/README.md`.

## API (base path `/api/v1`)

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /auth/register`, `POST /auth/login` | no | Create account (10 000.00 PLN virtual), log in |
| `GET /rates` | no | Latest bid/ask rates |
| `GET /wallet` | yes | Balances of the logged-in user |
| `POST /orders` | yes, header `Idempotency-Key` | Buy or sell. The same key twice is executed once |
| `GET /orders` | yes | Transaction history |
| `GET /orders/by-key/:key` | yes | Status of an order by its key |
