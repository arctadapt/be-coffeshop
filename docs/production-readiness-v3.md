# Coffee Shop v3.0 — Production Readiness
Status: approved direction for development; no production deployment authorized by this branch.
Source: Coffee Shop: Alur dan Aturan Production, 16 December 2026.

## Phase 01 — Open bill
- Append items to an open bill, including partially paid bills; preserve historical product snapshots, payment records and shift attribution.
- Quote and commit additional lines server-side, revision-checked and merchant-scoped. Never re-open a paid bill.
- Existing QA draft editing is retained temporarily; confirmed kitchen items will be locked and reductions routed through manager-authorized void/refund when kitchen integration is implemented.
- Database-level uniqueness for open tables is implemented by a partial unique index; migration must be verified against existing data before release. Manager-approved cancel and item-level void remain acceptance requirements.

## Remaining phases
02 Table occupancy independent of payment, manual release, move/merge with history.
03 Kitchen Display, printer fallback, new-item-only tickets, idempotent delivery and delayed-order alerts.
04 Verified gateway, terminal/EDC references, webhook deduplication and late payment reconciliation.
05 Manager-authorized void/cancel/refund, immutable history, shift of refund.
06 Server-enforced role permissions, PIN hashing and lockout, rotating table tokens and audit.
07 Integer IDR, configured tax/service/discount/rounding, availability, cash movements.
08 Blind closing and auditable corrections, handover preserving original payment shift.
09 Reject offline transactions for first release; migration, backup and recovery tests, monitoring.
10 Full release acceptance including gateway failure/expiry/replay, kitchen reconnect, reconciliation, security, staff trial.

No changes to live database or activation of QA flags in hosted environments. Payment providers and tax settings require merchant configuration before live release.

## Phase 02A — Table occupancy
Persist occupancy independently of bill payment; manually release only when no active bill remains. Release uses an occupancy revision and merchant lock, with audit attribution. Existing pending bills are backfilled; physical occupancy of historical paid bills cannot be inferred and must be reconciled before rollout. Move/merge and kitchen notifications remain subsequent work.

## Phase 02B/C — Move and merge (QA)
Move an open dine-in bill to a physically available table using both bill and table revisions. Merge two current-shift open bills with at most one paid bill; retain the paid order ID, archive the absorbed bill with successor reference, and preserve original line snapshots and payment records. Reject different tax configurations or combined rounding discrepancies rather than silently alter totals. Source tables remain occupied until manually released. Kitchen notification, manager approvals and production rollout remain pending.

## Phase 03A — Kitchen queue (QA)
Explicit confirmation of a cashier draft creates a durable initial ticket, independently of payment. Subsequent append operations atomically create addition-only tickets. Confirmed draft replacement and ordinary cancellation are blocked. Tickets keep original order IDs while routing to the current table after move/merge. Status updates are revision-checked and audited. The legacy paid kitchen print queue is blocked for KDS-confirmed orders, and KDS confirmation rejects orders with a legacy kitchen print attempt. Whole-order manager void cancels active KDS tickets with an audit event; delivered tickets retain their history. Customer self-order webhook integration, dedicated barista authorization, printer fallback, configurable delay alerts and manager void/refund synchronization remain release blockers.

## Phase 04A — Payment channel attribution (QA)
Configure merchant-specific manual QRIS/debit/credit/transfer channels by provider and terminal label. Require a matching active channel for methods with configured active channels; preserve immutable channel snapshot on receipts and payment history. Legacy and sandbox payments remain unclassified. Report received/refunded/net amounts by channel only after shift closure, preserving blind closing. Channel-level actual declaration, verified EDC or gateway settlement, independent barista permissions and production migration remain outstanding.

## Phase 04B — Channel blind closing (QA)
Freeze channel expectations with the method ledger; include historical/inactive channel definitions and unclassified buckets. Require complete signed non-cash actual counts and exact agreement with method totals. Channel discrepancies cannot cancel each other without individual reasons. Declaration revisions retain counts, final closing retains channel comparison. Metadata-only fields for normal closing and eligible independent manager recovery. Existing frozen legacy shifts remain compatible. No physical terminal reconciliation or settlement integration.

## Phase 04B revision — cashier cash-only closing
Default cashier flow submits only actual_cash. Server freezes recorded noncash totals and channel ledger; these are recorded receipts, not independently verified settlement or a physical EDC count. The declaration records actual_source=cash_count_ledger_noncash, and noncash_settlement_verified=false. Compatibility method totals are ledger-derived in this mode, not cashier declarations. Pending gateway attempts still block closing; detailed manual channel declarations remain supported for legacy and manager review. Declaration source cannot be changed on revision. No live payments or database changes.

## Cashier pre-closing review
Provide a read-only current-shift payment ledger for matching receipts, including split/partial payments, refunds recorded in the current shift, bill identity, references and bank/terminal totals. Do not sum bill values across shifts. The review is optional, does not expose the frozen expected drawer balance, and does not mark settlement as verified. The cashier submits only the physical cash count for closing. Synthetic or legacy entries are explicitly excluded from the bill ledger and flagged; pending gateway attempts continue to block closing.

