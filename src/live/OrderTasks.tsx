import type { Data } from './LiveApp';
import { Field, Select, FixedRecord, WorkflowForm, val, type Client, type Perform } from './workflowForms';
import { money, etTime } from './workflowPresentation';
import type { WorkspacePage } from './workspaceRoute';
import type { Enums } from '../types/database.generated';

const future = (days: number) =>
  new Date(Date.now() + days * 86400000 + 3 * 3600000).toISOString().slice(0, 16);
const local = (v: string) => new Date(Date.parse(v) + 3 * 3600000).toISOString().slice(0, 16);
const timestamp = (v: string) => new Date(v + '+03:00').toISOString();
export function OrderTasks({
  page,
  data,
  orderId,
  record,
  client,
  perform,
  busy,
  canFinance,
  canSales,
}: {
  page: WorkspacePage;
  data: Data;
  orderId: string;
  record: string;
  client: Client;
  perform: Perform;
  busy: boolean;
  canFinance: boolean;
  canSales: boolean;
}) {
  const o = data.orders.find((o) => o.id === orderId);
  const hold = data.reservations.find((h) => h.id === record && h.order_id === orderId);
  const lines = data.lines.filter((l) => l.order_id === orderId);
  const product = (id: string) => {
    const p = data.products.find((p) => p.id === id);
    return p ? p.sku + ' · ' + p.name : 'Product';
  };
  const closed = o && ['cancelled', 'refunded', 'delivered'].includes(o.status);
  if (!o) return <p className="live-empty">Order could not be found. Return to Sales and select an order.</p>;
  const reference = <FixedRecord name="order" label={o.order_number} value={o.id} />;
  if (page === 'payment' && canFinance && !closed && (o.balance_due ?? 0) > 0)
    return (
      <section className="live-card">
        <h3>Record payment</h3>
        <WorkflowForm
          perform={perform}
          success="Payment recorded by Finance."
          save={(f) =>
            client.rpc('erp_record_payment', {
              p_order_id: o.id,
              p_amount: Number(val(f, 'amount')),
              p_method: val(f, 'method') as Enums<'payment_method'>,
              p_reference: val(f, 'reference'),
            })
          }
        >
          {reference}
          <p>Balance due {money(o.balance_due ?? 0)}</p>
          <p>Verify the money received before recording it.</p>
          <Field
            label="Amount in ETB"
            name="amount"
            type="number"
            min="0.01"
            max={String(o.balance_due)}
            step="0.01"
          />
          <Select
            label="Payment method"
            name="method"
            options={['cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card'].map((value) => ({
              value,
              label: value.replaceAll('_', ' '),
            }))}
          />
          <Field label="Verified payment reference" name="reference" />
          <button className="live-primary" disabled={busy}>
            Record payment
          </button>
        </WorkflowForm>
      </section>
    );
  if (page === 'refund' && canFinance && o.paid_amount > 0 && !closed)
    return (
      <section className="live-card">
        <h3>Refund and cancellation</h3>
        <WorkflowForm
          perform={perform}
          success="Refund and cancellation recorded."
          save={(f) =>
            client.rpc('erp_refund_cancel_order', {
              p_order_id: o.id,
              p_reason: val(f, 'reason'),
              p_reference: val(f, 'reference'),
            })
          }
        >
          {reference}
          <p>
            Record the full refund after confirming it was sent. Every released item must first return
            unsigned to quarantine.
          </p>
          <Field label="Reason agreed with customer" name="reason" />
          <Field label="Refund transaction reference" name="reference" />
          <button disabled={busy}>Record full refund and cancel</button>
        </WorkflowForm>
      </section>
    );
  if (page === 'reserve' && canSales && !closed && o.paid_amount > 0)
    return (
      <section className="live-card">
        <h3>Reserve stock</h3>
        <WorkflowForm
          perform={perform}
          success="Stock reserved."
          save={(f) =>
            client.rpc('erp_create_reservation', {
              p_line_id: val(f, 'line'),
              p_location_id: val(f, 'location'),
              p_quantity: Number(val(f, 'quantity')),
              p_review_at: timestamp(val(f, 'review')),
              p_expires_at: timestamp(val(f, 'expiry')),
            })
          }
        >
          {reference}
          {lines.length === 1 ? (
            <FixedRecord name="line" value={lines[0].id} label={product(lines[0].product_id)} />
          ) : (
            <Select
              label="Order item"
              name="line"
              options={lines.map((l) => ({ value: l.id, label: product(l.product_id) }))}
            />
          )}
          <Select
            label="Stock area"
            name="location"
            options={data.locations.filter((l) => l.is_active).map((l) => ({ value: l.id, label: l.name }))}
          />
          <Field label="Quantity" name="quantity" type="number" min="1" />
          <Field
            label="Review with customer (EAT)"
            name="review"
            type="datetime-local"
            defaultValue={future(3)}
          />
          <Field
            label="Agreed decision date (EAT)"
            name="expiry"
            type="datetime-local"
            defaultValue={future(5)}
          />
          <button disabled={busy}>Reserve stock</button>
        </WorkflowForm>
      </section>
    );
  if (page === 'extend' && canSales && hold?.status === 'active')
    return (
      <section className="live-card">
        <h3>Extend reservation</h3>
        <WorkflowForm
          perform={perform}
          success="Reservation extension recorded."
          save={(f) =>
            client.rpc('erp_extend_reservation', {
              p_reservation_id: hold.id,
              p_review_at: timestamp(val(f, 'review')),
              p_expires_at: timestamp(val(f, 'expiry')),
              p_reason: val(f, 'reason'),
            })
          }
        >
          {reference}
          <p>
            {product(hold.product_id)} · {hold.quantity} held
          </p>
          <Field
            label="New review date (EAT)"
            name="review"
            type="datetime-local"
            defaultValue={local(hold.review_at ?? hold.expires_at)}
          />
          <Field
            label="New agreed date (EAT)"
            name="expiry"
            type="datetime-local"
            defaultValue={local(hold.expires_at)}
          />
          <Field label="Reason agreed with customer" name="reason" />
          <button disabled={busy}>Extend reservation</button>
        </WorkflowForm>
      </section>
    );
  if (page === 'release' && canSales && hold?.status === 'active')
    return (
      <section className="live-card">
        <h3>Release expired hold</h3>
        <WorkflowForm
          perform={perform}
          success="Expired hold released. Finance resolves the deposit separately."
          save={(f) =>
            client.rpc('erp_release_expired_reservation', {
              p_reservation_id: hold.id,
              p_reason: val(f, 'reason'),
            })
          }
        >
          {reference}
          <p>
            {hold.quantity} × {product(hold.product_id)} · Expired {etTime(hold.expires_at)}
          </p>
          <Field label="Customer discussion and release reason" name="reason" />
          <button disabled={busy || Date.parse(hold.expires_at) > Date.now()}>Release expired hold</button>
        </WorkflowForm>
      </section>
    );
  return (
    <p className="live-empty">
      This action is unavailable for the current order or operator. Review its current status.
    </p>
  );
}
