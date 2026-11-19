import type { Data } from './LiveApp';
import { WorkspaceRecords } from './WorkspaceRecords';
import { money, etTime } from './workflowPresentation';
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
  const rows = data.balances.filter((b) => location === 'all' || b.location_id === location);
  const outstanding = data.orders
    .filter((o) => !['delivered', 'cancelled', 'refunded'].includes(o.status))
    .reduce((s, o) => s + (o.balance_due ?? 0), 0);
  return (
    <>
      <div className="workspace-menu">
        {(
          [
            ['Work queues', 'queues'],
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
          <div className="metric-title">Open receivables across all areas</div>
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
      <h2>Recent stock movements</h2>
      <WorkspaceRecords
        headers={['Date', 'Product', 'Movement', 'Quantity', 'Reference']}
        rows={data.movements.map((m) => ({
          id: m.id,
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
