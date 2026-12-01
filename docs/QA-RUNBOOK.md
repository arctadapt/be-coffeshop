# Backend QA runbook

## Local isolated checks

Use Node.js 22 and install dependencies from an accessible npm registry. Do not reuse an operational database or credentials. Create a disposable PostgreSQL database named `coffee_shop_test` on localhost; use a separate database role with privileges only on this test database. Set the following variables in the local shell or untracked `.env`: `DB_HOST=localhost`, `DB_PORT=5432`, `DB_NAME_TEST=coffee_shop_test`, `DB_NAME` to a distinct name, `DB_USER`, `DB_PASS`, two different test JWT secrets, `NODE_ENV=test`, `ALLOW_TEST_DATABASE_RESET=yes`. Never point `DB_NAME_TEST` at production. The integration setup truncates the test database, so it must be disposable. Do not enable this guard on deployment.

1. `npm install --package-lock-only --ignore-scripts` — generate a lockfile and review dependency changes and audit results.
2. `npm ci` — install using the reviewed lockfile; commit the lockfile once verified. There is no lockfile in the Phase 06 archive because registry resolution failed in this environment.
3. `npm run lint`, `npm run check`, `npm test` — static lint, syntax/offline regression, Jest units.
4. `npx sequelize-cli db:migrate --env test` — apply migrations to the isolated database.
5. `npm run test:foundation:integration`, `npm run test:inventory:integration`, `npm run test:cashier:integration`, `npm run test:subscription:integration`, `npm run test:qa:integration` — targeted HTTP and PostgreSQL checks.
6. `npm run test:integration` — full integration regression. Legacy fixture and contract drift remains to be reconciled if failures occur; do not disable assertions just to pass. Ensure the runner has no live email, payment or blob credentials. Mock provider calls; a real provider test is a separate controlled operation.
7. Review `docs/API-INVENTORY.md` and exercise all declared routes with correct role, wrong role, foreign merchant, malformed ID, invalid input and concurrent updates as applicable. The inventory is static, not an E2E pass.

## Image storage

`IMAGE_STORAGE_DRIVER=local` uses persistent disk. For serverless, configure a dedicated private Vercel Blob store using `IMAGE_STORAGE_DRIVER=blob` and its `BLOB_READ_WRITE_TOKEN` directly in environment settings. Use `PUBLIC_API_ORIGIN` as the absolute public API origin, without path or query. The new SDK dependency is `@vercel/blob` 2.3+. Keep credentials out of source. The provider object path is `coffee-shop/images/blob-<uuid>.<extension>`; upload returns the existing application `/uploads/` URL. The API serves these images via a proxy. **This preserves existing public image-delivery semantics**; private provider storage is not equivalent to authenticated user-photo access. Do not upload sensitive documents or private images. If staff profile photos must be private, design authenticated media access separately. Use images below 4 MiB for Vercel request limits. Existing local images need a controlled copy and URL migration before moving from persistent disk; do not delete old files before verification. Blob operations and cleanup failure recovery must be tested with a dedicated development store; no real store was contacted. No durable orphan cleanup job yet.

Provider API reference: https://vercel.com/docs/vercel-blob/using-blob-sdk and https://vercel.com/docs/vercel-blob/private-storage.

## Customer frontend API handoff

Enable only merchants explicitly approved for public menu visibility using `PUBLIC_MENU_MERCHANT_IDS` (comma-separated UUIDs; empty disables). The allowlist is a deployment configuration decision and does not grant staff access. It checks the merchant is not deleted, but does not enforce subscription expiry on public reads; remove merchants from the allowlist when public listing is no longer authorized. Read-only routes require `x-merchant-id`:

- `GET /v1/menu/categories` (up to 200 categories)
- `GET /v1/menu/products?page=1&limit=50` (max 100 items per page; request next page until fewer than limit returned)
- `GET /v1/menu/products/:id`

Responses retain `{status,message,data,errors}`. Recipes, merchant staff data, costs and deleted items are not returned. Existing `/v1/product`, `/v1/category` and cashier endpoints still require staff authorization. `milk` addon enum is added by PostgreSQL migration; down intentionally aborts because removing an enum label requires an explicit data migration. No public checkout, discount validation, public tax or public order history endpoint is implemented. Do not send customers to a staff-only cashier endpoint or publish privileged credentials. The UI may use a clearly labeled local mock checkout during development only. Resolve customer order ownership/payment and access design before opening checkout publicly. Preserve the original UI PRD and image under `docs/frontend/`.
