import type { ReactNode } from 'react';
import type { Data } from './LiveApp';
import type { Tables } from '../types/database.generated';
import type { WorkspaceRoute, WorkspacePage } from './workspaceRoute';
import { WorkspaceRecords } from './WorkspaceRecords';
import { Field, Select, WorkflowForm, val, type Client, type Perform, type Option } from './workflowForms';
import { PreparationWorkspace } from './PreparationWorkspace';
import { EvidenceAttachment } from './EvidenceAttachment';
import { InventoryOverview } from './InventoryOverview';
import { orderHasStockForRemaining } from './orderPresentation';
type FormRenderer = (choices: Option[], selected?: string) => ReactNode;
type Navigation = (page: WorkspacePage, order?: string, record?: string) => void;

export function WarehouseWorkspace({
  data,
  route,
  go,
  client,
  perform,
  busy,
  canStock,
  canFinance,
  actor,
  dispatchForm,
  handoverForm,
}: {
  data: Data;
  route: WorkspaceRoute;
  go: Navigation;
  client: Client;
  perform: Perform;
  busy: boolean;
  canStock: boolean;
  canFinance: boolean;
  actor: string;
  dispatchForm: FormRenderer;
  handoverForm: FormRenderer;
}) {
  const { page, order: orderId, record } = route;
  const order = data.orders.find((o) => o.id === orderId);
  const payments = data.payments.filter((p) => !orderId || p.order_id === orderId);
  const shipments = data.deliveries.filter((v) => !orderId || v.order_id === orderId);
  const batches = data.workflow.batches.filter((b) => !orderId || b.order_id === orderId);
  const activeOrders = data.orders.filter((o) => !['delivered', 'cancelled', 'refunded'].includes(o.status));
  const pendingPaidOrders = activeOrders.filter((order) => order.balance_due === 0 &&
    data.lines.some((line) => line.order_id === order.id && line.quantity > data.deliveries
      .filter((delivery) => delivery.line_id === line.id && delivery.delivery_status !== 'returned_for_review')
      .reduce((total, delivery) => total + (delivery.quantity ?? 0), 0)));
  const orderNumber = (id: string) => data.orders.find((o) => o.id === id)?.order_number ?? 'Order';
  const product = (id: string) => {
    const p = data.products.find((p) => p.id === id);
    return p ? p.sku + ' · ' + p.name : 'Product';
  };
  const options = data.locations.filter((l) => l.is_active).map((l) => ({ value: l.id, label: l.name }));
  const link = (text: string, target: WorkspacePage, targetOrder = orderId, targetRecord = '') => (
    <button type="button" onClick={() => go(target, targetOrder, targetRecord)}>
      {text}
    </button>
  );
  const cards = (entries: [string, WorkspacePage][]) => (
    <div className="workspace-menu">
      {entries.map(([title, target]) => (
        <button key={target} onClick={() => go(target, orderId)}>
          {title}
          <span aria-hidden="true">→</span>
        </button>
      ))}
    </div>
  );
  const records = (headers: string[], rows: { id: string; cells: ReactNode[] }[]) => (
    <WorkspaceRecords headers={headers} rows={rows} />
  );
  const selectOrder = (target: WorkspacePage, choices: Tables<'sales_orders'>[]) => (
    <section className="live-card">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(target, val(new FormData(e.currentTarget), 'order'));
        }}
      >
        <Select
          label="Order"
          name="order"
          options={choices.map((o) => ({
            value: o.id,
            label: o.order_number + ' · ' + data.customers.find((c) => c.id === o.customer_id)?.full_name,
          }))}
        />
        <button disabled={!choices.length}>Continue</button>
      </form>
    </section>
  );
  const preparationProps = {
    customers: data.customers,
    reservations: data.reservations,
    orders: data.orders,
    lines: data.lines,
    products: data.products,
    areas: options,
    balances: data.balances,
    deliveries: data.deliveries,
    batches: data.workflow.batches,
    client,
    perform,
    busy,
    actor,
    orderId,
  };
  const evidence = (kind: 'payment' | 'handover') => (
    <EvidenceAttachment
      kind={kind}
      choices={
        kind === 'payment'
          ? payments.map((p) => ({ id: p.id, label: orderNumber(p.order_id) + ' · ' + p.reference_no }))
          : shipments
              .filter((v) => v.delivery_status === 'delivered')
              .map((v) => ({ id: v.id, label: orderNumber(v.order_id) + ' · ' + v.signed_reference }))
      }
      evidence={data.evidence.filter((e) =>
        kind === 'payment'
          ? payments.some((p) => p.id === e.payment_id)
          : shipments.some((v) => v.id === e.delivery_id),
      )}
      canUpload={kind === 'payment' ? canFinance : canStock}
      busy={busy}
      client={client}
      userId={actor}
      perform={perform}
    />
  );
  const deliveryRows = shipments.map((v) => ({
    id: v.id,
    cells: [
      orderNumber(v.order_id),
      product(v.product_id ?? ''),
      v.quantity,
      v.delivery_status.replaceAll('_', ' '),
      <div className="live-actions">
        {data.workflow.batches.some((b) => b.delivery_id === v.id)
          ? link(
              'Open delivery',
              'batch',
              v.order_id,
              data.workflow.batches.find((b) => b.delivery_id === v.id)!.id,
            )
          : v.delivery_status === 'out_for_delivery'
            ? link('Record handover', 'sign', v.order_id, v.id)
            : null}
        {v.delivery_status === 'out_for_delivery' && link('Report problem', 'failure', v.order_id, v.id)}
        {v.delivery_status === 'out_for_delivery' && link('Transport', 'transport', v.order_id, v.id)}
        {v.delivery_status === 'failed' && canStock && (
          <button
            disabled={busy}
            onClick={() =>
              void perform(
                () => client.rpc('erp_receive_failed_delivery', { p_delivery_id: v.id }),
                'Returned item moved into quarantine.',
              )
            }
          >
            Receive to quarantine
          </button>
        )}
      </div>,
    ],
  }));
  const legacyLines = data.lines
    .filter(
      (l) =>
        activeOrders.some((o) => o.id === l.order_id && o.balance_due === 0) &&
        (!orderId || l.order_id === orderId) &&
        !data.workflow.batches.some((b) => b.order_id === l.order_id),
    )
    .map((l) => ({ value: l.id, label: orderNumber(l.order_id) + ' · ' + product(l.product_id) }));

  return (
    <>
      {page === 'warehouse' && (
        <>
          <div className="sale-list-metrics" aria-label="Warehouse overview">
            <div><span>Paid orders to prepare</span><strong>{pendingPaidOrders.length}</strong></div>
            <div><span>Needs stock</span><strong>{pendingPaidOrders.filter((order) => !orderHasStockForRemaining(data, order.id)).length}</strong></div>
            <div><span>Out for delivery</span><strong>{data.deliveries.filter((delivery) => delivery.delivery_status === 'out_for_delivery').length}</strong></div>
          </div>
          <InventoryOverview data={data} />
          {cards([
            ['Deliveries', 'deliveries'],
            ['Stock by area', 'inventory'],
            ['Receive stock', 'receipt'],
            ['Supplier purchases', 'purchases'],
            ['Room transfers', 'transfers'],
            ['Opening counts', 'opening'],
          ])}
          <h2>Orders to prepare</h2>
          {records(
            ['Order', 'Customer', 'Next action', ''],
            pendingPaidOrders
              .map((o) => {
                const batch = data.workflow.batches.find(
                  (b) => b.order_id === o.id && !['void', 'dispatched'].includes(b.stage),
                );
                const hasStock = orderHasStockForRemaining(data, o.id);
                return {
                  id: o.id,
                  cells: [
                    o.order_number,
                    data.customers.find((c) => c.id === o.customer_id)?.full_name,
                    batch ? batch.stage.replaceAll('_', ' ') : hasStock ? 'Ready to prepare' : 'Furniture needs stock',
                    batch
                      ? link('Continue preparation', 'batch', o.id, batch.id)
                      : hasStock ? link('Prepare order', 'prepare', o.id) : link('View stock', 'inventory', ''),
                  ],
                };
              }),
          )}
        </>
      )}
      {page === 'prepare' &&
        canStock &&
        (order ? (
          <PreparationWorkspace
            {...preparationProps}
            view="create"
            onCreated={(id) => go('batch', orderId, id)}
          />
        ) : (
          selectOrder(
            'prepare',
            activeOrders.filter((o) => o.balance_due === 0),
          )
        ))}
      {page === 'batch' && <PreparationWorkspace {...preparationProps} view="batch" batchId={record} />}
      {(page === 'deliveries' || page === 'orderDeliveries') && (
        <>
          {order &&
            canStock &&
            order.balance_due === 0 &&
            !['delivered', 'cancelled', 'refunded'].includes(order.status) &&
            link('Prepare remaining items', 'prepare')}
          {records(['Order', 'Product', 'Quantity', 'Status', ''], deliveryRows)}
          {order &&
            batches
              .filter((b) => !['void', 'dispatched'].includes(b.stage))
              .map((b) => <p key={b.id}>{link('Continue preparation', 'batch', order.id, b.id)}</p>)}
          {page === 'deliveries' &&
            cards([
              ['Dispatch existing orders', 'legacyDispatch'],
              ['Signed documents', 'deliveryDocuments'],
            ])}
        </>
      )}
      {page === 'legacyDispatch' && canStock && (
        <section className="live-card">
          <h3>Dispatch existing order</h3>
          {dispatchForm(legacyLines, legacyLines.length === 1 ? legacyLines[0].value : undefined)}
        </section>
      )}
      {page === 'sign' && canStock && (
        <section className="live-card">
          <h3>Record signed handover</h3>
          {handoverForm(
            shipments
              .filter((v) => v.id === record && v.delivery_status === 'out_for_delivery')
              .map((v) => ({ value: v.id, label: orderNumber(v.order_id) + ' · ' + v.recipient_name })),
            record,
          )}
        </section>
      )}
      {page === 'failure' &&
        canStock &&
        shipments.some((v) => v.id === record && v.delivery_status === 'out_for_delivery') && (
          <section className="live-card">
            <h3>Failed delivery</h3>
            <WorkflowForm
              perform={perform}
              success="Delivery marked failed. Await physical return."
              save={(f) =>
                client.rpc('erp_fail_delivery', { p_delivery_id: record, p_reason: val(f, 'reason') })
              }
            >
              <p>{orderNumber(orderId)}</p>
              <Field label="Failure reason" name="reason" />
              <button disabled={busy}>Record failed delivery</button>
            </WorkflowForm>
          </section>
        )}
      {page === 'transport' &&
        canStock &&
        shipments.some((v) => v.id === record && v.delivery_status === 'out_for_delivery') && (
          <section className="live-card">
            <h3>Update transport</h3>
            <WorkflowForm
              perform={perform}
              success="Transport assignment saved."
              save={(f) =>
                client.rpc('erp_assign_delivery_transport', {
                  p_delivery: record,
                  p_carrier: val(f, 'carrier'),
                  p_planned_date: val(f, 'date'),
                })
              }
            >
              <Field
                label="Driver or carrier"
                name="carrier"
                defaultValue={shipments.find((v) => v.id === record)?.carrier_name ?? ''}
              />
              <Field
                label="Planned delivery date"
                name="date"
                type="date"
                defaultValue={shipments.find((v) => v.id === record)?.planned_delivery_date ?? ''}
              />
              <button disabled={busy}>Save transport assignment</button>
            </WorkflowForm>
          </section>
        )}
      {page === 'deliveryDocuments' && evidence('handover')}
    </>
  );
}
