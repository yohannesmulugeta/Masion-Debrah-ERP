import { useMemo } from 'react';
import { ArrowRight, CheckCircle2, Clock3, PackageCheck } from 'lucide-react';
import type { Tables } from '../types/database.generated';
import type { LiveTab } from './LiveShell';
import { orderTimeline } from './orderTimeline';
import { etTime as date, financeSummary, originalHold, reservationLabel } from './workflowPresentation';
import type { WorkflowData } from './workflowData';
import { getOrderNextStep, orderHasStockForRemaining } from './orderPresentation';

type Order = Tables<'sales_orders'>;
type Line = Tables<'sales_order_lines'>;
type Product = Tables<'products'>;
type Balance = Tables<'stock_balances'>;
type Location = Tables<'locations'>;
type Customer = Tables<'customers'>;
type Payment = Tables<'payments'>;
type Reservation = Tables<'reservations'>;
type Delivery = Tables<'deliveries'>;
type Evidence = Tables<'erp_evidence'>;
type Refund = Tables<'refunds'>;

type Props = {
  view?:'all'|'overview'|'payments'|'reservations'|'deliveries'|'history';
  workflow:WorkflowData;
  holds:Tables<'stock_movements'>[];
  testingActor:string|null;
  order: Order;
  lines: Line[];
  products: Product[];
  balances: Balance[];
  locations: Location[];
  customer: Customer | undefined;
  payments: Payment[];
  reservations: Reservation[];
  deliveries: Delivery[];
  evidence: Evidence[];
  refunds: Refund[];
  canViewPaymentEvidence: boolean;
  onNavigate: (tab: LiveTab) => void;
};

