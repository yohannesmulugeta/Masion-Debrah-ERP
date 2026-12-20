import type { ReactNode } from 'react';
import type { Data } from './LiveApp';
import type { Tables } from '../types/database.generated';
import type { WorkspaceRoute, WorkspacePage } from './workspaceRoute';
import { WorkspaceRecords } from './WorkspaceRecords';
import { Select, val, type Client, type Perform } from './workflowForms';
import { etTime, money, reservationLabel } from './workflowPresentation';
import { OrderDetail } from './OrderDetail';
import { OrderCreation } from './OrderCreation';
import { OrderTasks } from './OrderTasks';
import { QuotationRegister } from './QuotationRegister';
import type { LiveTab } from './LiveShell';
import { getOrderNextStep } from './orderPresentation';
type Navigation = (page: WorkspacePage, order?: string, record?: string) => void;

export function SalesWorkspace({
  search,
  setSearch,
  filter,
  setFilter,
  data,
  route,
  go,
  client,
  perform,
  busy,
  canSales,
  canFinance,
  profile,
  testing,
  actor,
  nextOrderAction,
}: {
  search: string;
  setSearch: (v: string) => void;
  filter: string;
  setFilter: (v: string) => void;
  data: Data;
  route: WorkspaceRoute;
  go: Navigation;
  client: Client;
  perform: Perform;
  busy: boolean;
  canSales: boolean;
  canFinance: boolean;
  profile: Tables<'staff_profiles'>;
  testing: boolean;
  actor: string;
  nextOrderAction: (target: LiveTab) => void;
}) {
  const { page, order: orderId, record } = route;
  const order = data.orders.find((o) => o.id === orderId);
  const customer = data.customers.find((c) => c.id === order?.customer_id);
  const lines = data.lines.filter((l) => l.order_id === orderId);
  const payments = data.payments.filter((p) => !orderId || p.order_id === orderId);
  const refunds = data.refunds.filter((r) => !orderId || r.order_id === orderId);
  const holds = data.reservations.filter((r) => !orderId || r.order_id === orderId);
  const shipments = data.deliveries.filter((v) => !orderId || v.order_id === orderId);
  const activeOrders = data.orders.filter((o) => !['delivered', 'cancelled', 'refunded'].includes(o.status));
  const orderNumber = (id: string) => data.orders.find((o) => o.id === id)?.order_number ?? 'Order';
  const product = (id: string) => {
    const p = data.products.find((p) => p.id === id);
    return p ? p.sku + ' · ' + p.name : 'Product';
  };
  const area = (id: string) => data.locations.find((l) => l.id === id)?.name ?? 'Area';
  const link = (text: string, target: WorkspacePage, targetOrder = orderId, targetRecord = '') => (
    <button type="button" onClick={() => go(target, targetOrder, targetRecord)}>
      {text}
    </button>
  );
  const cards = (entries: [string, WorkspacePage][]) => (
    <div className="workspace-menu">
      {entries.map(([title, target]) => (
        <button key={target} onClick={() => go(target, orderId)}>
          {title}
          <span aria-hidden="true">→</span>
        </button>
      ))}
    </div>
  );
  const viewOrder = (id: string) => go('order', id);
  const records = (headers: string[], rows: { id: string; cells: ReactNode[] }[]) => (
    <WorkspaceRecords headers={headers} rows={rows} />
  );
  const selectOrder = (target: WorkspacePage, choices: Tables<'sales_orders'>[]) => (
    <section className="live-card">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(target, val(new FormData(e.currentTarget), 'order'));
        }}
      >
        <Select
          label="Order"
          name="order"
          options={choices.map((o) => ({
            value: o.id,
            label: o.order_number + ' · ' + data.customers.find((c) => c.id === o.customer_id)?.full_name,
          }))}
        />
        <button disabled={!choices.length}>Continue</button>
      </form>
    </section>
  );
  const detailView: Partial<Record<WorkspacePage, 'overview' | 'payments' | 'reservations' | 'history'>> = {
    order: 'overview',
    orderPayments: 'payments',
    orderReservations: 'reservations',
    history: 'history',
  };
  const detail = detailView[page];
  const refundOrders = activeOrders.filter(
    (o) =>
      o.paid_amount > 0 &&
      !data.refunds.some((r) => r.order_id === o.id) &&
      data.deliveries
        .filter((v) => v.order_id === o.id)
        .every((v) => v.delivery_status === 'returned_for_review'),
  );

  return (
    <>
      {page === 'sales' && (
        <>
          <div className="sale-list-intro"><div><span className="live-eyebrow">Customer sales</span><p>Find an order or start a furniture sale. Each order shows its next action.</p></div>
          <div className="live-actions workspace-toolbar">
            {canSales && link('New order', 'newOrder', '')}
            {link('Quotations', 'quotes', '')}
            {link('Reservations', 'reservations', '')}
          </div></div>
          <div className="sale-list-metrics" aria-label="Sales overview">
            <div><span>Open orders</span><strong>{activeOrders.length}</strong></div>
            <div><span>Awaiting payment</span><strong>{activeOrders.filter((o) => (o.balance_due ?? 0) > 0).length}</strong></div>
            <div><span>Fully paid</span><strong>{activeOrders.filter((o) => (o.balance_due ?? 0) === 0).length}</strong></div>
          </div>
          <div className="live-order-filters">
            <label className="live-field">
              Find order
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Order or customer"
              />
            </label>
            <label className="live-field">
              Show
              <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="open">Open orders</option>
                <option value="closed">Closed orders</option>
                <option value="all">All orders</option>
              </select>
            </label>
          </div>
          {records(
            ['Order', 'Customer', 'Status', 'Total', 'Balance', 'Next step', ''],
            data.orders
              .filter((o) => {
                const closed = ['delivered', 'cancelled', 'refunded'].includes(o.status);
                return (
                  (filter === 'all' || (filter === 'closed') === closed) &&
                  (
                    o.order_number +
                    ' ' +
                    data.customers.find((c) => c.id === o.customer_id)?.full_name +
                    ' ' +
                    o.status
                  )
                    .toLowerCase()
                    .includes(search.toLowerCase())
                );
              })
              .map((o) => ({
                id: o.id,
                cells: [
                  o.order_number,
                  data.customers.find((c) => c.id === o.customer_id)?.full_name,
                  o.status.replaceAll('_', ' '),
                  money(o.total_amount),
                  ['cancelled', 'refunded'].includes(o.status) ? 'Closed' : money(o.balance_due ?? 0),
                  data.workflow.batches.some((batch) => batch.order_id === o.id && !['void', 'dispatched'].includes(batch.stage))
                    ? 'Continue preparation'
                    : getOrderNextStep(o, data.reservations.filter((hold) => hold.order_id === o.id),
                      data.deliveries.filter((delivery) => delivery.order_id === o.id)).title,
                  link('View order', 'order', o.id),
                ],
              })),
          )}
        </>
      )}
      {(page === 'newOrder' || page === 'newQuote') && canSales && (
        <OrderCreation
          data={data}
          client={client}
          perform={perform}
          busy={busy}
          quotationMode={page === 'newQuote'}
          onCreated={viewOrder}
          onQuoteCreated={() => go('quotes')}
        />
      )}
      {page === 'quotes' && (
        <>
          {canSales && link('New quotation', 'newQuote', '')}
          <QuotationRegister
            data={data.workflow}
            products={data.products}
            balances={data.balances}
            locations={data.locations}
            client={client}
            perform={perform}
            busy={busy}
            openOrder={viewOrder}
            view={record ? 'detail' : 'list'}
            quoteId={record}
            onOpen={(id) => go('quotes', '', id)}
          />
        </>
      )}
      {detail && order && (
        <>
          <OrderDetail
            view={detail}
            workflow={data.workflow}
            holds={data.holds}
            testingActor={testing ? actor : null}
            order={order}
            lines={lines}
            products={data.products}
            balances={data.balances}
            locations={data.locations}
            customer={customer}
            payments={payments}
            reservations={holds}
            deliveries={shipments}
            evidence={data.evidence}
            refunds={refunds}
            canViewPaymentEvidence={canFinance || ['admin', 'manager'].includes(profile.role)}
            onNavigate={nextOrderAction}
          />
          {page === 'order' &&
            <nav className="sale-order-tabs" aria-label="Order sections">{cards([
              ['Payments', 'orderPayments'],
              ['Reservation', 'orderReservations'],
              ['Deliveries', 'orderDeliveries'],
              ['History', 'history'],
              ['Documents', 'documents'],
            ])}</nav>}
          {page === 'orderPayments' && (
            <div className="live-actions">
              {canFinance &&
                (order.balance_due ?? 0) > 0 &&
                !['cancelled', 'refunded', 'delivered'].includes(order.status) &&
                link('Record payment', 'payment')}
              {refundOrders.some((o) => o.id === order.id) &&
                canFinance &&
                link('Refund and cancel', 'refund')}
              {link('Payment proof', 'paymentProof')}
            </div>
          )}
          {page === 'orderReservations' && (
            <div className="live-actions">
              {canSales &&
                order.paid_amount > 0 &&
                !['delivered', 'cancelled', 'refunded'].includes(order.status) &&
                link('Reserve stock', 'reserve')}
              {holds
                .filter((h) => h.status === 'active')
                .map((h) => (
                  <span key={h.id}>
                    {link('Extend ' + product(h.product_id), 'extend', orderId, h.id)}
                    {Date.parse(h.expires_at) <= Date.now() &&
                      link('Release expired hold', 'release', orderId, h.id)}
                  </span>
                ))}
            </div>
          )}
        </>
      )}
      {['payment', 'refund', 'reserve', 'extend', 'release'].includes(page) &&
        (orderId ? (
          <OrderTasks
            page={page}
            data={data}
            orderId={orderId}
            record={record}
            client={client}
            perform={perform}
            busy={busy}
            canFinance={canFinance}
            canSales={canSales}
          />
        ) : (
          selectOrder(
            page,
            page === 'payment'
              ? activeOrders.filter((o) => (o.balance_due ?? 0) > 0)
              : page === 'refund'
                ? refundOrders
                : activeOrders,
          )
        ))}
      {page === 'reservations' &&
        records(
          ['Order', 'Product', 'Area', 'Still held', 'Status', 'Review', ''],
          holds.map((h) => ({
            id: h.id,
            cells: [
              orderNumber(h.order_id),
              product(h.product_id),
              area(h.location_id),
              h.status === 'active' ? h.quantity : 0,
              reservationLabel(h),
              etTime(h.review_at),
              link('View reservation', 'orderReservations', h.order_id),
            ],
          })),
        )}
    </>
  );
}
