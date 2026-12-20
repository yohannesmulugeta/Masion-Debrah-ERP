# Simplified ERP preview

The review workspace opens at http://127.0.0.1:56430/#dashboard. It uses the disposable local Supabase project and the isolated review banner.

## Daily pages

| Page | Work |
|---|---|
| Dashboard | Today's order, payment and stock counts, with shortcuts to daily tasks |
| Sales | Find an order, create a direct order, or open optional quotations and reservations |
| Products | Review the furniture catalogue, approved local prices and stock availability, plus catalogue administration |
| Finance | Record a selected order's payment, review payment records and proof, or use the separate refund page |
| Warehouse | Preparation, dispatch, deliveries, supplier purchases, receipts, room transfers and opening counts |
| Reports | Daily activity, stock summaries, work queues and transaction reviews |

The sale form now places customer details, searchable furniture with stock by area, an agreed plan and a running ETB total on one screen. The order overview shows one primary next action and progress from agreement through signed handover. Payments, Reservation, Deliveries, History and Documents remain available as compact secondary links. Back to order returns to the overview. Sales search and filters are retained when leaving and returning. A saved record's page can be refreshed or opened directly using its address.

Company catalogue provides a daily view of existing products. Approved price edits, manual creation and bulk tools are under Products → Catalogue administration. Company receipts prefill Maison Debrah. The existing catalogue import process is retained.

## Review one customer journey

1. Open Sales → New order. Search an existing active test SKU, add it to the sale, review its stock by area and running total, enter the customer, showroom and agreed plan, then confirm. The resulting order opens directly.
2. Choose Record payment. The order is already selected. Record the verified payment and reference. After a deposit, return to the order and choose Reserve stock to hold units at their area and agreed dates.
3. After the entire balance is paid, return to the order and choose Prepare order. If stock is missing, use View stock and receive or transfer the furniture first. Select the line if needed, source and quantity. Customer contact details are copied from the order. Later batches reuse the saved destination and recipient.
4. On that same page complete the four checklist items and choose Ready for dispatch. The allocation, inspection and packing save in one transaction. To report a problem, leave the failed check unticked, enter the problem and choose Record preparation issue. Its batch opens for review and can later be marked ready using the same checklist.
5. Once ready, assign the driver and date. At handover enter the pickup reference, acknowledge the displayed goods and choose Confirm pickup and dispatch. Physical stock is deducted by the existing dispatch transaction.
6. On the dispatched batch enter the actual recipient, signed reference and test scan, then Complete signed handover. The customer name is prefilled. Partial batches leave the remaining order quantities open.
7. Return to the order and use History to inspect the actual events. Use Documents for the private files. The order completes when all required units are signed for.

Existing orders without preparation history remain available through Warehouse → Deliveries → Dispatch existing orders. New batches use the checklist flow. A withdrawn batch retains its history and releases its preparation allocation.

For an unsuccessful delivery, choose Deliveries → Report problem on the corresponding row. Record the failure, physically receive it using Receive to quarantine, then handle any permitted refund through the selected order's Payments page. Quarantine quantities remain separate from sellable stock.

## Other subpages

- Warehouse → Receive stock contains one receipt form, with company prefilled. Receipt records opens its separate register.
- Warehouse → Room transfers opens the request list. Request transfer opens a new form. View transfer opens the decision and movement details. Go to destination receipt opens that transfer's receipt page.
- Warehouse → Stock by area provides location-specific stock figures. The Stock view selector appears on stock and report pages.
- Reports contains stock summaries and links to Work queues and the financial registers. Work queues link to the underlying records.
- Warehouse → Opening counts contains the existing one-time count forms.
- Reports → Transaction reviews contains rejected-action review cases and their recorded resolutions.
- Optional quotations retain their separate lifecycle and safe linked conversion.

## Verification and files

The simplified screens are selected in isolated review mode and builds with `VITE_WORKFLOW_RELEASE=enabled`. Existing shared access checks and established stock, payment, reservation, dispatch, signed-document and refund RPCs are reused. The browser-local demonstration stays on its existing interface.

Two additive migrations, `20261119210312_simplify_preparation_checklist.sql` and `20261119212810_simplify_preparation_entry.sql`, introduce `erp_check_and_pack` and `erp_prepare_order_batch`. They lock the order and batch and call the existing allocation, inspection and packing transitions in one transaction. They post no physical stock movement. Repeated successful readiness calls create one ready event. Previously inspected batches can proceed through the combined form. The release migration `20261220152632_release_simplified_workflows.sql` grants access through the existing staff and temporary testing checks.

Main integration files are LiveApp.tsx and LiveShell.tsx. New focused components are SimplifiedApp.tsx, SalesWorkspace.tsx, FinanceWorkspace.tsx, WarehouseWorkspace.tsx, StockWorkspace.tsx, WorkspaceReports.tsx, WorkspaceRecords.tsx, OrderCreation.tsx, OrderTasks.tsx and PreparationChecklist.tsx. Existing OrderDetail, PreparationWorkspace, ProductWorkspace, StockOperations, QuotationRegister and TransferRequests accept focused view options while retaining their default behavior. workspaceRoute.ts handles the record addresses and simple.css uses the existing branding.

### Checks performed

- Node suite passed 28 tests.
- TypeScript project check passed.
- Default and live production builds passed. Vite retains the existing large-bundle warning.
- Combined checklist SQL checks passed, covering unpaid picking, incorrect prepared quantity, failed inspection, successful readiness, repeat requests, prior inspection compatibility and unchanged stock.
- Existing professional workflow rollback checks and open-testing rollback checks passed locally.
- Concurrent transfer issue/receipt, quotation conversion, pickup retry and simultaneous legacy signed handover checks passed locally.
- Browser review passed the quotation-to-order journey with a lost response and retry, deposit reservation, final payment, combined inspection failure/review, two partial dispatches, private signed scans, history links, browser Back, refresh, short transfer receipt and mobile layout.
- Additional browser checks covered the direct-order journey, failed delivery, refund eligibility before/after physical return, quarantine, fixed company receipt field, separate Finance records, catalogue administration, opening counts, documents and retained Sales filters.

Run `node tests/browser/workflow_review.mjs`, `node tests/browser/simplified_pages.mjs` and `node tests/browser/simplified_exceptions.mjs` against the running local review server. The browser scripts create uniquely labelled synthetic local records. SQL checks are in tests/sql/simplified_preparation.sql and roll back.

Fresh PDF browser uploads and hosted product-photo linking remain separate acceptance items from the earlier workflow upgrade. This simplification does not claim those checks have passed.

The owner approved publication of the simplified workflow in temporary open-testing mode on 20 December 2026. The More menu is disabled; its existing pages remain accessible from Products, Warehouse and Reports. Use synthetic records until staff access is restored.
