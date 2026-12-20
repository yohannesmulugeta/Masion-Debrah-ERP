import type { Data } from './LiveApp';
import type { WorkspacePage } from './workspaceRoute';
import { etDay, money } from './workflowPresentation';

export function WorkspaceDashboard({ data, navigate }: {
  data: Data;
  navigate: (page: WorkspacePage) => void;
}) {
  const today = etDay();
  const openOrders = data.orders.filter((order) => !['delivered', 'cancelled', 'refunded'].includes(order.status));
  const awaitingPayment = openOrders.filter((order) => (order.balance_due ?? 0) > 0);
  const readyForWarehouse = openOrders.filter((order) =>
    (order.balance_due ?? 0) === 0 && ['paid', 'partially_dispatched'].includes(order.status));
  const activeProducts = data.products.filter((product) => product.is_active);
  const noStock = activeProducts.filter((product) => data.balances
    .filter((balance) => balance.product_id === product.id)
    .reduce((sum, balance) => sum + balance.sellable_on_hand - balance.active_reserved, 0) <= 0);
  const todayPayments = data.payments.filter((payment) => etDay(new Date(payment.created_at)) === today);
  const cards: { title: string; value: string | number; page: WorkspacePage; detail: string }[] = [
    { title: 'Open orders', value: openOrders.length, page: 'sales', detail: 'View sales and order status' },
    { title: 'Awaiting payment', value: awaitingPayment.length, page: 'finance', detail: 'Review outstanding balances' },
    { title: 'Paid orders to dispatch', value: readyForWarehouse.length, page: 'warehouse', detail: 'Open warehouse tasks' },
    { title: 'Payments today', value: money(todayPayments.reduce((sum, payment) => sum + payment.amount, 0)), page: 'paymentLedger', detail: 'View recorded payments' },
    { title: 'Products with no stock', value: noStock.length, page: 'inventory', detail: 'Review stock by area' },
  ];

  return <>
    <p className="live-hint">Today in Ethiopia · {today}</p>
    <div className="workspace-dashboard-grid">
      {cards.map((card) => <button type="button" className="workspace-dashboard-card" key={card.title}
        onClick={() => navigate(card.page)}>
        <span>{card.title}</span><strong>{card.value}</strong><small>{card.detail} →</small>
      </button>)}
    </div>
    <h2>Continue work</h2>
    <div className="workspace-menu">
      <button type="button" onClick={() => navigate('newOrder')}>Create customer order <span aria-hidden="true">→</span></button>
      <button type="button" onClick={() => navigate('catalogue')}>View products <span aria-hidden="true">→</span></button>
      <button type="button" onClick={() => navigate('purchases')}>Supplier purchases <span aria-hidden="true">→</span></button>
      <button type="button" onClick={() => navigate('receipt')}>Receive stock <span aria-hidden="true">→</span></button>
      <button type="button" onClick={() => navigate('overview')}>Reports <span aria-hidden="true">→</span></button>
    </div>
  </>;
}
