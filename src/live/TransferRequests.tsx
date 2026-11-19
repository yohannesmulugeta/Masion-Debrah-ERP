import { Field, Select, WorkflowForm, val, type Client, type Perform, type Option } from './workflowForms';
import type { Tables } from '../types/database.generated';
import { etTime } from './workflowPresentation';
import { useRef } from 'react';

export function TransferRequests({
  requests,
  transfers,
  areas,
  products,
  client,
  perform,
  busy, view='all', requestId, onCreated, onReceive,
}: {
  requests: Tables<'erp_transfer_requests'>[];
  transfers: Tables<'erp_room_transfers'>[];
  areas: Option[];
  products: Option[];
  client: Client;
  perform: Perform;
  busy: boolean;
  view?:'all'|'create'|'detail';requestId?:string;onCreated?:(id:string)=>void;onReceive?:(id:string)=>void;
}) {
  const attempt = useRef(crypto.randomUUID());
  const name = (list: Option[], id: string) => list.find((o) => o.value === id)?.label ?? id;
  return (
    <section className="live-card">
      <h3>Transfer requests</h3>
      {view!=='detail' && <details open={view==='create'}>
        <summary>Request a room transfer</summary>
        <WorkflowForm
          perform={perform}
          success="Transfer requested."
          save={async (f) => {
            const result = await client.rpc('erp_transfer_request', {
              p_id: attempt.current,
              p_product: val(f, 'product'),
              p_source: val(f, 'source'),
              p_destination: val(f, 'destination'),
              p_quantity: Number(val(f, 'quantity')),
              p_reference: val(f, 'reference'),
              p_reason: val(f, 'reason'),
              p_responsible: val(f, 'responsible'),
              p_notes: val(f, 'notes'),
            });
            if (!result.error) {onCreated?.(attempt.current);attempt.current = crypto.randomUUID()}
            return result;
          }}
        >
          <div className="live-grid">
            <Select label="SKU and product" name="product" options={products} />
            <Select label="From" name="source" options={areas} />
            <Select label="To" name="destination" options={areas} />
            <Field label="Requested quantity" name="quantity" type="number" min="1" />
            <Field label="Request reference" name="reference" />
            <Field label="Reason" name="reason" />
            <Field label="Responsible staff reference (optional)" name="responsible" required={false} />
            <Field label="Notes (optional)" name="notes" required={false} />
          </div>
          <button disabled={busy}>Submit request</button>
        </WorkflowForm>
      </details>}
      {!requests.length && <p className="live-empty">No transfer requests.</p>}
      {view!=='create' && requests.filter(r=>view==='all'||r.id===requestId).map((r) => {
        const t = transfers.find((t) => t.id === r.transfer_id);
        const status = t
          ? t.received_at
            ? t.discrepancy
              ? 'Discrepancy to review'
              : 'Completed'
            : 'In transit · awaiting receipt'
          : r.decision === 'approved'
            ? 'Ready to issue'
            : r.decision;
        return (
          <details open={view==='detail'} id={'request-' + r.id} key={r.id} className="live-order-panel">
            <summary>
              {r.reference} · {name(products, r.product_id)} · {status}
            </summary>
            <p>
              {name(areas, r.source_id)} → {name(areas, r.destination_id)} · {r.reason} {r.notes}{' '}
              {r.responsible}
            </p>
            <p>
              Requested {r.requested} · Approved {r.approved ?? '—'} · Issued {t?.quantity ?? 0} · Received{' '}
              {t?.received_quantity ?? 0} · Outstanding in transit or discrepancy{' '}
              {(t?.quantity ?? 0) - (t?.received_quantity ?? 0)}
            </p>
            <ol>
              <li>{etTime(r.created_at)} · Requested</li>
              {r.decided_at && (
                <li>
                  {etTime(r.decided_at)} · {r.decision} {r.test_decision && '· Shared testing decision'}{' '}
                  {r.decision_note}
                </li>
              )}
              {t && (
                <li>
                  {etTime(t.dispatched_at)} · Issued under {t.reference}
                </li>
              )}
              {t?.received_at && (
                <li>
                  {etTime(t.received_at)} · Received {t.received_quantity} · {t.discrepancy}
                </li>
              )}
            </ol>
            {r.decision === 'pending' && (
              <WorkflowForm
                perform={perform}
                success="Request decision recorded."
                save={(f, a) =>
                  client.rpc('erp_transfer_decide', {
                    p_id: r.id,
                    p_decision: a,
                    p_quantity: Number(val(f, 'quantity')),
                    p_note: val(f, 'notes'),
                  })
                }
              >
                <Field
                  label="Quantity to approve"
                  name="quantity"
                  type="number"
                  min="1"
                  max={String(r.requested)}
                  defaultValue={String(r.requested)}
                />
                <Field
                  label="Decision note (required for rejection or cancellation)"
                  name="notes"
                  required={false}
                />
                <div className="live-actions">
                  {['approved', 'rejected', 'cancelled'].map((a, i) => (
                    <button key={a} value={a} disabled={busy}>
                      {['Approve', 'Reject', 'Cancel request'][i]}
                    </button>
                  ))}
                </div>
              </WorkflowForm>
            )}
            {r.decision === 'approved' && !t && (
              <button
                disabled={busy}
                onClick={() =>
                  void perform(
                    () =>
                      client.rpc('erp_transfer_decide', {
                        p_id: r.id,
                        p_decision: 'issue',
                        p_quantity: r.approved!,
                        p_note: '',
                      }),
                    'Issued. Confirm arrival in the transfer register.',
                  )
                }
              >
                Issue approved stock
              </button>
            )}
            {t && !t.received_at && <button onClick={()=>onReceive?onReceive(t.id):document.getElementById('transfer-'+t.id)?.scrollIntoView()}>Go to destination receipt</button>}
          </details>
        );
      })}
    </section>
  );
}
