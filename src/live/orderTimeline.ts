import type { Tables } from '../types/database.generated';
import type { WorkflowData } from './workflowData';
import { auditInfo, etTime as date, money, originalHold } from './workflowPresentation';

type Input = {
  order: Tables<'sales_orders'>;
  lines: Tables<'sales_order_lines'>[];
  payments: Tables<'payments'>[];
  reservations: Tables<'reservations'>[];
  deliveries: Tables<'deliveries'>[];
  refunds: Tables<'refunds'>[];
  workflow: WorkflowData;
  holds: Tables<'stock_movements'>[];
  testingActor: string | null;
  productById: Map<string, Tables<'products'>>;
  locationById: Map<string, string>;
};
const label = (value: string) => value.replaceAll('_', ' ');
export function orderTimeline({
  order,
  lines,
  payments,
  reservations,
  deliveries,
  refunds,
  workflow,
  holds,
  testingActor,
  productById,
  locationById,
}: Input) {
  const quote = workflow.quotes.find((q) => q.order_id === order.id);
  const batches = workflow.batches.filter((b) => b.order_id === order.id);
  let runningCents = 0;
  const recordedPayments = [...payments].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const paidEvents = recordedPayments.flatMap((p) => {
    runningCents += Math.round(p.amount * 100);
    const full = runningCents === Math.round(order.total_amount * 100);
    const detail = money(p.amount) + ' · ' + label(p.payment_method) + ' · ' + p.reference_no;
    return [
      {
        key: 'pay-' + p.id,
        at: p.created_at,
        title: full ? 'Final payment recorded' : 'Finance payment recorded',
        detail,
      },
      ...(full
        ? [{ key: 'clear-' + p.id, at: p.created_at, title: 'Financially cleared', detail: p.reference_no }]
        : []),
    ];
  });
  const entityIds = new Set([
    order.id,
    quote?.id,
    ...reservations.map((r) => r.id),
    ...deliveries.map((d) => d.id),
    ...batches.map((b) => b.id),
  ]);
  const titles: Record<string, string> = {
    QUOTATION_CREATED: 'Quotation created',
    QUOTATION_SENT: 'Quotation sent',
    QUOTATION_ACCEPTED: 'Quotation accepted',
    QUOTATION_CONVERTED: 'Quotation converted',
    RESERVATION_EXTENDED: 'Reservation extended',
    DELIVERY_FAILED: 'Delivery failed',
    DELIVERY_TRANSPORT_ASSIGNED: 'Transport assigned',
    ORDER_REFUNDED_CANCELLED: 'Order cancelled after refund',
    PICKING_STARTED: 'Picking started',
    PREPARATION_INSPECTION_FAILED: 'Inspection failed',
    PREPARATION_INSPECTED: 'Inspection passed',
    PREPARATION_READY: 'Packing completed · ready',
    PREPARATION_ASSIGNED: 'Driver assigned',
    PREPARATION_PICKED_UP: 'Driver pickup confirmed',
    PREPARATION_VOID: 'Preparation withdrawn',
    HANDOVER_DOCUMENT_RECORDED: 'Signed document attached',
  };
  const auditEvents = workflow.audit
    .filter((e) => e.entity_id && entityIds.has(e.entity_id) && titles[e.action])
    .map((e) => {
      const v = auditInfo(e);
      return {
        key: e.id,
        at: e.created_at,
        title: titles[e.action],
        detail:
          [
            v.reference,
            v.reason,
            v.notes,
            v.driver,
            v.carrier,
            v.quantity && v.quantity + ' units',
            v.review_at && 'Review ' + date(String(v.review_at)),
            v.expires_at && 'Expires ' + date(String(v.expires_at)),
            (testingActor && e.actor_id === testingActor) || v.shared_test === true
              ? 'Shared testing record'
              : e.actor_id,
          ]
            .filter(Boolean)
            .join(' · ') || order.order_number,
      };
    });
  const signed = deliveries.filter((d) => d.delivery_status === 'delivered' && d.delivered_at);
  const lastSigned = signed.map((d) => d.delivered_at!).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const fullyHandedOver =
    lines.length > 0 &&
    lines.every(
      (l) =>
        signed.filter((d) => d.line_id === l.id).reduce((s, d) => s + (d.quantity ?? 0), 0) === l.quantity,
    );
  return [
    { key: `order-${order.id}`, at: order.created_at, title: 'Order created', detail: order.order_number },
    ...paidEvents,
    ...auditEvents,
    ...reservations.map((item) => ({
      key: `hold-${item.id}`,
      at: item.created_at,
      title: 'Reservation created',
      detail: [
        productById.get(item.product_id)?.name,
        locationById.get(item.location_id),
        originalHold(item, order.order_number, workflow.audit, holds) != null
          ? String(originalHold(item, order.order_number, workflow.audit, holds)) + ' units'
          : '',
        item.id,
      ]
        .filter(Boolean)
        .join(' · '),
    })),
    ...reservations
      .filter((item) => item.released_at)
      .map((item) => ({
        key: `hold-release-${item.id}`,
        at: item.released_at!,
        title: item.status === 'fulfilled' ? 'Reservation fulfilled' : 'Reservation released',
        detail: [
          productById.get(item.product_id)?.name,
          label(item.status),
          holds.find((m) => m.reference_no === item.id && m.movement_type === 'reservation_release')?.reason,
          item.id,
        ]
          .filter(Boolean)
          .join(' · '),
      })),
    ...refunds.map((item) => ({
      key: `refund-${item.id}`,
      at: item.created_at,
      title: 'Finance refund recorded',
      detail: [money(item.amount), item.reference_no, item.reason].filter(Boolean).join(' · '),
    })),
    ...deliveries.flatMap((item) => [
      ...(item.dispatch_date
        ? [
            {
              key: 'dispatch-' + item.id,
              at: item.dispatch_date,
              title: 'Item dispatched',
              detail:
                (productById.get(item.product_id ?? '')?.sku ?? 'SKU unavailable') +
                ' · ' +
                (item.quantity ?? 'Unknown') +
                ' units · ' +
                item.id,
            },
          ]
        : []),
      ...(item.delivered_at
        ? [
            {
              key: `handover-${item.id}`,
              at: item.delivered_at,
              title: item.signed_reference ? 'Signed handover' : 'Delivery recorded',
              detail: `${item.signed_by ?? item.recipient_name} · ${item.signed_reference ?? 'Reference not recorded'}`,
            },
          ]
        : []),
      ...(item.returned_at
        ? [
            {
              key: `return-${item.id}`,
              at: item.returned_at,
              title: 'Returned for review',
              detail: 'Item received into quarantine',
            },
          ]
        : []),
    ]),
    ...(order.status === 'delivered' && fullyHandedOver && lastSigned
      ? [
          {
            key: 'complete-' + order.id,
            at: lastSigned,
            title: 'Delivery completed',
            detail: order.order_number + ' · All ordered units signed for',
          },
        ]
      : []),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}
