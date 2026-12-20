import { useState } from 'react';
import type { Data } from './LiveApp';
import { WorkspaceRecords } from './WorkspaceRecords';
import { money, etTime, etDay } from './workflowPresentation';
import type { WorkspacePage } from './workspaceRoute';

export function WorkspaceReports({
  data,
  location,
  navigate,
}: {
  data: Data;
  location: string;
  navigate: (page: WorkspacePage) => void;
}) {
  const [day, setDay] = useState(etDay);
  const rows = data.balances.filter((b) => location === 'all' || b.location_id === location);
  const outstanding = data.orders
    .filter((o) => (location === 'all' || o.location_id === location) && !['delivered', 'cancelled', 'refunded'].includes(o.status))
    .reduce((s, o) => s + (o.balance_due ?? 0), 0);
  const inArea = (orderId: string) => location === 'all' || data.orders.some((order) => order.id === orderId && order.location_id === location);
  const placedToday = data.orders.filter((order) => (location === 'all' || order.location_id === location) && etDay(new Date(order.created_at)) === day);
  const collectedToday = data.payments.filter((payment) => inArea(payment.order_id) && etDay(new Date(payment.created_at)) === day);
  const refundedToday = data.refunds.filter((refund) => inArea(refund.order_id) && etDay(new Date(refund.created_at)) === day);
  const unavailable = data.products.filter((product) => product.is_active &&
    rows.filter((balance) => balance.product_id === product.id)
      .reduce((total, balance) => total + balance.sellable_on_hand - balance.active_reserved, 0) <= 0);
  return (
    <>
      <section className="live-card workspace-daily-report">
        <div className="workspace-report-heading"><div><h2>Daily activity</h2><p>Figures for the selected stock area, using Ethiopia time.</p></div>
          <label className="live-field"><span>Report date</span><input type="date" value={day} onChange={(event) => setDay(event.target.value)} /></label></div>
        <div className="metrics-grid">
          <div className="metric-card"><div className="metric-title">Orders placed</div><div className="metric-value">{placedToday.length}</div></div>
          <div className="metric-card"><div className="metric-title">Payments recorded</div><div className="metric-value live-money-metric">{money(collectedToday.reduce((total, payment) => total + payment.amount, 0))}</div></div>
          <div className="metric-card"><div className="metric-title">Refunds recorded</div><div className="metric-value live-money-metric">{money(refundedToday.reduce((total, refund) => total + refund.amount, 0))}</div></div>
        </div>
      </section>
      <div className="workspace-menu">
        {(
          [
            ['Work queues', 'queues'],
            ['Transaction reviews', 'issues'],
            ['Payment records', 'paymentLedger'],
            ['Refund records', 'refundLedger'],
            ['Receipt records', 'receipts'],
          ] as const
        ).map(([title, page]) => (
          <button key={page} onClick={() => navigate(page)}>
            {title}
            <span aria-hidden="true">→</span>
          </button>
        ))}
      </div>
      <div className="metrics-grid">
        <div className="metric-card">
          <div className="metric-title">Sellable stock in this view</div>
          <div className="metric-value">{rows.reduce((s, b) => s + b.sellable_on_hand, 0)}</div>
        </div>
        <div className="metric-card">
          <div className="metric-title">Reserved units in this view</div>
          <div className="metric-value">{rows.reduce((s, b) => s + b.active_reserved, 0)}</div>
        </div>
        <div className="metric-card">
          <div className="metric-title">Open receivables in this view</div>
          <div className="metric-value live-money-metric">{money(outstanding)}</div>
        </div>
      </div>
      <h2>Stock by area</h2>
      <WorkspaceRecords
        headers={['Area', 'Sellable', 'Reserved', 'Available', 'Quarantine']}
        rows={data.locations
          .filter((l) => location === 'all' || l.id === location)
          .map((l) => {
            const balances = rows.filter((b) => b.location_id === l.id);
            const stock = balances.reduce((s, b) => s + b.sellable_on_hand, 0),
              reserved = balances.reduce((s, b) => s + b.active_reserved, 0);
            return {
              id: l.id,
              cells: [
                l.name,
                stock,
                reserved,
                stock - reserved,
                balances.reduce((s, b) => s + b.quarantine_count, 0),
              ],
            };
          })}
      />
      <h2>Products with no available stock</h2>
      <WorkspaceRecords
        headers={['SKU', 'Product', 'Available', 'Action']}
        rows={unavailable.map((product) => ({ id: product.id, searchText: `${product.sku} ${product.name}`,
          cells: [product.sku, product.name, 0, <button type="button" onClick={() => navigate('catalogue')}>Open catalogue</button>] }))}
        searchLabel="Find product or SKU"
        empty="All active products have available stock in this view."
      />
      <h2>Five most recent stock movements</h2>
      <WorkspaceRecords
        headers={['Date', 'Product', 'Movement', 'Quantity', 'Reference']}
        searchLabel="Find among these movements"
        rows={data.movements.map((m) => ({
          id: m.id,
          searchText: `${m.reference_no ?? ''} ${m.movement_type} ${data.products.find((p) => p.id === m.product_id)?.sku ?? ''}`,
          cells: [
            etTime(m.created_at),
            data.products.find((p) => p.id === m.product_id)?.sku,
            m.movement_type.replaceAll('_', ' '),
            m.quantity,
            m.reference_no,
          ],
        }))}
      />
    </>
  );
}
