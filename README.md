# Loan Default Risk Early Warning System - Backend

Production-style Node.js/Express/MySQL API that calculates deterministic 30-day delinquency risk, produces alerts, and provides grounded AI explanations.

## Features
- JWT login and analyst/borrower role authorization
- Sequelize models and relationships
- Reusable deterministic risk engine
- Risk history and alert generation
- OpenAI explanations with deterministic fallback
- Analyst AI chat restricted to assigned borrowers
- Paginated and filterable REST APIs
- Helmet, CORS, rate limiting, validation, and centralized errors

## Technology
Node.js, Express 5, MySQL, Sequelize, bcrypt, JWT, OpenAI SDK, Jest, Supertest.

## Structure
```text
src/
  app.js
  server.js
  config/
  models/
  middleware/
  routes/
  services/
  utils/
seeders/seed.js
tests/
.env.example
README.md
```

## Database Setup
Create MySQL and configure `.env`:
```bash
copy .env.example .env
```
Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, and `JWT_SECRET`. The seed command creates the configured database if it does not exist.

## Install and Run
```bash
npm install
npm run seed
npm start
# Development watcher
npm run dev
```
The server defaults to `http://localhost:3000`.

## Test
```bash
npm test
```

## Demo Accounts
- Analyst: `analyst@demo.com` / `Analyst@123`
- Borrower: `borrower@demo.com` / `Borrower@123`

The seeded borrower account maps to borrower B1001.

## Risk Formula
| Signal | Points |
|---|---|
| 1 delayed payment | 10 |
| 2 delayed payments | 15 |
| 3+ delayed payments | 25 |
| 1 failed EMI debit | 10 |
| 2+ failed EMI debits | 20 |
| 10-20% income decline | 10 |
| >20-30% decline | 15 |
| >30% decline | 20 |
| 30-50% credit utilization | 5 |
| >50-70% utilization | 10 |
| >70% utilization | 15 |
| 1 partial payment | 5 |
| repeated partial payments | 10 |

The score is capped at 100:
- 0-24 `LOW`
- 25-49 `WATCHLIST`
- 50-74 `HIGH_RISK`
- 75-100 `CRITICAL`

Missing payment or income history is reported through `confidence` and `dataLimitations`; if two or more material categories are missing, the category is `INSUFFICIENT_DATA`.

## Authentication
Login with `POST /api/auth/login`, then send:
```http
Authorization: Bearer <token>
```
Analysts may access only assigned borrowers. Borrowers may access only `borrowerId` mapped to their account.

## API Endpoints
| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/auth/login` | Public |
| GET | `/api/auth/me` | Authenticated |
| GET | `/api/dashboard/summary` | Authenticated |
| GET | `/api/dashboard/risk-distribution` | Authenticated |
| GET | `/api/dashboard/recent-alerts` | Authenticated |
| GET | `/api/borrowers` | Analyst |
| GET | `/api/borrowers/:id` | Assigned/owner |
| GET | `/api/borrowers/:id/overview` | Assigned/owner |
| GET | `/api/loans` | Authenticated |
| GET | `/api/loans/:id` | Assigned/owner |
| GET | `/api/payments` | Analyst |
| GET | `/api/payments/borrower/:borrowerId` | Assigned/owner |
| GET | `/api/transactions/borrower/:borrowerId` | Assigned/owner |
| POST | `/api/risk/calculate/:borrowerId` | Assigned analyst |
| GET | `/api/risk/borrower/:borrowerId` | Assigned/owner |
| GET | `/api/risk/history/:borrowerId` | Assigned/owner |
| GET | `/api/alerts` | Authenticated |
| GET | `/api/alerts/:id` | Assigned/owner |
| PATCH | `/api/alerts/:id/status` | Assigned analyst |
| POST | `/api/ai/explain/:borrowerId` | Assigned/owner |
| POST | `/api/ai/chat` | Assigned analyst |
| GET | `/health` | Public |

Example list query: `/api/borrowers?page=1&limit=20&search=1001&sort=createdAt&order=desc`.

## AI Configuration
Set `OPENAI_API_KEY` and optional `OPENAI_MODEL`. Missing keys or provider errors use a deterministic fallback based only on calculated signals. The model cannot query the database or execute SQL and is instructed not to invent evidence or make lending decisions.

## Mock Data
The seed creates 15 borrowers: 3 LOW, 4 WATCHLIST, 5 HIGH_RISK, and 3 CRITICAL. Each has a loan, six monthly payments, income/expense transactions, and debit attempts.

## Relationships
`User -> Borrower`; `Borrower -> Loans`; `Loan -> Payments`; `Borrower -> Transactions`; `Borrower -> RiskAlerts/RiskHistory`; `Loan -> RiskAlerts`.

## Assumptions and Limitations
This is a mock, rule-based early-warning system, not a trained prediction model or lending decision engine. Heuristic thresholds are assumptions. Data outside the mock database is not considered. Production deployment should use managed secrets, TLS, database migrations, stronger CORS restrictions, account lockout/refresh tokens, audit logs, and provider timeouts.
