import { useRef, useState } from 'react';
import type { Tables, Json } from '../types/database.generated';
import { Field, Select, WorkflowForm, val, type Client, type Perform, type Option } from './workflowForms';
import { etTime } from './workflowPresentation';
import { evidenceTypes } from './evidenceTypes';

type Batch = Tables<'erp_preparations'>;
const stages: Record<string, string> = {
  picking: 'Awaiting inspection',
  inspection_failed: 'Inspection failed · review',
  inspected: 'Awaiting packing',
  ready: 'Packed · ready for driver',
  assigned: 'Driver assigned',
  picked_up: 'Pickup confirmed · ready for dispatch',
  dispatched: 'Dispatched',
  void: 'Voided',
};

export function PreparationWorkspace({
  orders,
  lines,
  products,
  areas,
  balances,
  deliveries,
  batches,
  client,
  perform,
  busy,
  actor,
  orderId,
}: {
  orders: Tables<'sales_orders'>[];
  lines: Tables<'sales_order_lines'>[];
  products: Tables<'products'>[];
  areas: Option[];
  balances: Tables<'stock_balances'>[];
  deliveries: Tables<'deliveries'>[];
  batches: Batch[];
  client: Client;
  perform: Perform;
  busy: boolean;
  actor: string;
  orderId: string;
}) {
  const [lineId, setLine] = useState('');
  const key = useRef(crypto.randomUUID());
  const uploadedDocuments = useRef(new WeakMap<File, { deliveryId: string; path: string }>());
  const product = (id: string) => products.find((p) => p.id === id);
  const order = (id: string) => orders.find((o) => o.id === id)?.order_number ?? id;
  const remaining = (line: Tables<'sales_order_lines'>) =>
    line.quantity -
    deliveries
      .filter((d) => d.line_id === line.id && d.delivery_status !== 'returned_for_review')
      .reduce((s, d) => s + (d.quantity ?? 0), 0) -
    batches
      .filter((b) => b.line_id === line.id && !['void', 'dispatched'].includes(b.stage))
      .reduce((s, b) => s + b.quantity, 0);
  const eligible = lines.filter(
    (l) =>
      orders.some(
        (o) =>
          o.id === l.order_id &&
          o.balance_due === 0 &&
          !['cancelled', 'refunded', 'delivered'].includes(o.status),
      ) && remaining(l) > 0,
  );
  const line = eligible.find((l) => l.id === lineId);
  const ordered = [...eligible].sort(
    (a, b) => Number(b.order_id === orderId) - Number(a.order_id === orderId),
  );
  const work = (id: string, action: string, details: Json) =>
    client.rpc('erp_prepare_batch', { p_id: id, p_action: action, p_details: details });
  return (
    <section className="live-card">
      <h3>Picking and dispatch preparation</h3>
      <details open={!!orderId}>
        <summary>Start a pick list</summary>
        <WorkflowForm
          perform={perform}
          success="Pick list started."
          save={async (f) => {
            const result = await client.rpc('erp_pick_batch', {
              p_id: key.current,
              p_line: val(f, 'line'),
              p_source: val(f, 'source'),
              p_quantity: Number(val(f, 'quantity')),
              p_address: val(f, 'address'),
              p_recipient: val(f, 'recipient'),
              p_phone: val(f, 'phone'),
            });
            if (!result.error) {
              key.current = crypto.randomUUID();
              setLine('');
            }
            return result;
          }}
        >
          <label className="live-field">
            Fully paid order item
            <select name="line" required value={line?.id ?? ''} onChange={(e) => setLine(e.target.value)}>
              <option value="">Choose…</option>
              {ordered.map((l) => (
                <option key={l.id} value={l.id}>
                  {order(l.order_id)} · {product(l.product_id)?.sku} · {product(l.product_id)?.name} ·{' '}
                  {remaining(l)} to prepare
                </option>
              ))}
            </select>
          </label>
          <div className="live-grid">
            <Select
              label="Source and unreserved stock"
              name="source"
              options={areas.map((a) => {
                const b = balances.find(
                  (b) => b.location_id === a.value && b.product_id === line?.product_id,
                );
                return {
                  ...a,
                  label:
                    a.label +
                    ' · ' +
                    ((b?.sellable_on_hand ?? 0) - (b?.active_reserved ?? 0)) +
                    ' unreserved',
                };
              })}
            />
            <Field
              label="Pick quantity"
              name="quantity"
              type="number"
              min="1"
              max={String(line ? remaining(line) : 1)}
            />
            <Field label="Requested destination" name="address" />
            <Field label="Intended recipient" name="recipient" />
            <Field label="Recipient phone" name="phone" />
          </div>
          <button disabled={busy || !line}>Confirm pick quantity</button>
        </WorkflowForm>
      </details>
      {!batches.length && <p className="live-empty">No preparation batches.</p>}
      {batches.map((b) => {
        const l = lines.find((l) => l.id === b.line_id);
        const p = l && product(l.product_id);
        const delivery = deliveries.find((d) => d.id === b.delivery_id);
        return (
          <details key={b.id} id={'batch-' + b.id} className="live-order-panel">
            <summary>
              {order(b.order_id)} · {p?.sku} · {b.quantity} · {stages[b.stage]}
            </summary>
            <p>
              {p?.name} · {areas.find((a) => a.value === b.source_id)?.label} → {b.address} · {b.recipient}{' '}
              {b.phone}
            </p>
            <p>
              Picked {etTime(b.created_at)} · Batch {b.id}
            </p>
            {b.inspection_notes && <p>Inspection · {b.inspection_notes}</p>}
            {b.packed_at && (
              <p>
                Packed {b.packed_quantity} · {etTime(b.packed_at)} · {b.packing_notes} {b.packing_reference}
              </p>
            )}
            {b.driver && (
              <p>
                Driver {b.driver} · {b.driver_phone} · {b.vehicle} · {b.planned_date} · {b.delivery_notes}
              </p>
            )}
            {b.pickup_at && (
              <p>
                Warehouse handover · {etTime(b.pickup_at)} · {b.pickup_reference}
              </p>
            )}
            {['picking', 'inspection_failed'].includes(b.stage) && (
              <WorkflowForm
                perform={perform}
                success="Inspection recorded."
                save={(f) =>
                  work(b.id, 'inspect', {
                    product: f.has('product'),
                    quantity: f.has('quantity'),
                    condition: f.has('condition'),
                    packaging: f.has('packaging'),
                    notes: val(f, 'notes'),
                  })
                }
              >
                <fieldset>
                  <legend>Inspection checklist</legend>
                  {Object.entries({
                    product: 'Correct SKU',
                    quantity: 'Correct quantity',
                    condition: 'Visible condition acceptable',
                    packaging: 'Packaging condition acceptable',
                  }).map(([k, v]) => (
                    <label key={k} className="live-stock-plan">
                      <input type="checkbox" name={k} />
                      {v}
                    </label>
                  ))}
                </fieldset>
                <Field label="Inspection notes (explain any failure)" name="notes" required={false} />
                <button disabled={busy}>Record inspection</button>
              </WorkflowForm>
            )}
            {b.stage === 'inspected' && (
              <WorkflowForm
                perform={perform}
                success="Packing confirmed."
                save={(f) =>
                  work(b.id, 'pack', {
                    quantity: Number(val(f, 'quantity')),
                    notes: val(f, 'notes'),
                    reference: val(f, 'reference'),
                  })
                }
              >
                <Field
                  label="Packed quantity"
                  name="quantity"
                  type="number"
                  min="1"
                  max={String(b.quantity)}
                  defaultValue={String(b.quantity)}
                />
                <Field label="Packaging notes" name="notes" required={false} />
                <Field label="Packing reference (optional)" name="reference" required={false} />
                <button disabled={busy}>Mark packed and ready</button>
              </WorkflowForm>
            )}
            {b.stage === 'ready' && (
              <WorkflowForm
                perform={perform}
                success="Driver assigned."
                save={(f) =>
                  work(b.id, 'assign', {
                    driver: val(f, 'driver'),
                    phone: val(f, 'phone'),
                    vehicle: val(f, 'vehicle'),
                    date: val(f, 'date'),
                    notes: val(f, 'notes'),
                  })
                }
              >
                <div className="live-grid">
                  <Field label="Driver or collector" name="driver" />
                  <Field label="Contact number" name="phone" />
                  <Field label="Vehicle (optional)" name="vehicle" required={false} />
                  <Field label="Assigned delivery date" name="date" type="date" />
                  <Field label="Delivery notes" name="notes" required={false} />
                </div>
                <button disabled={busy}>Assign driver</button>
              </WorkflowForm>
            )}
            {b.stage === 'assigned' && (
              <WorkflowForm
                perform={perform}
                success="Driver pickup acknowledged and dispatch posted."
                save={(f) =>
                  work(b.id, 'pickup', { reference: val(f, 'reference'), acknowledged: f.has('ack') })
                }
              >
                <label className="live-stock-plan">
                  <input type="checkbox" required name="ack" />
                  Warehouse handed {b.quantity} × {p?.sku} to {b.driver}
                </label>
                <Field label="Pickup document reference" name="reference" />
                <button disabled={busy}>Confirm pickup and dispatch</button>
              </WorkflowForm>
            )}

            {['picking', 'inspection_failed', 'inspected', 'ready', 'assigned'].includes(b.stage) && (
              <details>
                <summary>Withdraw this batch</summary>
                <WorkflowForm
                  perform={perform}
                  success="Batch withdrawn."
                  save={(f) => work(b.id, 'void', { notes: val(f, 'reason') })}
                >
                  <Field label="Reason to withdraw" name="reason" />
                  <button disabled={busy}>Withdraw preparation</button>
                </WorkflowForm>
              </details>
            )}
            {delivery && (
              <p>
                Dispatch {delivery.id} · {delivery.delivery_status.replaceAll('_', ' ')}
              </p>
            )}
            {delivery?.delivery_status === 'out_for_delivery' && (
              <WorkflowForm
                perform={perform}
                success="Signed customer handover recorded."
                save={async (f) => {
                  const file = f.get('document');
                  if (
                    !(file instanceof File) ||
                    !evidenceTypes[file.type] ||
                    file.size > 10485760 ||
                    !file.size
                  )
                    return { error: { message: 'Choose a PDF or supported image up to 10 MB.' } };
                  let uploaded = uploadedDocuments.current.get(file);
                  if (!uploaded || uploaded.deliveryId !== delivery.id) {
                    const path =
                      'handover/' +
                      actor +
                      '/' +
                      delivery.id +
                      '/' +
                      crypto.randomUUID() +
                      '.' +
                      evidenceTypes[file.type];
                    const result = await client.storage
                      .from('erp-private-evidence')
                      .upload(path, file, { upsert: false, contentType: file.type });
                    if (result.error) return result;
                    uploaded = { path, deliveryId: delivery.id };
                    uploadedDocuments.current.set(file, uploaded);
                  }
                  const path = uploaded.path;
                  return client.rpc('erp_sign_prepared', {
                    p_delivery: delivery.id,
                    p_recipient: val(f, 'recipient'),
                    p_reference: val(f, 'reference'),
                    p_path: path,
                    p_filename: file.name,
                    p_mime: file.type,
                    p_remarks: val(f, 'remarks'),
                  });
                }}
              >
                <Field label="Actual recipient" name="recipient" />
                <Field label="Signed handover reference" name="reference" />
                <label className="live-field">
                  Signed document
                  <input
                    type="file"
                    required
                    name="document"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                  />
                </label>
                <Field label="Delivery remarks" name="remarks" required={false} />
                <button disabled={busy}>Complete signed handover</button>
              </WorkflowForm>
            )}
          </details>
        );
      })}
    </section>
  );
}
