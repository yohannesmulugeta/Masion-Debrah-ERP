import { useMemo, useRef, useState } from 'react';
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
  const [search, setSearch] = useState('');
  const [orderItems, setOrderItems] = useState([{ product_id: '', quantity: 1 }]);
  const [stockPlanConfirmed, setStockPlanConfirmed] = useState(false);
  const quoteAttempt = useRef(crypto.randomUUID());
  const value = (form: HTMLFormElement, key: string) => String(new FormData(form).get(key) ?? '').trim();
  const saleableProducts = data.products.filter((p) => p.is_active && Number(p.local_price) > 0);
  const productOptions = saleableProducts
    .map((p) => ({ value: p.id, label: p.sku + ' · ' + p.name }));
  const finish = (product: Data['products'][number]) => {
    const specifications = product.specifications;
    return specifications && typeof specifications === 'object' && !Array.isArray(specifications)
      && 'variant' in specifications && typeof specifications.variant === 'string' ? specifications.variant : '';
  };
  const matchingProducts = saleableProducts.filter((product) =>
    `${product.sku} ${product.name} ${product.category} ${finish(product)}`
      .toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const areas = data.locations.filter((location) => location.is_active);
  const availableByProduct = useMemo(() => {
    const activeAreas = new Set(data.locations.filter((location) => location.is_active).map((location) => location.id));
    const stock = new Map<string, Map<string, number>>();
    for (const balance of data.balances) {
      if (!activeAreas.has(balance.location_id)) continue;
      const byArea = stock.get(balance.product_id) ?? new Map<string, number>();
      byArea.set(balance.location_id, balance.sellable_on_hand - balance.active_reserved);
      stock.set(balance.product_id, byArea);
    }
    return stock;
  }, [data.balances, data.locations]);
  const availableIn = (productId: string, locationId?: string) => {
    const byArea = availableByProduct.get(productId);
    return locationId ? (byArea?.get(locationId) ?? 0)
      : [...(byArea?.values() ?? [])].reduce((sum, quantity) => sum + quantity, 0);
  };
  const showroomOptions = data.locations
    .filter((l) => l.is_active && l.type === 'showroom')
    .map((l) => ({ value: l.id, label: l.name }));
  const orderPreview = orderItems.map((item) => {
    const product = data.products.find((p) => p.id === item.product_id);
    const available = availableIn(item.product_id);
    return { ...item, product, available, lineTotal: (product?.local_price ?? 0) * item.quantity };
  });
  const previewTotal = orderPreview.reduce((s, i) => s + i.lineTotal, 0);
  const needsStockPlan = orderPreview.some((i) => i.product && i.quantity > i.available);
  function addProduct(productId: string) {
    setError('');
    setStockPlanConfirmed(false);
    setOrderItems((current) => {
      const existing = current.findIndex((item) => item.product_id === productId);
      if (existing >= 0) return current.map((item, index) => index === existing ? { ...item, quantity: item.quantity + 1 } : item);
      const blank = current.findIndex((item) => !item.product_id);
      if (blank >= 0) return current.map((item, index) => index === blank ? { product_id: productId, quantity: 1 } : item);
      return [...current, { product_id: productId, quantity: 1 }];
    });
  }
  return (
    <section className="live-card sale-composer">
      <div className="sale-composer-heading"><div><span className="live-eyebrow">Maison Debrah · Ethiopia</span>
        <h2>{quotationMode ? 'Create quotation' : 'Create customer order'}</h2>
        <p>Choose the furniture, review availability and agree the plan before saving.</p></div>
        <span className="sale-date">{etDay()}</span></div>
      {error && (
        <p role="alert" className="live-error">
          {error}
        </p>
      )}
      <form className="sale-form"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const items = orderItems.filter((item) => item.product_id && Number.isInteger(item.quantity) && item.quantity > 0);
          if (!items.length || items.length !== orderItems.length || new Set(items.map((item) => item.product_id)).size !== items.length) {
            setError('Choose at least one product, with a valid quantity and each SKU only once.');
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
        <div className="sale-layout"><div className="sale-form-main">
        <section className="sale-section" aria-labelledby="sale-customer-title">
          <div className="sale-section-heading"><span>01</span><div><h3 id="sale-customer-title">Customer</h3><p>Record who agreed to this sale and where it was made.</p></div></div>
        <div className="live-grid">
          <Field label="Customer name" name="customer" />
          <Field label="Customer phone" name="phone" type="tel" />
          <Select label="Showroom" name="showroom" options={showroomOptions} />
        </div>
        </section>
        <section className="sale-section" aria-labelledby="sale-furniture-title">
          <div className="sale-section-heading"><span>02</span><div><h3 id="sale-furniture-title">Furniture</h3><p>Search approved products and see available stock by area.</p></div></div>
          <label className="live-field sale-search"><span>Search furniture by name, SKU or finish</span>
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search the collection" /></label>
          {saleableProducts.length === 0 ? <p className="live-empty">No active furniture with an approved price is available for a new sale.</p>
            : matchingProducts.length === 0 ? <p className="live-empty">No furniture matches this search.</p>
              : <div className="sale-product-list">{matchingProducts.slice(0, 12).map((product) => {
                const available = availableIn(product.id);
                return <article className="sale-product" key={product.id}>
                  {product.image_url ? <img src={product.image_url} alt="" loading="lazy" />
                    : <div className="sale-product-image" aria-label="No product image">No image</div>}
                  <div className="sale-product-info"><span className="sale-sku">{product.sku}</span><strong>{product.name}</strong>
                    <span>{[product.category, finish(product)].filter(Boolean).join(' · ')}</span>
                    <div className="sale-stock-areas">{areas.map((area) => {
                      const quantity = availableIn(product.id, area.id);
                      return <span key={area.id} className={quantity > 0 ? '' : 'sale-stock-zero'}
                        aria-label={`${area.name}: ${quantity} available`}>{area.code}: {quantity}</span>;
                    })}</div></div>
                  <div className="sale-product-action"><strong>{money(product.local_price ?? 0)}</strong>
                    <span className={available > 0 ? 'sale-available' : 'sale-unavailable'}>{available > 0 ? `${available} available` : 'Needs stock plan'}</span>
                    <button type="button" aria-label={`Add ${product.name} to sale`}
                      onClick={() => addProduct(product.id)}>Add to sale</button></div>
                </article>;
              })}
              {matchingProducts.length > 12 && <p className="live-hint">Showing 12 of {matchingProducts.length} results. Refine your search for another item.</p>}
              </div>}
        </section>
        <section className="sale-section" aria-labelledby="sale-plan-title">
          <div className="sale-section-heading"><span>03</span><div><h3 id="sale-plan-title">Agreed plan</h3><p>Record the pickup, delivery or stock arrival arrangement.</p></div></div>
          <label className="live-field"><span>Fulfilment notes</span><textarea name="notes" rows={3}
            placeholder="Pickup or delivery arrangements agreed with the customer" required={needsStockPlan} /></label>
        {quotationMode && (
          <div className="live-grid">
            <Field label="Valid through (Ethiopia date)" name="validUntil" type="date" min={etDay()} />
            <Field label="Delivery or collection arrangements" name="arrangements" required={false} />
          </div>
        )}
        </section>
        </div><aside className="sale-summary" aria-label="Sale summary">
        <div className="sale-summary-head"><span className="live-eyebrow">Review</span><h3>Order items</h3></div>
        <div className="live-items sale-cart-items">
          {orderItems.map((item, index) => (
            <div className="live-item-row sale-cart-row" key={index}>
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
          {orderPreview.some((item) => item.product)
            ? <strong>Selected furniture</strong>
            : <p className="live-hint">No furniture added yet.</p>}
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
                  <span>{item.available} available across active stock areas</span>
                </div>
              </div>
            ))}
          <div className="sale-total" aria-live="polite"><span>Order total</span><strong>{money(previewTotal)}</strong></div>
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
        <p className="sale-summary-note">Payment is recorded after verification. Furniture cannot leave with a balance due.</p>
        <div className="live-actions sale-summary-actions">
          <button
            type="button"
            onClick={() => setOrderItems((current) => [...current, { product_id: '', quantity: 1 }])}
          >
            Add item
          </button>
          <button
            className="live-primary"
            disabled={
              busy || !productOptions.length || orderItems.some((item) => !item.product_id || !Number.isInteger(item.quantity) || item.quantity <= 0)
              || (!quotationMode && needsStockPlan && !stockPlanConfirmed)
            }
          >
            {busy ? 'Saving…' : quotationMode ? 'Save draft quotation' : 'Confirm order'}
          </button>
        </div>
        </aside></div>
      </form>
    </section>
  );
}
