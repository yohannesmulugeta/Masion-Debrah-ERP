# Professional workflow upgrade

## Audit and baseline

Reviewed the branch against origin/main at 0281fb3. The browser demo uses ErpContext and localStorage. The connected React workspace reads PostgreSQL through Supabase and submits validated RPCs. GitHub Pages builds connected mode on pushes to main. Baseline results were 23 passing Node tests and successful default and live TypeScript/Vite builds, both with the existing chunk warning.

| Workflow | Before this branch | Implementation target |
|---|---|---|
| Direct orders, catalogue and opening stock | Already implemented | Retain catalogue pricing and captured order-line prices |
| Enquiries and quotations | Missing | Separate dated quotation, product snapshots, decision, atomic conversion |
| Room transfers | Partially implemented | Layer request and review over existing issue, transit, single receipt and shortage records |
| Reservations | Needs improvement | Use original hold evidence, remaining held units, explicit expiry decisions and review history |
| Finance | Already implemented, presentation needs improvement | Derive receipts, refunds and clearance from Finance records |
| Pick, inspect and pack | Missing | Prepare explicit batches without posting stock movements |
| Driver assignment | Partially implemented | Extend existing carrier/date with pre-dispatch assignment and pickup |
| Signed delivery and failed returns | Already implemented | Keep reference and private evidence, separate failed return to quarantine |
| Timeline and dashboard | Partially implemented | Show dated business evidence and record-linked queues |

Available stock is sellable on hand less active reservations. Source issue removes unreserved units. Destination receipt credits only counted units. Order dispatch requires full payment, checks the remaining line and consumes the matching hold. Signed handover completes an order after all units have been signed for. Refunds after dispatch require all shipments to return unsigned. Picking, quoting, approval and driver assignment have no ledger effect.

The shared testing migration enumerates allowed tables and RPCs. It excludes the audit log and all new workflow records. Shared identity cannot establish who approved an action. The new write-workflow review runs in an isolated database. Historical orders have no preparation requirement until staff explicitly start preparation on that order. Existing orders can be placed directly.

## Implementation sequence

Add quotation and conversion, request review and issue, finance and hold presentation, preparation, pickup and dispatch, then record queues and history. Expected changes are an additive migration, focused React components under src/live, typed workflow contracts, tests, and operating guidance. No change to the public availability feed or deployment configuration is required.

Risks to verify include concurrent stock issue, retried conversion or dispatch, changed catalogue prices, short receipts, missing historical audit evidence, and new Data API objects inheriting default privileges. Database review uses a disposable cluster with synthetic records. No historical rows need backfilling.

## Staff walkthrough

