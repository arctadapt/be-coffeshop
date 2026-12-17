# Coffee Shop — Backend POS Multi-Merchant

Express.js REST API, Sequelize and PostgreSQL. The existing controller, route, middleware, validation, model, migration, seeder and utility structure is preserved. The customer frontend is maintained separately at [arctadapt/fe-coffeshop](https://github.com/arctadapt/fe-coffeshop).

## Local setup

Use Node.js 22 and a dedicated PostgreSQL development database. Copy `.env.example` to `.env`, configure the database and distinct strong JWT secrets, then install dependencies with `npm install`. Review migrations and apply them only to the intended development database with `npx sequelize-cli db:migrate`. Run `npm run dev` or `npm start`.

## QA

- `npm run check`: syntax and dependency-free regression tests.
- `npm run lint`: ESLint correctness baseline.
- `npm test`: Jest unit suite.
- `npm run test:integration`: real HTTP/PostgreSQL test suite. Integration tests truncate tables; use only an isolated local database ending in `_test`, never a shared or operational database. CI uses an ephemeral PostgreSQL service.

See [API inventory](docs/API-INVENTORY.md) and [QA runbook](docs/QA-RUNBOOK.md). Full dependency install, integration tests, and production smoke tests are still release gates.

## Hosting

Vercel detects the exported Express app in `app.js`. Configure the separate Coffee Shop Neon database using the `DB_*` settings, verified TLS (`DB_SSL=true`), a dedicated private Blob store (`IMAGE_STORAGE_DRIVER=blob`), distinct JWT secrets, permitted origins and `PUBLIC_API_ORIGIN`. Set the remaining required environment values as documented in `.env.example`; use Midtrans Sandbox only for demonstration. Store all secrets in the platform's secret settings, never in the repository. Public menu is disabled until a merchant is explicitly allowlisted. Real customer checkout is not implemented.

## Attribution

Original project metadata and license designation are preserved in `package.json`. This revision retains the existing backend architecture and implements a security and reliability refactor. Do not assume production readiness from offline tests alone.

## Optional provider availability

`MAIL_ENABLED=false` and `MIDTRANS_ENABLED=false` explicitly disable the corresponding integrations and return HTTP 503 on their operation routes. No reset email or payment attempt is created in these modes. Default behavior stays enabled, and production startup requires provider credentials whenever an integration is enabled. The customer-facing catalog can be hosted without payment or email providers; this does not make real checkout available.


## Customer QRIS Sandbox (opt-in)

Use a dedicated test database and test merchant, never production customer data. Apply the migration `20261217000000-customer-qris-sandbox.js` with the usual Sequelize migration command against that isolated database. Configure the preview backend only:

- `MIDTRANS_ENV=sandbox`
- `CUSTOMER_QRIS_SANDBOX_ENABLED=true`
- `CUSTOMER_QRIS_SANDBOX_MERCHANT_IDS=<test merchant UUID>` (also in the public menu allowlist)
- `CUSTOMER_QRIS_SANDBOX_SERVER_KEY=<sandbox server key>` (secret; never use a live key)
- Optional: `CUSTOMER_QRIS_SANDBOX_DEMO_LINKS=true` only for a disposable demo merchant with registered active Meja 01–08 tables.

Frontend preview: set `VITE_CUSTOMER_SANDBOX_DIRECT_API=1` and `VITE_API_URL` to the isolated backend /v1 URL, configure the same merchant, and allow the frontend preview origin in backend CORS. Do not use the default production menu proxy for sandbox checkout.

QRIS-only charge is created using server-priced cart data and a persistent idempotency ID. The customer uses Check payment status to fetch canonical Midtrans sandbox status. A charge response cannot mark the order settled. This iteration stores sandbox records separately; no real settlement, cashier ledger, kitchen or print integration, automatic webhook, or automatic fulfillment. Real sandbox end-to-end smoke test requires configured credentials and migrated test database.
