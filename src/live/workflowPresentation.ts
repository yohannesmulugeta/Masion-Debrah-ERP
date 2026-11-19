import type { Tables } from '../types/database.generated';

const et = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Addis_Ababa',
  dateStyle: 'medium',
  timeStyle: 'short',
});
export const etTime = (v?: string | null) => (v ? et.format(new Date(v)) + ' EAT' : '—');
export const etDay = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
export const money = (n: number) => n.toLocaleString('en-ET', { style: 'currency', currency: 'ETB' });
export const quoteStatus = (q: Pick<Tables<'erp_quotations'>, 'status' | 'valid_until'>, today = etDay()) =>
  ['draft', 'sent', 'accepted'].includes(q.status) && q.valid_until < today ? 'expired' : q.status;

export function reservationLabel(
  r: Pick<Tables<'reservations'>, 'status' | 'expires_at' | 'review_at'>,
  now = Date.now(),
) {
  if (r.status === 'fulfilled') return 'Fulfilled';
  if (r.status !== 'active') return 'Released';
  if (Date.parse(r.expires_at) <= now) return 'Expired · release decision';
  if (r.review_at && Date.parse(r.review_at) <= now) return 'Review due';
  if (Date.parse(r.expires_at) <= now + 86400000) return 'Expiring within 24 hours';
  return 'Active';
}
export function financeSummary(
  order: Pick<Tables<'sales_orders'>, 'total_amount' | 'paid_amount' | 'status'>,
  payments: { amount: number }[],
  refunds: { amount: number }[],
) {
  const cents = (n: number) => Math.round(n * 100);
  const gross = payments.reduce((n, p) => n + cents(p.amount), 0);
  const refunded = refunds.reduce((n, r) => n + cents(r.amount), 0);
  const net = gross - refunded;
  const closed = ['cancelled', 'refunded'].includes(order.status);
  const due = closed ? 0 : cents(order.total_amount) - net;
  const clearance = closed
    ? 'Cancelled / refunded'
    : gross !== cents(order.paid_amount)
      ? 'Review payment ledger'
      : due === 0
        ? 'Fully paid'
        : net > 0
          ? 'Partially paid'
          : 'Awaiting payment';
  return { gross: gross / 100, refunded: refunded / 100, net: net / 100, due: due / 100, clearance };
}
export function auditInfo(e: Tables<'audit_events'>) {
  const info = e.new_values;
  return info && typeof info === 'object' && !Array.isArray(info) ? info : {};
}
export function originalHold(
  r: Tables<'reservations'>,
  orderNumber: string,
  events: Tables<'audit_events'>[],
  movements: Tables<'stock_movements'>[],
) {
  const creation = events.find((e) => e.entity_id === r.id && e.action === 'RESERVATION_CREATED');
  const qty = creation && auditInfo(creation).quantity;
  if (typeof qty === 'number') return qty;
  const matching = movements.filter(
    (m) =>
      m.movement_type === 'reservation_hold' &&
      m.reference_no === orderNumber &&
      m.source_location_id === r.location_id &&
      m.product_id === r.product_id &&
      m.created_at === r.created_at,
  );
  return matching.length === 1 ? matching[0].quantity : null;
}
