import { useState } from 'react';
import type { Tables } from '../types/database.generated';
import type { WorkflowData } from './workflowData';
import type { Client, Perform } from './workflowForms';
import { etTime, money, quoteStatus } from './workflowPresentation';

export function QuotationRegister({
  data,
  balances,
  products,
  locations,
  client,
  perform,
  busy,
  openOrder, view='all', quoteId, onOpen,
}: {
  data: WorkflowData;
  balances: Tables<'stock_balances'>[];
  products: Tables<'products'>[];
  locations: Tables<'locations'>[];
  client: Client;
  perform: Perform;
  busy: boolean;
  openOrder: (id: string) => void;
  view?:'all'|'list'|'detail';quoteId?:string;onOpen?:(id:string)=>void;
}) {
  const [search, setSearch] = useState('');
  const quotes = data.quotes.filter(q=>view!=='detail'||q.id===quoteId).filter((q) =>
    (q.reference + ' ' + q.customer_name + ' ' + quoteStatus(q)).toLowerCase().includes(search.toLowerCase()),
  );
  const activeAreas = new Set(locations.filter((l) => l.is_active).map((l) => l.id));
  const availableByProduct = new Map<string, number>();
  for (const b of balances)
    if (activeAreas.has(b.location_id))
      availableByProduct.set(
        b.product_id,
        (availableByProduct.get(b.product_id) ?? 0) + b.sellable_on_hand - b.active_reserved,
      );
  return (
    <section className="live-card">
      <h3>Quotation register</h3>
      <label className="live-field">
        Find quotation
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Reference, customer or status"
        />
      </label>
      {quotes.length === 0 && <p className="live-empty">No matching quotations.</p>}
      {quotes.map((q) => {
        const lines = data.quoteLines.filter((l) => l.quote_id === q.id);
        const status = quoteStatus(q);
        const actions: Record<string, string[]> = {
          draft: ['sent'],
          sent: ['accepted', 'rejected'],
          accepted: ['converted'],
        };
        const labels: Record<string, string> = {
          sent: 'Mark sent',
          accepted: 'Record acceptance',
          rejected: 'Record rejection',
          converted: 'Convert to order',
        };
        if(view==='list') return <div className="live-order-record" key={q.id}><strong>{q.reference} · {q.customer_name}</strong><span>{money(lines.reduce((s,l)=>s+l.quantity*l.unit_price,0))} · {status} · {q.valid_until}</span><button onClick={()=>onOpen?.(q.id)}>View quotation</button></div>;
        return (
          <details open={view==='detail'} key={q.id} id={'quote-' + q.id} className="live-order-panel">
            <summary>
              <strong>
                {q.reference} · {q.customer_name}
              </strong>{' '}
              · {money(lines.reduce((s, l) => s + l.quantity * l.unit_price, 0))} · {status} · valid through{' '}
              {q.valid_until}
            </summary>
            <p>
              {q.phone} · {etTime(q.created_at)} · {locations.find((l) => l.id === q.showroom_id)?.name}
            </p>
            <p>
              {q.notes} {q.arrangements}
            </p>
            {lines.map((l) => {
              const available = availableByProduct.get(l.product_id) ?? 0;
              const product = products.find((p) => p.id === l.product_id);
              return (
                <div key={l.id} className="live-order-record">
                  <strong>
                    {l.sku} · {l.product_name}
                  </strong>
                  <span>
                    {l.quantity} × {money(l.unit_price)} · {available} available now
                  </span>
                  {available !== l.available_at_quote && (
                    <span className="live-payment-warning">
                      Stock changed from {l.available_at_quote} to {available} since quotation.
                    </span>
                  )}
                  {(!product?.is_active || product.local_price !== l.unit_price) && (
                    <span className="live-payment-warning">
                      Review current product activity and approved price before conversion.
                    </span>
                  )}
                </div>
              );
            })}
            <div className="live-actions">
              {(actions[status] ?? []).map((action) => (
                <button
                  key={action}
                  disabled={busy}
                  onClick={() =>
                    void perform(
                      () =>
                        action === 'converted'
                          ? client.rpc('erp_convert_quotation', {
                              p_id: q.id,
                              p_reviewed: Object.fromEntries(
                                lines.map((l) => [l.product_id, availableByProduct.get(l.product_id) ?? 0]),
                              ),
                            })
                          : client.rpc('erp_quote_decide', { p_id: q.id, p_action: action }),
                      'Quotation updated.',
                    )
                  }
                >
                  {labels[action]}
                </button>
              ))}
              {q.order_id && <button onClick={() => openOrder(q.order_id!)}>Open linked sales order</button>}
            </div>
          </details>
        );
      })}
    </section>
  );
}
