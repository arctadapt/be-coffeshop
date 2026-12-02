# POS v2.2 — Foundation 01A
Source: PRD-Coffee-Shop-POS-v2.2-Final.md, FR-01–04, FR-19–20, FR-32, FR-35–37, FR-39–40.
Existing merchants represent branch scope; tenant membership remains authoritative. Existing master_shifts are scheduled shifts, not operational POS shifts. No legacy records are reclassified.

This commit adds a schema and pure domain validation only. No HTTP routes, PIN issuance, checkout state changes, real payment or printer activation. Migration runs in disposable CI, not automatically against production. Do not expose credential_hash, pin_hash or pin_lookup_hash in responses or logs.

Before enabling endpoints: require current authenticated merchant membership and valid role, provision a revocable terminal credential, bind it to the authenticated shop session, require keyed PIN lookup plus slow salted verifier and atomic attempt limits, validate active cashier membership, serialize shift changes and cash movement writes, enforce terminal/cashier ownership, freeze ledger before first blind declaration and use append-only revisions/snapshots. Manager recovery must require separate scoped approval. The unique partial indexes reject concurrent active shifts for the same terminal or cashier across merchants. Database FKs prevent mismatched branch references. Runtime membership and active/revoked checks remain necessary.

Closing calculator consumes only settled cashier ledger entries, net cash received after change, successful refunds and separate cash movements. Online self-service is excluded. Payment ledger and handover integration are still pending; never infer missing receipts from zero. Cash movement reversals must be checked by the service for opposite direction and equal amount; all writes need audit events in the same transaction. No live money or production gateway.

Default timezone Asia/Jakarta, midnight cutoff, store closed until explicitly opened. Configure branch cutoff before use. Current public menu/quote remains untouched; the helper is not a claim that operational gate enforcement is deployed. Production migration and public cashier UI wait for integration and authorization QA.