Open the [isolated workflow review](http://127.0.0.1:56430). The banner identifies the isolated database and shared testing identity. All customers, files, prices and stock in this environment are synthetic. The normal shared interface does not request the new tables. Review builds refuse a non-loopback Supabase URL.

1. Under **Showroom Orders**, choose **Create quotation**. Select the showroom, customer contact, agreed arrangements, valid-through date and SKUs. The database captures each approved catalogue price. Save the draft, mark it sent, record acceptance and convert it. Open the linked sales order. If activity, price or supply prevents conversion, review the catalogue and start a revised quotation as needed. A change to displayed availability requires a refresh before conversion.
2. Under **Receipts & Transfers**, expand **Request a room transfer**. The request and review save requested and approved quantities without affecting stock. Issue the approved quantity, then confirm the actual arrival in the existing transfer register. A short receipt requires a reason. Its missing units remain visible as a discrepancy. Completed transfer receipt is final.
3. Under **Payments & Balances**, verify money received, record it once and optionally attach private proof. Order details show gross receipts, refunds, net paid and balance. The existing deposit, signed-handover and refund restrictions still apply. Under **Reservations**, review original and current units and follow the agreed extension or explicit release procedure. Original quantity displays as unrecorded when there is no matching creation evidence.
4. Under **Deliveries & Handover**, expand **Start a pick list** on a fully paid order. Select the item, source, quantity and destination. Starting preparation opts that order into batch dispatch. A direct order with no preparation history can still use the existing release procedure.
5. Check all four inspection items. Record a reason for any failed check. Reinspect after review, or withdraw the batch with a reason. Confirm the inspected quantity packed and assign the driver, contact and planned date. Partial preparation uses separate batches sized to the units being prepared.
6. At the physical release, acknowledge warehouse handover and enter the driver pickup reference. **Confirm pickup and dispatch** records two events in the same transaction. A failed stock or payment check rolls back both. Driver assignment and packing never deduct stock. Use the prepared batch to record the actual customer recipient, signed reference, scan and remarks. Legacy signed-reference deliveries retain the existing attach-later procedure. Failed deliveries follow the existing physical quarantine return.
7. Under **Dashboard**, expand a work queue and choose its record. Team, queue status, area and date filters narrow the list. Dates refer to the underlying record. Orders count once per order metric. A rejected transaction can be explicitly flagged for review with its business reference. Resolve the separate case after investigation. A lost response has an unknown outcome and should be reconciled by refreshing.
8. Under **Showroom Orders**, select **All orders** to find a completed order. Its timeline displays Ethiopia timestamps, events supported by records, and the captured shared-test attribution. A missing historical event or unidentified staff member stays unknown.

## Transition and retry rules

| Record and transition | Validation and effect | Retry behavior |
|---|---|---|
| Quotation draft → sent → accepted or rejected | Captures the customer decision. Expiry is derived using Ethiopia dates. No stock or payment posting. | The same creation key and contents return the original draft. Repeated decisions outside the current state are rejected. |
| Accepted → converted | Locks the quote, verifies active products, unchanged approved prices, current availability and quantities, then invokes the existing order RPC. | Concurrent or repeated conversions return the same linked order. |
| Transfer pending → approved, rejected or cancelled | Approve at most the requested quantity. Rejection or cancellation needs a note. Approval records whether it was a shared-test action. | Same request/key is recoverable. Decision is final. |
| Approved → issued → received | Existing physical transfer RPCs perform the source deduction and actual destination credit. Full receipt conserves stock. A discrepancy records missing units. | Repeat issue returns the linked movement. Duplicate receipt is rejected. |
| Fully paid order → pick → inspect → pack | Lock the order, check available quantity and source, and exclude already prepared or released quantities. Inspection failure stays in review. Withdrawing a batch releases its preparation allocation. | The same pick request is recoverable. Packing requires a passed inspection and exact batch quantity. |
| Packed → assigned → pickup and dispatch | Validates driver, contact, date, acknowledgement and pickup reference. Calls the pre-existing transport and stock dispatch RPCs under the order lock. | A repeated acknowledgement returns the existing delivery. A database trigger also guards the legacy dispatch path for opted-in orders. |
| Dispatched → signed | Save actual recipient, signed reference, document and remarks. Prepared deliveries require linked evidence before transaction commit. Concurrent handovers serialize on the order. | An identical prepared handover with the same file path can be replayed. A conflicting or already closed delivery is rejected. |
| Delivery failed → physically received | The existing RPC records a reason first, then a separate physical receipt into quarantine. Finance applies its existing refund rules. | Repeated transitions are rejected by existing state checks. |
| Rejected transaction → review → resolved | A staff member records the business reference and observed rejection. Resolution records the reason and tester. | Reusing the same flag key creates one case. Resolution closes it once. |

## Implementation inventory

- **Database** — `supabase/migrations/20261119192728_professional_workflows.sql` adds quotations and lines, transfer requests, preparations and review cases. It adds transactional RPCs, delivery guards and private helpers. Business events reuse `audit_events`. The migration revokes default browser grants on its new objects. Existing policies, testing configuration, report feeds and historical prices are preserved.
- **Connected interface** — `src/live/LiveApp.tsx`, `LiveShell.tsx`, `OrderDetail.tsx`, `StockOperations.tsx` and `EvidenceAttachment.tsx` integrate the new screens with existing navigation, uploads and forms. New files in that directory are `QuotationRegister.tsx`, `TransferRequests.tsx`, `PreparationWorkspace.tsx`, `WorkflowQueues.tsx`, `orderTimeline.ts`, `workflowData.ts`, `workflowForms.tsx`, `workflowPresentation.ts`, `dispatchRetry.ts` and `evidenceTypes.ts`.
- **Demo and configuration** — `src/context/ErpContext.tsx`, `src/types/index.ts` and `src/views/ReservationsView.tsx` preserve original quantities on newly created browser-demo holds and expose their history. `src/App.tsx`, `src/lib/supabase.ts` and `.env.example` support the explicit loopback review configuration. New database contracts in `src/types/database.generated.ts` were obtained from the local schema.
- **Verification** — `tests/workflow_presentation.test.mjs`, `tests/sql/professional_workflows.sql`, `tests/sql/isolated_review_access.sql`, `tests/concurrent_workflow_review.mjs` and `tests/browser/workflow_review.mjs` cover database, retry and UI behavior. The old `tests/sql/erp_remote_smoke.sql` refund assertion now accepts the two rejection messages used in migration history. `package.json` and `package-lock.json` add Apache-2.0 Playwright Core as a development dependency for browser regression tests.
- **Operations** — `scripts/Start-WorkflowReview.ps1` starts a separate local Supabase project and the review UI. This guide supplements `LIVE_OPERATING_GUIDE.md` and `IMPLEMENTATION_STATUS.md`.

## Verification on 19 November 2026

| Check | Result |
|---|---|
| Node suite and TypeScript | 28 of 28 passed. TypeScript project build passed. No lint script is configured. |
| Default and live Vite production builds | Both passed with the existing bundle-size warning. |
| Existing SQL regression suites | Order, product, upgrade, open-testing and logistics suites passed against disposable PostgreSQL. The named-role suites ran with the testing switch disabled only inside their rollback transactions. |
| New SQL rollback suite | Passed, including price/activity changes, stale review snapshots, insufficient stock, retries, transfer decisions, partial fulfillment, failed inspection, required signed evidence and review-case resolution. |
| Concurrent PostgREST requests | Competing issue attempts, double receipt attempts, quote conversion, driver pickup and simultaneous final signed handovers passed. |
| Historical migration rehearsal | Before/after snapshots matched for representative products, customers, orders, lines, payments, inventory balances, movements, audit records and testing status. A pre-migration paid order still dispatched and completed through the legacy handover RPC. |
| Browser walkthrough | Desktop Chrome and a 390 × 844 viewport. Verified lost conversion response and retry, Finance posting, private PNG proof upload and retrieval, failed inspection and reinspection, packing, driver assignment, pickup, private signed handover, reload persistence, a short room receipt and navigation from the discrepancy queue. |
| Browser-local demo | Mobile reservation register and history opened, refreshed successfully and issued zero requests to the shared Supabase domain. |
| PDF payment proof | The local browser upload returned a cross-origin fetch failure in Chrome and Edge, including with a browser-generated PDF. The local Storage API accepted a valid PDF from PowerShell and the browser preflight succeeded. PNG upload and signed-URL retrieval passed. The PDF path needs another test on the intended review workstation before PDF acceptance. |
| Product photo review | Existing product and price regression tests ran. A fresh linked product-photo upload needs a hosted Supabase test project because the existing RPC validates a hosted storage URL. Shared business data was excluded from testing. |

## Running the isolated review

From this checkout in PowerShell, with Docker Desktop running and the Supabase CLI available:

```powershell
npm ci
.\scripts\Start-WorkflowReview.ps1
```

The existing review instance is available on port 56430. If the server is already running, open it directly. On first setup, the script copies only the migration files and local configuration into a separate temporary project. It uses the loopback API on port 56421. Only the test fixture enables review access on that disposable database. The browser demo continues to use its own localStorage on an ordinary demo build.

Run the checks while the local review server is open:

```powershell
npm test
npm run build
npm run build -- --mode live
node tests/browser/workflow_review.mjs
$reviewRoot = Join-Path $env:TEMP 'maison-workflow-qa/review'
$env:MAISON_REVIEW_PUBLISHABLE_KEY = (supabase status --workdir $reviewRoot --output json 2>$null | ConvertFrom-Json).PUBLISHABLE_KEY
node tests/concurrent_workflow_review.mjs
$reviewSql = "SET maison.disposable_review='yes';" + (Get-Content -Raw tests/sql/professional_workflows.sql)
$reviewSql | docker exec -i supabase_db_maison_workflow_review_1911 psql -v ON_ERROR_STOP=1 -U postgres -d postgres
```

Browser and concurrency tests create uniquely named synthetic records for staff inspection. SQL smoke tests roll back. To rerun the PDF-specific browser test, set `$env:MAISON_REVIEW_PDF='1'` in that PowerShell session. The browser test defaults to an installed Chrome. Set `MAISON_BROWSER_CHANNEL` to `msedge` for Edge.

## Release and recovery

The dedicated feature branch is local. The shared ERP has received no migration, transaction, access change or deployment from this work. Keep the isolated review SQL fixture out of shared database migration history. New write workflows remain available only in the isolated environment selected by the owner. Enabling them elsewhere requires a separate access decision and explicit approval.

Before a shared migration, obtain owner acceptance of the review screens and resolve the PDF test on the intended environment. Verify a recoverable backup and rehearse on a private copy of the target schema and representative historical records. Check record counts, financial totals, stock, open-testing status, website availability and anonymous grants before and after the migration. Apply the migration and deploy only when explicitly approved. GitHub Pages deploys on a push to main.

If review exposes a defect, preserve the records and resolve it with a forward migration. Staff can use the established flows for orders that never opted into preparation. An opted-in order must finish through its validated batch workflow. Record discrepancies and review cases before retrying any ambiguous physical or financial posting. The browser-local demo implements reservation presentation only. Quotation, transfer approval, preparation and pickup demonstrations use the isolated database.
