import { useRef, useState, type ReactNode } from 'react';
import type { Tables, Json } from '../types/database.generated';
import {
  Field,
  Select,
  WorkflowForm,
  val,
  type Client,
  type Perform,
  type Option,
  FixedRecord,
} from './workflowForms';
import { etTime } from './workflowPresentation';
import { PreparationChecklist, PreparationChecks } from './PreparationChecklist';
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

function PreparationEntry({
  simple,
  expanded,
  children,
}: {
  simple: boolean;
  expanded: boolean;
  children: ReactNode;
}) {
  return simple ? (
    <div>{children}</div>
  ) : (
    <details open={expanded}>
      <summary>Start a pick list</summary>
      {children}
    </details>
  );
}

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
  view = 'all',
  batchId,
  onCreated,
  customers = [],
  reservations = [],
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
  customers?: Tables<'customers'>[];
  reservations?: Tables<'reservations'>[];
  view?: 'all' | 'create' | 'batch';
  batchId?: string;
  onCreated?: (id: string) => void;
}) {
  const [lineId, setLine] = useState('');
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const checked = ['product', 'quantity', 'condition', 'packaging'].every((key) => confirmed[key]);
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
      (!orderId || view === 'all' || l.order_id === orderId) &&
      orders.some(
        (o) =>
          o.id === l.order_id &&
          o.balance_due === 0 &&
          !['cancelled', 'refunded', 'delivered'].includes(o.status),
      ) &&
      remaining(l) > 0,
  );
  const line = eligible.find((l) => l.id === lineId) ?? (eligible.length === 1 ? eligible[0] : undefined);
  const ordered = [...eligible].sort(
    (a, b) => Number(b.order_id === orderId) - Number(a.order_id === orderId),
  );
  const currentOrder = orders.find((o) => o.id === orderId);
  const customer = customers.find((c) => c.id === currentOrder?.customer_id);
  const previousBatch = batches.find((b) => b.order_id === orderId && b.stage !== 'void');
  const hold = reservations.find(
    (r) => r.order_id === orderId && r.product_id === line?.product_id && r.status === 'active',
  );
  const visibleBatches = batches.filter((b) => view === 'all' || b.id === batchId);
  const work = (id: string, action: string, details: Json) =>
    client.rpc('erp_prepare_batch', { p_id: id, p_action: action, p_details: details });
  return (
    <section className="live-card">
      <h3>
        {view === 'create'
          ? 'Check items for delivery'
          : view === 'batch'
            ? 'Delivery batch'
            : 'Picking and dispatch preparation'}
      </h3>
      {view !== 'batch' && (
        <PreparationEntry simple={view === 'create'} expanded={!!orderId}>
          <WorkflowForm
            perform={perform}
            success={
              view === 'create'
                ? checked
                  ? 'Ready for dispatch.'
                  : 'Preparation issue recorded. Review before release.'
                : 'Pick list started.'
            }
            save={async (f) => {
              const args = {
                p_id: key.current,
                p_line: val(f, 'line'),
                p_source: val(f, 'source'),
                p_quantity: Number(val(f, 'quantity')),
                p_address: val(f, 'address'),
                p_recipient: val(f, 'recipient'),
                p_phone: val(f, 'phone'),
              };
              const result =
                view === 'create'
                  ? await client.rpc('erp_prepare_order_batch', {
                      ...args,
                      p_checks: confirmed,
                      p_notes: val(f, 'notes'),
                      p_reference: val(f, 'reference'),
                    })
                  : await client.rpc('erp_pick_batch', args);
              if (!result.error) {
                onCreated?.(key.current);
                key.current = crypto.randomUUID();
                setLine('');
              }
              return result;
            }}
          >
            {view !== 'all' && eligible.length === 1 ? (
              <FixedRecord
                name="line"
                value={eligible[0].id}
                label={product(eligible[0].product_id)?.sku + ' · ' + product(eligible[0].product_id)?.name}
              />
            ) : (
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
            )}
            {view === 'create' && currentOrder?.notes && (
              <p className="live-hint">Agreed plan · {currentOrder.notes}</p>
            )}
            <div className="live-grid">
              <Select
                label="Source stock"
                name="source"
                key={line?.id}
                defaultValue={hold?.location_id ?? previousBatch?.source_id}
                options={areas.map((a) => {
                  const b = balances.find(
                    (b) => b.location_id === a.value && b.product_id === line?.product_id,
                  );
                  const ownHeld = reservations
                    .filter((r) => r.order_id === line?.order_id && r.product_id === line?.product_id
                      && r.location_id === a.value && r.status === 'active')
                    .reduce((total, r) => total + r.quantity, 0);
                  return {
                    ...a,
                    label:
                      a.label +
                      ' · ' +
                      ((b?.sellable_on_hand ?? 0) - (b?.active_reserved ?? 0)) +
                      ' unreserved' +
                      (ownHeld ? ` + ${ownHeld} held for this order` : ''),
                  };
                })}
              />
              <Field
                label={view === 'create' ? 'Quantity to prepare' : 'Pick quantity'}
                name="quantity"
                type="number"
                min="1"
                max={String(line ? remaining(line) : 1)}
              />
              <Field
                label="Requested destination"
                name="address"
                defaultValue={previousBatch?.address ?? ''}
              />
              <Field
                label="Intended recipient"
                name="recipient"
                defaultValue={previousBatch?.recipient ?? customer?.full_name}
              />
              <Field
                label="Recipient phone"
                name="phone"
                defaultValue={previousBatch?.phone ?? customer?.phone}
              />
            </div>
            {view === 'create' && (
              <>
                <PreparationChecks confirmed={confirmed} onChange={setConfirmed} />
                <Field
                  label={checked ? 'Notes (optional)' : 'Problem to review'}
                  name="notes"
                  required={!checked}
                />
              </>
            )}
            <button className="live-primary" disabled={busy || !line}>
              {view === 'create'
                ? checked
                  ? 'Ready for dispatch'
                  : 'Record preparation issue'
                : 'Confirm pick quantity'}
            </button>
          </WorkflowForm>
        </PreparationEntry>
      )}
      {view !== 'create' && !visibleBatches.length && (
        <p className="live-empty">No preparation batch found.</p>
      )}
      {view !== 'create' &&
        visibleBatches.map((b) => {
          const l = lines.find((l) => l.id === b.line_id);
          const p = l && product(l.product_id);
          const delivery = deliveries.find((d) => d.id === b.delivery_id);
          return (
            <details open={view === 'batch'} key={b.id} id={'batch-' + b.id} className="live-order-panel">
              <summary>
                {order(b.order_id)} · {p?.sku} · {b.quantity} · {delivery?.delivery_status === 'delivered' ? 'Delivered' : stages[b.stage]}
              </summary>
              <p>
                {p?.name} · {areas.find((a) => a.value === b.source_id)?.label} → {b.address} · {b.recipient}{' '}
                {b.phone}
              </p>
              <p>Prepared from {etTime(b.created_at)}</p>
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
              {view !== 'all' && ['picking', 'inspection_failed', 'inspected'].includes(b.stage) && (
                <PreparationChecklist batch={b} client={client} perform={perform} busy={busy} />
              )}
              {view === 'all' && ['picking', 'inspection_failed'].includes(b.stage) && (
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
              {view === 'all' && b.stage === 'inspected' && (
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
                  <Field label="Actual recipient" name="recipient" defaultValue={b.recipient} />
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
