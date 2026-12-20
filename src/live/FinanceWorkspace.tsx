import type { ReactNode } from 'react';
import type { Data } from './LiveApp';
import type { WorkspaceRoute, WorkspacePage } from './workspaceRoute';
import { WorkspaceRecords } from './WorkspaceRecords';
import { type Client, type Perform } from './workflowForms';
import { etTime, etDay, money, financeSummary } from './workflowPresentation';
import { EvidenceAttachment } from './EvidenceAttachment';
type Navigation = (page: WorkspacePage, order?: string, record?: string) => void;

export function FinanceWorkspace({
  data,
  route,
  go,
  client,
  perform,
  busy,
  canFinance,
  canStock,
  actor,
}: {
  data: Data;
  route: WorkspaceRoute;
  go: Navigation;
  client: Client;
  perform: Perform;
  busy: boolean;
  canFinance: boolean;
  canStock: boolean;
  actor: string;
}) {
  const { page, order: orderId } = route;
  const payments = data.payments.filter((p) => !orderId || p.order_id === orderId);
  const refunds = data.refunds.filter((r) => !orderId || r.order_id === orderId);
  const shipments = data.deliveries.filter((v) => !orderId || v.order_id === orderId);
  const activeOrders = data.orders.filter((o) => !['delivered', 'cancelled', 'refunded'].includes(o.status));
  const awaitingPayment = activeOrders.filter((order) => (order.balance_due ?? 0) > 0);
  const collectedToday = data.payments.filter((payment) => etDay(new Date(payment.created_at)) === etDay())
    .reduce((total, payment) => total + payment.amount, 0);
  const orderNumber = (id: string) => data.orders.find((o) => o.id === id)?.order_number ?? 'Order';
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
  const records = (headers: string[], rows: { id: string; cells: ReactNode[] }[]) => (
    <WorkspaceRecords headers={headers} rows={rows} />
  );
  const evidence = (kind: 'payment' | 'handover') => (
    <EvidenceAttachment
      kind={kind}
      choices={
        kind === 'payment'
          ? payments.map((p) => ({ id: p.id, label: orderNumber(p.order_id) + ' · ' + p.reference_no }))
          : shipments
              .filter((v) => v.delivery_status === 'delivered')
              .map((v) => ({ id: v.id, label: orderNumber(v.order_id) + ' · ' + v.signed_reference }))
      }
      evidence={data.evidence.filter((e) =>
        kind === 'payment'
          ? payments.some((p) => p.id === e.payment_id)
          : shipments.some((v) => v.id === e.delivery_id),
      )}
      canUpload={kind === 'payment' ? canFinance : canStock}
      busy={busy}
      client={client}
      userId={actor}
      perform={perform}
    />
  );

  return (
    <>
      {page === 'finance' && (
        <>
          <div className="sale-list-metrics" aria-label="Finance overview">
            <div><span>Awaiting payment</span><strong>{awaitingPayment.length}</strong></div>
            <div><span>Open balance</span><strong>{money(awaitingPayment.reduce((total, order) => total + (order.balance_due ?? 0), 0))}</strong></div>
            <div><span>Payments today</span><strong>{money(collectedToday)}</strong></div>
          </div>
          {cards([
            ['Record payment', 'payment'],
            ['Payment records', 'paymentLedger'],
            ['Refunds and cancellations', 'refund'],
            ['Refund records', 'refundLedger'],
            ['Payment proof', 'paymentProof'],
          ])}
          {records(
            ['Order', 'Customer', 'Payment status', 'Balance', ''],
            awaitingPayment
              .map((o) => ({
                id: o.id,
                cells: [
                  o.order_number,
                  data.customers.find((c) => c.id === o.customer_id)?.full_name,
                  financeSummary(
                    o,
                    data.payments.filter((p) => p.order_id === o.id),
                    data.refunds.filter((r) => r.order_id === o.id),
                  ).clearance,
                  money(o.balance_due ?? 0),
                  link('Record payment', 'payment', o.id),
                ],
              })),
          )}
        </>
      )}
      {page === 'paymentLedger' &&
        records(
          ['Order', 'Amount', 'Method', 'Reference', 'Recorded', ''],
          payments.map((p) => ({
            id: p.id,
            cells: [
              orderNumber(p.order_id),
              money(p.amount),
              p.payment_method.replaceAll('_', ' '),
              p.reference_no,
              etTime(p.created_at),
              link('View order', 'order', p.order_id),
            ],
          })),
        )}
      {page === 'refundLedger' &&
        records(
          ['Order', 'Amount', 'Reference', 'Reason', 'Recorded'],
          refunds.map((r) => ({
            id: r.id,
            cells: [orderNumber(r.order_id), money(r.amount), r.reference_no, r.reason, etTime(r.created_at)],
          })),
        )}
      {page === 'paymentProof' && evidence('payment')}
      {page === 'documents' && (
        <>
          {payments.length > 0 && evidence('payment')}
          {shipments.some((v) => v.delivery_status === 'delivered') && evidence('handover')}
          {!payments.length && !shipments.some((v) => v.delivery_status === 'delivered') && (
            <p>No documents recorded for this order.</p>
          )}
        </>
      )}
    </>
  );
}
