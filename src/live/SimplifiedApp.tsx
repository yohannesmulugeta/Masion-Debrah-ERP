import { StockWorkspace } from './StockWorkspace';
import { WarehouseWorkspace } from './WarehouseWorkspace';
import { FinanceWorkspace } from './FinanceWorkspace';
import { SalesWorkspace } from './SalesWorkspace';
import './simple.css';
import { useEffect, useState, type ReactNode } from 'react';
import type { Data } from './LiveApp';
import { LiveShell, type LiveTab } from './LiveShell';
import { ProductWorkspace } from './ProductWorkspace';
import { WorkspaceReports } from './WorkspaceReports';
import { WorkspaceDashboard } from './WorkspaceDashboard';
import { PurchaseWorkspace } from './PurchaseWorkspace';
import { WorkflowQueues } from './WorkflowQueues';
import { Field, WorkflowForm, val, type Client, type Perform, type Option } from './workflowForms';
import { etTime } from './workflowPresentation';
import { useWorkspaceRoute, pageTitles, type WorkspacePage } from './workspaceRoute';
import type { Tables } from '../types/database.generated';

type FormRenderer = (choices: Option[], selected?: string) => ReactNode;
export function SimplifiedApp({
  data,
  client,
  perform,
  busy,
  profile,
  actor,
  testing,
  selectedLocation,
  onLocation,
  onRefresh,
  onDataChanged,
  onSignOut,
  onScope,
  onRouteChange,
  error,
  message,
  failure,
  canSales,
  canStock,
  canFinance,
  dispatchForm,
  handoverForm,
}: {
  data: Data;
  client: Client;
  perform: Perform;
  busy: boolean;
  profile: Tables<'staff_profiles'>;
  actor: string;
  testing: boolean;
  selectedLocation: string;
  onLocation: (v: string) => void;
  onRefresh: () => void;
  onDataChanged: () => Promise<void>;
  onSignOut: () => void;
  onScope: (v: LiveTab) => void;
  onRouteChange: () => void;
  error: string;
  message: string;
  failure: { id: string; area: string; message: string } | null;
  canSales: boolean;
  canStock: boolean;
  canFinance: boolean;
  dispatchForm: FormRenderer;
  handoverForm: FormRenderer;
}) {
  const { route, navigate: go } = useWorkspaceRoute();
  const { page, order: orderId, record } = route;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('open');
  const order = data.orders.find((o) => o.id === orderId);
  const customer = data.customers.find((c) => c.id === order?.customer_id);
  const shipments = data.deliveries.filter((v) => !orderId || v.order_id === orderId);
  const batches = data.workflow.batches.filter((b) => !orderId || b.order_id === orderId);
  const activeOrders = data.orders.filter((o) => !['delivered', 'cancelled', 'refunded'].includes(o.status));
  const financePages = ['finance', 'payment', 'refund', 'paymentLedger', 'refundLedger', 'paymentProof'];
  const salesPages = [
    'sales',
    'newOrder',
    'quotes',
    'newQuote',
    'order',
    'orderPayments',
    'orderReservations',
    'history',
    'documents',
    'reserve',
    'extend',
    'release',
    'reservations',
  ];
  const scope: LiveTab =
    page === 'dashboard'
      ? 'overview'
      : ['overview', 'queues', 'issues'].includes(page)
        ? 'reports'
      : page === 'inventory'
        ? 'inventory'
        : financePages.includes(page)
          ? 'finance'
          : salesPages.includes(page)
            ? 'orders'
            : ['catalogue', 'catalogueAdmin'].includes(page)
              ? 'products'
              : 'deliveries';
  const navScope: LiveTab = scope === 'inventory' ? 'deliveries' : scope;
  useEffect(() => onScope(scope), [scope, onScope]);
  useEffect(onRouteChange, [page, orderId, record, onRouteChange]);
  const link = (text: string, target: WorkspacePage, targetOrder = orderId, targetRecord = '') => (
    <button type="button" onClick={() => go(target, targetOrder, targetRecord)}>
      {text}
    </button>
  );
  const parentPage: WorkspacePage =
    scope === 'finance'
      ? 'finance'
      : ['deliveries', 'inventory'].includes(scope)
        ? 'warehouse'
        : scope === 'products'
          ? 'catalogue'
        : scope === 'reports'
          ? 'overview'
          : scope === 'overview'
            ? 'dashboard'
          : 'sales';
  const viewOrder = (id: string) => go('order', id);
  function nextOrderAction(target: LiveTab) {
    if (target === 'inventory') {
      go('inventory');
      return;
    }
    if (target === 'finance') {
      go('payment', orderId);
      return;
    }
    if (target === 'reservations') {
      go(data.reservations.some((hold) => hold.order_id === orderId && hold.status === 'active')
        ? 'orderReservations' : 'reserve', orderId);
      return;
    }
    const active = batches.find((b) => !['void', 'dispatched'].includes(b.stage));
    if (active) {
      go('batch', orderId, active.id);
      return;
    }
    if (
      shipments.some((v) => ['out_for_delivery', 'failed', 'returned_for_review'].includes(v.delivery_status))
    ) {
      go('orderDeliveries', orderId);
      return;
    }
    go('prepare', orderId);
  }
  return (
    <LiveShell
      currentTab={navScope}
      onNavigate={(t) =>
        go(t === 'orders' ? 'sales' : t === 'deliveries' ? 'warehouse' : t === 'finance' ? 'finance'
          : t === 'products' ? 'catalogue' : t === 'overview' ? 'dashboard'
            : t === 'reports' ? 'overview' : 'dashboard')
      }
      locations={data.locations}
      selectedLocationId={selectedLocation}
      onLocationChange={onLocation}
      profile={profile}
      openOrders={activeOrders.length}
      activeReservations={data.reservations.filter((h) => h.status === 'active').length}
      onRefresh={onRefresh}
      onSignOut={onSignOut}
      busy={busy}
      testing={testing}
    >
      {error && (
        <p role="alert" className="live-error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="live-success">
          {message}
        </p>
      )}
      <div className="workspace-heading">
        <div>
          <h1 id="workspace-title" tabIndex={-1}>
            {pageTitles[page]}
          </h1>
          {order && page !== 'order' && (
            <p>
              {order.order_number} · {customer?.full_name}
            </p>
          )}
        </div>
        <div className="live-actions">
          {orderId && page !== 'order'
            ? link('Back to order', 'order')
            : !['sales', 'finance', 'warehouse', 'catalogue', 'overview', 'dashboard'].includes(page) &&
              link('Back to ' + pageTitles[parentPage], parentPage, '')}
          {page === 'catalogue' && ['admin', 'manager'].includes(profile.role) &&
            link('Catalogue administration', 'catalogueAdmin', '')}
        </div>
      </div>
      <div key={page + '-' + orderId + '-' + record} className="workspace-content">
        <SalesWorkspace
          search={search}
          setSearch={setSearch}
          filter={filter}
          setFilter={setFilter}
          data={data}
          route={route}
          go={go}
          client={client}
          perform={perform}
          busy={busy}
          canSales={canSales}
          canFinance={canFinance}
          profile={profile}
          testing={testing}
          actor={actor}
          nextOrderAction={nextOrderAction}
        />
        <FinanceWorkspace
          data={data}
          route={route}
          go={go}
          client={client}
          perform={perform}
          busy={busy}
          canFinance={canFinance}
          canStock={canStock}
          actor={actor}
        />
        <WarehouseWorkspace
          data={data}
          route={route}
          go={go}
          client={client}
          perform={perform}
          busy={busy}
          canStock={canStock}
          canFinance={canFinance}
          actor={actor}
          dispatchForm={dispatchForm}
          handoverForm={handoverForm}
        />
        <StockWorkspace
          data={data}
          route={route}
          go={go}
          client={client}
          perform={perform}
          busy={busy}
          canStock={canStock}
          actor={actor}
          profile={profile}
        />
        {(page === 'catalogue' || page === 'catalogueAdmin') && (
          <ProductWorkspace
            tools={page === 'catalogueAdmin'}
            products={data.products}
            balances={data.balances}
            locations={data.locations}
            canManage={page === 'catalogueAdmin' && ['admin', 'manager'].includes(profile.role)}
            busy={busy}
            client={client}
            perform={perform}
            onReceiveProduct={(id) => go('receipt', '', id)}
          />
        )}
        {page === 'purchases' && <PurchaseWorkspace client={client} products={data.products}
          balances={data.balances} warehouseId={data.locations.find((location) => location.code === 'WH')?.id}
          canManage={canStock}
          onDataChanged={onDataChanged} />}
        {page === 'overview' && (
          <WorkspaceReports data={data} location={selectedLocation} navigate={(target) => go(target)} />
        )}
        {page === 'dashboard' && <WorkspaceDashboard data={data} navigate={(target) => go(target)} />}
        {page === 'queues' && (
          <WorkflowQueues
            data={data}
            location={selectedLocation}
            openOrder={viewOrder}
            navigate={(target, id) => {
              const raw = id.slice(id.indexOf('-') + 1);
              const delivery = data.deliveries.find((v) => v.id === raw);
              if (delivery) {
                go('orderDeliveries', delivery.order_id);
                return;
              }
              const hold = data.reservations.find((h) => h.id === raw);
              if (hold) {
                go('orderReservations', hold.order_id);
                return;
              }
              const batch = data.workflow.batches.find((b) => b.id === raw);
              if (batch) {
                go('batch', batch.order_id, batch.id);
                return;
              }
              if (target === 'orders') go('quotes', '', raw);
              else if (target === 'operations')
                go(
                  data.workflow.requests.some((r) => r.id === raw) ? 'transfer' : 'receiveTransfer',
                  '',
                  raw,
                );
              else go(target === 'inventory' ? 'inventory' : 'issues');
            }}
          />
        )}
        {page === 'issues' && (
          <>
            {failure && (
              <section className="live-card">
                <h3>Flag rejected action</h3>
                <WorkflowForm
                  perform={perform}
                  success="Review case recorded."
                  save={(f) =>
                    client.rpc('erp_flag_issue', {
                      p_id: failure.id,
                      p_area: failure.area,
                      p_reference: val(f, 'reference'),
                      p_message: failure.message,
                    })
                  }
                >
                  <p>{failure.message}</p>
                  <Field label="Affected order, SKU or reference" name="reference" />
                  <button disabled={busy}>Record review case</button>
                </WorkflowForm>
              </section>
            )}
            {data.workflow.issues.map((i) => (
              <section className="live-card" key={i.id}>
                <h3>
                  {i.reference} · {i.resolved_at ? 'Resolved' : 'Awaiting review'}
                </h3>
                <p>
                  {i.message} · {etTime(i.created_at)}
                </p>
                {i.resolved_at ? (
                  <p>{i.resolution}</p>
                ) : (
                  <WorkflowForm
                    perform={perform}
                    success="Review resolved."
                    save={(f) =>
                      client.rpc('erp_resolve_issue', { p_id: i.id, p_resolution: val(f, 'resolution') })
                    }
                  >
                    <Field label="Resolution" name="resolution" />
                    <button disabled={busy}>Resolve case</button>
                  </WorkflowForm>
                )}
              </section>
            ))}
            {!failure && !data.workflow.issues.length && <p>No transaction review cases.</p>}
          </>
        )}
        {orderId && !order && (
          <p className="live-empty">This order could not be loaded. Return to Sales and refresh.</p>
        )}
      </div>
    </LiveShell>
  );
}