## Phase 04C.1 — Gateway evidence and exception handling (QA)
Record the latest independently verified remote status/time and explicit review reason, plus audit events for meaningful status changes. Duplicate verified settlement remains idempotent. Late settlement after failure/release, contradictory post-settlement status, changed order/shift or ledger conflict are quarantined, not silently credited. Integration tests use mocked canonical gateway responses on disposable test DB; no live credentials, charges, refunds, or settlement verification. Manager exception resolution and live deployment remain separate release blockers.

## Phase 04C.2 — Manager approval of unreleased late settlement (QA)
A separate authorized manager can approve an uncredited late settlement only after a fresh canonical provider status, matching transaction identity/amount, active original shift, unchanged pending order revision and exact remaining balance. No refunds or competing unresolved attempts allowed. Store a unique immutable decision linked to its payment and audit the approving manager; matching replay returns the original result. Late settlement after release, post-settlement contradictions and closed-shift cases remain blocked pending verified refund or separate reconciliation. No live charges/refunds or production enablement.

## Phase 05A — Manager line void and unpaid cancellation (QA)
A separate manager can remove an entire line from an unchanged pending original-shift bill or cancel an unpaid bill. Reprice using original snapshots, preserve existing payment rows, record immutable before/after and ticket changes, and revision-check idempotent operations. Update only unstarted kitchen tickets with provable matching line mapping. Reject merged bills, prior refunds, unresolved gateways, already accepted kitchen items and reductions requiring refunds. Partial quantity void, prepared-item acknowledgement, item-level refund allocation and handed-over/paid cases remain pending. No production migration.

## Phase 05B.1 — Quantity void and exact cash excess refund (QA)
Reduce a line quantity using immutable unit prices and proportional addons only when addon quantities are unambiguous. Pending original-shift cash-only bills may record an exact, explicitly confirmed excess refund atomically with the correction; the original payment stays immutable. New paid receipt snapshots identify the item-void refund. The cashier ledger and closing include cash refund automatically. Noncash excess, paid/handed-over bill edits, prior refunds, prepared items and ambiguous addon splits remain blocked. No actual transfer, cash disbursement, or production activation.

## Phase 05B.2 — Prepared-item correction and referenced manual noncash QA refund
Preparing/ready tickets require explicit manager confirmation; retain surviving ticket status, preserve removed lines in void audit, expose persistent correction notice (including cancelled tickets), and block ticket progression until kitchen acknowledgement. Delivered items remain blocked. For pending original-shift bills only, explicit per-payment refund allocation must equal excess exactly; manual QA noncash entries require a distinct reference, and gateway-funded refunds remain blocked. No provider transfer or proof of bank settlement. Prior refunds and handed-over bills remain blocked.

## Phase 05C.1 — Cross-shift financial refund (QA)
A separate manager can record a manual QA refund against a paid bill from a closed shift with an explicitly selected active receiving shift in the same merchant. Preserve original payment identity and closing snapshots; attribute refunds and per-channel movements to refund shift, not payment shift. Enforce remaining refundable amount, distinct noncash reference, active terminal/cashier and PIN, reject simulated ledger mixing. Same-shift path stays compatible. Paid order products and original receipt remain immutable. Physical return disposition, handed-over bills, and live gateway refunds are separate remaining work.

## Phase 05C.2 — Delivered product return with refund (QA)
Record returned quantities and disposition (discarded or quality review) linked to the immutable refund operation. Require delivered ticket mapping, original paid snapshot and exact cumulative repricing against original tax rates. Prevent quantity over-return and mixed standalone refund/return histories. Original receipt and delivered kitchen tickets remain unchanged; no inventory restock or actual bank refund. Supports original or selected active receiving shift, subject to existing refund constraints.

## Phase 06A — Scoped kitchen staff (QA)
Grant/revoke kitchen-only POS access per merchant to scheduled, authenticated Store Staff under existing subscription/session rules. Kitchen actions recheck grant inside the merchant transaction, no cashier terminal or cash shift required. Manager/owner legacy QA path still requires active cashier shift for kitchen actions. Staff routes explicitly exclude financial, order, terminal, and manager endpoints. Kitchen grants cannot overlap active cashier PIN assignments. Audit grants, revocations, and ticket actor. This is POS-specific separation, not a new global platform role or production authentication rollout.

## Phase 06B — Dedicated cashier and manager separation (QA)
Existing active cashier PIN assignment grants scheduled Store Staff cashier access, bound to their own authenticated account/session and a verified terminal. Explicit route allowlist, rechecked under merchant lock. Manager-only financial corrections, recovery, settings and provisioning remain denied to staff. Opt-in merchant policy (manager PIN, no unresolved shifts) disables legacy manager cashier operation; default retains QA compatibility. Dedicated cashier cannot advance kitchen tickets. Daily closing manager review for dedicated staff, session recovery and production authentication remain follow-up work.

## Phase 06C.1 — Session recovery (QA)
Dedicated cashier reauthenticates on the same registered terminal, requests recovery with own PIN, and an independent manager approves within ten minutes with PIN and reason. Revalidate the new session and branch scope, revoke the old session, rebind only the session ID on the original active/closing shift; frozen declarations, receipt ledger and shift ownership stay intact. Every POS merchant transaction rechecks live session under lock. No automatic session transfer, no recovery of needs-review or closed shifts, no production enablement. Access-token expiry still requires reauthentication in the local QA client (cookies intentionally omitted).
