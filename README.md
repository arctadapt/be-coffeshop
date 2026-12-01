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
