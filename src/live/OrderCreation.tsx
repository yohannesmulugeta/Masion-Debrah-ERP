import { useRef, useState } from 'react';
import type { Data } from './LiveApp';
import { Field, Select, type Client, type Perform } from './workflowForms';
import { etDay, money } from './workflowPresentation';

export function OrderCreation({
  data,
  client,
  perform,
  busy,
  quotationMode,
  onCreated,
  onQuoteCreated,
}: {
  data: Data;
  client: Client;
  perform: Perform;
  busy: boolean;
  quotationMode: boolean;
  onCreated: (id: string) => void;
  onQuoteCreated: () => void;
}) {
  const [error, setError] = useState('');
  const [orderItems, setOrderItems] = useState([{ product_id: '', quantity: 1 }]);
  const [stockPlanConfirmed, setStockPlanConfirmed] = useState(false);
  const quoteAttempt = useRef(crypto.randomUUID());
  const value = (form: HTMLFormElement, key: string) => String(new FormData(form).get(key) ?? '').trim();
  const productOptions = data.products
    .filter((p) => p.is_active)
    .map((p) => ({ value: p.id, label: p.sku + ' · ' + p.name }));
  const showroomOptions = data.locations
    .filter((l) => l.is_active && l.type === 'showroom')
    .map((l) => ({ value: l.id, label: l.name }));
  const orderPreview = orderItems.map((item) => {
    const product = data.products.find((p) => p.id === item.product_id);
    const available = data.balances
      .filter(
        (b) =>
          b.product_id === item.product_id &&
          data.locations.some((l) => l.id === b.location_id && l.is_active),
      )
      .reduce((s, b) => s + b.sellable_on_hand - b.active_reserved, 0);
    return { ...item, product, available, lineTotal: (product?.local_price ?? 0) * item.quantity };
  });
  const previewTotal = orderPreview.reduce((s, i) => s + i.lineTotal, 0);
  const needsStockPlan = orderPreview.some((i) => i.product && i.quantity > i.available);
  return (
    <section className="live-card">
      <h3>{quotationMode ? 'Create quotation' : 'Create customer order'}</h3>
      {error && (
        <p role="alert" className="live-error">
          {error}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const items = orderItems.filter((item) => item.product_id && item.quantity > 0);
          if (!items.length || new Set(items.map((item) => item.product_id)).size !== items.length) {
            setError('Choose at least one product, with each SKU only once.');
            return;
          }
          if (quotationMode) {
            void perform(
              () =>
                client.rpc('erp_quote_create', {
                  p_id: quoteAttempt.current,
                  p_customer: value(form, 'customer'),
                  p_phone: value(form, 'phone'),
                  p_showroom: value(form, 'showroom'),
                  p_items: items,
                  p_valid_until: value(form, 'validUntil'),
                  p_notes: value(form, 'notes'),
                  p_arrangements: value(form, 'arrangements'),
                }),
              'Draft quotation saved.',
              form,
            ).then((ok) => {
              if (ok) {
                quoteAttempt.current = crypto.randomUUID();
                setOrderItems([{ product_id: '', quantity: 1 }]);
                onQuoteCreated();
              }
            });
            return;
          }
          if (needsStockPlan && (!stockPlanConfirmed || !value(form, 'notes'))) {
            setError('Record the agreed stock or arrival plan in Notes and confirm it with the customer.');
            return;
          }
          let createdId: string | null = null;
          void perform(
            async () => {
              const result = await client.rpc('erp_create_order', {
                p_customer_name: value(form, 'customer'),
                p_customer_phone: value(form, 'phone'),
                p_showroom_id: value(form, 'showroom'),
                p_items: items,
                p_notes: value(form, 'notes') || undefined,
              });
              createdId = result.data;
              return result;
            },
            'Order created.',
            form,
          ).then((succeeded) => {
            if (succeeded) {
              setOrderItems([{ product_id: '', quantity: 1 }]);
              setStockPlanConfirmed(false);
              if (createdId) onCreated(createdId);
            }
          });
        }}
      >
        <div className="live-grid">
          <Field label="Customer name" name="customer" />
          <Field label="Customer phone" name="phone" />
          <Select label="Showroom" name="showroom" options={showroomOptions} />
          <Field label="Fulfilment notes" name="notes" required={false} />
        </div>
        {quotationMode && (
          <div className="live-grid">
            <Field label="Valid through (Ethiopia date)" name="validUntil" type="date" min={etDay()} />
            <Field label="Delivery or collection arrangements" name="arrangements" required={false} />
          </div>
        )}
        <div className="live-items">
          <strong>Items</strong>
          {orderItems.map((item, index) => (
            <div className="live-item-row" key={index}>
              <label className="live-field">
                <span>Product</span>
                <select
                  required
                  value={item.product_id}
                  onChange={(event) => {
                    setStockPlanConfirmed(false);
                    setOrderItems((current) =>
                      current.map((entry, position) =>
                        position === index ? { ...entry, product_id: event.target.value } : entry,
                      ),
                    );
                  }}
                >
                  <option value="">Choose…</option>
                  {productOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="live-field">
                <span>Quantity</span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={item.quantity}
                  onChange={(event) => {
                    setStockPlanConfirmed(false);
                    setOrderItems((current) =>
                      current.map((entry, position) =>
                        position === index ? { ...entry, quantity: Number(event.target.value) } : entry,
                      ),
                    );
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  setOrderItems((current) => current.filter((_, position) => position !== index))
                }
                disabled={orderItems.length === 1}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <div className="live-order-preview">
          <strong>Review before creating</strong>
          {orderPreview
            .filter((item) => item.product)
            .map((item) => (
              <div className="live-order-preview-item" key={item.product_id}>
                {item.product?.image_url ? (
                  <img src={item.product.image_url} alt={item.product.name} loading="lazy" />
                ) : (
                  <span className="live-image-pending" aria-label="No product image">
                    No image
                  </span>
                )}
                <div>
                  <strong>{item.product?.name}</strong>
                  <span>
                    {item.product?.sku} · {item.quantity} × {money(item.product?.local_price ?? 0)} ={' '}
                    {money(item.lineTotal)}
                  </span>
                  <span>{item.available} unreserved unit(s) currently available in the building</span>
                </div>
              </div>
            ))}
          <strong>Order total: {money(previewTotal)}</strong>
          {!quotationMode && needsStockPlan && (
            <label className="live-stock-plan">
              <input
                type="checkbox"
                checked={stockPlanConfirmed}
                onChange={(event) => setStockPlanConfirmed(event.target.checked)}
              />{' '}
              I discussed the unavailable quantity and recorded the agreed plan in Notes.
            </label>
          )}
        </div>
        <div className="live-actions">
          <button
            type="button"
            onClick={() => setOrderItems((current) => [...current, { product_id: '', quantity: 1 }])}
          >
            Add item
          </button>
          <button
            className="live-primary"
            disabled={
              busy || !productOptions.length || (!quotationMode && needsStockPlan && !stockPlanConfirmed)
            }
          >
            {quotationMode ? 'Save draft quotation' : 'Confirm order'}
          </button>
        </div>
      </form>
    </section>
  );
}