const money = (amount: number | null | undefined) => `${Number(amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;

const label = (value: string) => value.replaceAll('_', ' ');

export function OrderDetail({ workflow, holds, testingActor, order, lines, products, balances, locations, customer, payments,
  reservations, deliveries, evidence, refunds, canViewPaymentEvidence, onNavigate, view='all' }: Props) {
  const batches=workflow.batches.filter(b=>b.order_id===order.id);
  const activeBatches=batches.filter(b=>!['void','dispatched'].includes(b.stage));
  const next = getOrderNextStep(order, reservations, deliveries);
  if(activeBatches.length && !['cancelled','refunded','delivered'].includes(order.status) && !deliveries.some(d=>['failed','out_for_delivery'].includes(d.delivery_status))){
    next.title='Continue warehouse preparation'; next.area='deliveries';
    next.detail=activeBatches.map(b=>b.quantity+' × '+label(b.stage)).join(' · ');
  }
  if(view==='overview' && next.title==='Balance awaiting Finance' && lines.some(line =>
    !reservations.some(hold => hold.product_id===line.product_id && hold.status==='active') &&
    balances.some(balance => balance.product_id===line.product_id && balance.sellable_on_hand>balance.active_reserved))) {
    next.title='Reserve deposited furniture';
    next.detail='Choose the stock area and the dates agreed with the customer. The full balance is still required before dispatch.';
    next.area='reservations'; next.tone='attention';
  }
  if(view==='overview' && next.title==='Ready for stock preparation' && !orderHasStockForRemaining({
    lines, balances, reservations, deliveries, locations,
  }, order.id)) {
    next.title='Furniture needs stock';
    next.detail='Check the available stock by area, then receive or transfer furniture before preparation.';
    next.area='inventory'; next.tone='attention';
  }
  if(view==='overview' && order.status==='delivered') next.detail='Open Deliveries to review the signed handover.';
  const isClosed = order.status === 'cancelled' || order.status === 'refunded';
  const productById = useMemo(() => new Map(products.map(product => [product.id, product])), [products]);
  const locationById = useMemo(() => new Map(locations.map(location => [location.id, location.name])), [locations]);
  const finances=financeSummary(order,payments,refunds);
  const paymentState=finances.clearance;
  const fulfillmentState = order.status === 'delivered' ? 'Signed handover' :
    deliveries.some(item => item.delivery_status === 'failed') ? 'Delivery failed' :
    deliveries.some(item => item.delivery_status === 'out_for_delivery') ? 'Out for delivery' :
    deliveries.length ? 'Partly dispatched / review' : 'Not dispatched';
  const events=orderTimeline({order,lines,payments,reservations,deliveries,refunds,workflow,holds,testingActor,productById,locationById});
  const orderedQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const releasedQuantity = deliveries.filter((delivery) => delivery.delivery_status !== 'returned_for_review')
    .reduce((sum, delivery) => sum + (delivery.quantity ?? 0), 0);
  const dispatched = orderedQuantity > 0 && releasedQuantity >= orderedQuantity;
  const progress = [
    { title: 'Order agreed', complete: true },
    { title: 'Full payment', complete: (order.balance_due ?? 0) === 0 },
    { title: releasedQuantity > 0 && !dispatched ? 'Partly dispatched' : 'Dispatched', complete: dispatched },
    { title: 'Signed handover', complete: order.status === 'delivered' },
  ];
  const currentProgress = progress.findIndex((step) => !step.complete);
  const nextAction = next.area === 'inventory' ? 'View stock'
    : next.area === 'finance' ? 'Record payment'
    : next.title === 'Reserve deposited furniture' ? 'Reserve stock'
      : next.area === 'reservations' ? 'Review reservation'
      : activeBatches.length ? 'Continue preparation'
        : deliveries.some((delivery) => ['out_for_delivery', 'failed', 'returned_for_review'].includes(delivery.delivery_status))
          ? 'Review delivery' : 'Prepare order';

  return <section className={'live-card live-order-workspace live-order-view-'+view} aria-labelledby="selected-order-title">
    <div className="live-order-heading">
      <div><span className="live-eyebrow">Customer order</span><h3 id="selected-order-title" tabIndex={-1}>{order.order_number}</h3><p>{customer?.full_name ?? 'Customer'} · {date(order.created_at)}</p></div>
      <span className="live-order-status">{label(order.status)}</span>
    </div>
    <div className="live-order-detail">
      {(view==='all'||view==='overview') && <div className={`live-next-step live-next-step--${next.tone}`} role="status">
        <div className="live-next-icon">{next.tone === 'ready' ? <CheckCircle2 aria-hidden="true" /> : <Clock3 aria-hidden="true" />}</div>
        <div><span className="live-eyebrow">Next step</span><strong>{next.title}</strong><p>{next.detail}</p></div>
        {next.area && <button type="button" className="live-next-link" onClick={() => onNavigate(next.area!)}>{view === 'overview' ? nextAction : `Open ${next.area}`} <ArrowRight size={15} aria-hidden="true" /></button>}
      </div>}
      {view==='overview' && <ol className="sale-progress" aria-label="Order progress">{progress.map((step, index) =>
        <li key={step.title} className={step.complete ? 'is-complete' : index === currentProgress && !isClosed ? 'is-current' : ''}
          aria-current={index === currentProgress && !isClosed ? 'step' : undefined}>
          <span aria-hidden="true">{step.complete ? '✓' : index + 1}</span><strong>{step.title}</strong>
        </li>)}</ol>}
      {view==='overview' && <dl className="live-finance-totals"><div><dt>Order total</dt><dd>{money(order.total_amount)}</dd></div><div><dt>Net paid</dt><dd>{money(finances.net)}</dd></div><div><dt>Balance due</dt><dd>{money(finances.due)}</dd></div></dl>}
      {view==='all' && <div className="live-order-state-grid" aria-label="Order progress">
        <div><span>Order</span><strong>{label(order.status)}</strong></div>
        <div><span>Payment</span><strong>{paymentState}</strong></div>
        <div><span>Preparation</span><strong>{activeBatches.length ? activeBatches.map(b=>label(b.stage)).join(', ') : batches.some(b=>b.stage==='dispatched')?'Prepared shipment released':'No active pick list'}</strong></div>
        <div><span>Dispatch</span><strong>{deliveries.filter(d=>d.dispatch_date).reduce((s,d)=>s+(d.quantity ?? 0),0)} units issued</strong></div>
        <div><span>Delivery</span><strong>{fulfillmentState}</strong></div>
      </div>}

      <div className="live-order-workspace-grid">
        <div className="live-order-column">
          {(view==='all'||view==='overview') && <section className="live-order-panel" aria-labelledby="order-items-title">
            <h4 id="order-items-title">{view==='overview'?'Items':'Items and current stock'}</h4>
            {lines.map(line => { const product = productById.get(line.product_id);
              const areaStock = balances.filter(balance => balance.product_id === line.product_id && (balance.sellable_on_hand > 0 || balance.active_reserved > 0));
              const held = reservations.filter(item => item.product_id === line.product_id && item.status === 'active').reduce((sum, item) => sum + item.quantity, 0);
              return <div className="live-order-item" key={line.id}>
                {product?.image_url ? <img src={product.image_url} alt={product.name} loading="lazy" /> : <div className="live-order-image-empty" aria-label="No product image"><PackageCheck size={23} aria-hidden="true" /></div>}
                <div className="live-order-item-body"><strong>{product?.name ?? 'Product unavailable'}</strong><span>{product?.sku ?? 'SKU unavailable'} · {line.quantity} × {money(line.unit_price)}</span>
                  <span>Line total {money(line.line_total)}</span>
                  {held > 0 && <span className="live-held-label">{held} reserved for this order</span>}
                  <span>{deliveries.filter(d=>d.line_id===line.id && d.delivery_status!=='returned_for_review').reduce((sum,d)=>sum+(d.quantity ?? 0),0)} currently released · {Math.max(0,line.quantity-deliveries.filter(d=>d.line_id===line.id && d.delivery_status!=='returned_for_review').reduce((sum,d)=>sum+(d.quantity ?? 0),0))} still to dispatch</span>
                  {(view==='all'||view==='overview') && <div className="live-stock-areas" aria-label="Current stock by area">
                    {areaStock.length ? areaStock.map(balance => <span key={balance.location_id}>{locationById.get(balance.location_id) ?? 'Stock area'}: <strong>{balance.sellable_on_hand - balance.active_reserved} unreserved</strong>{balance.active_reserved > 0 ? ` · ${balance.active_reserved} held` : ''}</span>) : <span>No sellable stock posted in any area</span>}
                  </div>}
                </div>
              </div>;
            })}
          </section>}

          {(view==='all'||view==='overview') && <section className="live-order-panel" aria-labelledby="order-customer-title">
            <h4 id="order-customer-title">Customer and agreed plan</h4>
            <p><strong>{customer?.full_name ?? 'Customer'}</strong>{customer?.phone && <> · {customer.phone}</>}</p>
            <p>Showroom: {locationById.get(order.location_id) ?? 'Unknown area'}</p>
            <p>{order.notes || 'No fulfilment note recorded.'}</p>
          </section>}

          {(view==='all'||view==='reservations'||view==='deliveries') && <section className="live-order-panel" aria-labelledby="order-reservation-title">
            <h4 id="order-reservation-title">Reservations and delivery</h4>
            {view!=='deliveries' && (reservations.length ? reservations.map(item => <div className="live-order-record" key={item.id}><strong>{productById.get(item.product_id)?.name ?? 'Product'} · {item.status === 'active' ? `${item.quantity} currently held` : label(item.status)}</strong><span>{locationById.get(item.location_id) ?? 'Stock area'} · {item.status === 'active' ? 'active' : 'no active hold'}</span><span>Original {originalHold(item,order.order_number,workflow.audit,holds) ?? 'unrecorded'} · Still held {item.status==='active'?item.quantity:0} · {reservationLabel(item)}</span><span>Latest review {date(item.review_at)} · latest agreed decision {date(item.expires_at)}</span></div>) : <p>No stock reservation recorded.</p>)}
            {view!=='reservations' && (deliveries.length ? deliveries.map(item => <div className="live-order-record" key={item.id}><strong>{productById.get(item.product_id ?? '')?.name ?? 'Product'} · {label(item.delivery_status)}</strong><span>{item.quantity ?? 0} item(s) · {item.recipient_name} · {item.delivery_address}</span><span>{item.signed_reference ? `Signed handover: ${item.signed_reference}` : item.failure_reason ? `Failure: ${item.failure_reason}` : 'Signed handover pending'}</span></div>) : <p>No item dispatched.</p>)}
          </section>}
        </div>

        <div className="live-order-column">
          {(view==='all'||view==='payments') && <section className="live-order-panel live-finance-panel" aria-labelledby="order-finance-title">
            <h4 id="order-finance-title">Finance</h4>
            <dl className="live-finance-totals"><div><dt>Order total</dt><dd>{money(order.total_amount)}</dd></div><div><dt>Recorded payments</dt><dd>{money(finances.gross)}</dd></div><div><dt>Refunds</dt><dd>{money(finances.refunded)}</dd></div><div><dt>Net paid</dt><dd>{money(finances.net)}</dd></div><div className="live-balance-row"><dt>{isClosed ? 'Historical balance at closure' : 'Balance due'}</dt><dd>{money(isClosed?order.balance_due:finances.due)}</dd></div></dl>
            {isClosed && <p className="live-hint">This order is closed. Its historical balance is excluded from open receivables.</p>}
            {payments.length ? payments.map(item => <div className="live-order-record" key={item.id}><strong>{money(item.amount)} · {label(item.payment_method)}</strong><span>{date(item.created_at)} · {item.reference_no}</span><span>{canViewPaymentEvidence ? (evidence.some(file => file.payment_id === item.id) ? 'Proof attached' : 'No proof attached') : 'Proof managed by Finance'}</span></div>) : <p>Finance has not recorded a payment.</p>}
            {!isClosed && (order.balance_due ?? 0) > 0 && <p className="live-payment-warning">Dispatch waits until Finance records the full balance.</p>}
          </section>}

          {(view==='all'||view==='history') && <section className="live-order-panel" aria-labelledby="order-timeline-title">
            <h4 id="order-timeline-title">Order timeline</h4>
            {testingActor && <p className="live-hint">Shared testing actions use a common staff identity. Times are Ethiopia local time.</p>}<ol className="live-order-timeline">{events.map(event => <li key={event.key}><span>{date(event.at)}</span><strong>{event.title}</strong><p>{event.detail}</p></li>)}</ol>
          </section>}
        </div>
      </div>
      {view==='all' && <div className="live-actions live-order-actions"><button type="button" onClick={() => onNavigate('finance')}>Finance</button><button type="button" onClick={() => onNavigate('reservations')}>Reservations</button><button type="button" onClick={() => onNavigate('deliveries')}>Delivery</button></div>}
    </div>
  </section>;
}
