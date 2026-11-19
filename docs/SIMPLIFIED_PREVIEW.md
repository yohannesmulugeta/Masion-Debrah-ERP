# Simplified ERP preview

The review workspace opens at http://127.0.0.1:56430/#sales. It uses the disposable local Supabase project and the isolated review banner.

## Daily pages

| Page | Work |
|---|---|
| Sales | Find an order, create a direct order, or open optional quotations and reservations |
| Finance | Record a selected order's payment, review payment records and proof, or use the separate refund page |
| Warehouse | Continue a paid order's preparation, dispatch it, track deliveries, receive stock or move stock between rooms |
| More | Company catalogue, reports, work queues, transaction reviews, opening counts and catalogue administration |

The order overview shows the customer, items, current status, total, net paid and balance. Payments, Reservation, Deliveries, History and Documents open separate pages. Back to order returns to the overview. Sales search and filters are retained when leaving and returning. A saved record's page can be refreshed or opened directly using its address.

Company catalogue provides a daily view of existing products. Approved price edits, manual creation and bulk tools are under More → Catalogue administration. Company receipts prefill Maison Debrah. The existing catalogue import process is retained.

## Review one customer journey

1. Open Sales → New order. Select an existing active test SKU, quantity and showroom. Enter the invented customer and agreed fulfillment notes, then confirm. The resulting order opens directly.
2. Choose Open finance. The order is already selected. Record the verified payment and reference. For a deposit, return to the order and open Reservation → Reserve stock to hold units at their area and agreed dates.
3. After the entire balance is paid, return to the order and choose Open deliveries. Select the line if needed, source and quantity. Customer contact details are copied from the order. Later batches reuse the saved destination and recipient.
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
- More → Reports contains stock summaries and links to Work queues and the financial registers. Work queues link to the underlying records.
- More → Opening counts contains the existing one-time count forms.
- More → Transaction reviews contains rejected-action review cases and their recorded resolutions.
- Optional quotations retain their separate lifecycle and safe linked conversion.

## Verification and files

The simplified screens are selected only in isolated review mode. Existing shared access checks and established stock, payment, reservation, dispatch, signed-document and refund RPCs are reused. The browser-local demonstration stays on its existing interface.

Two additive migrations, `20261119210312_simplify_preparation_checklist.sql` and `20261119212810_simplify_preparation_entry.sql`, introduce `erp_check_and_pack` and `erp_prepare_order_batch`. They lock the order and batch and call the existing allocation, inspection and packing transitions in one transaction. They post no physical stock movement. Repeated successful readiness calls create one ready event. Previously inspected batches can proceed through the combined form. Both migrations revoke browser execution rights. Only the disposable review fixture grants access for this review.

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

The new migrations were applied only to the disposable review database. Shared deployment and any shared migration still require the owner's explicit approval.
