import type { ReactNode } from 'react';
import type { Data } from './LiveApp';
import type { Tables } from '../types/database.generated';
import type { WorkspaceRoute, WorkspacePage } from './workspaceRoute';
import { WorkspaceRecords } from './WorkspaceRecords';
import { type Client, type Perform } from './workflowForms';
import { StockOperations } from './StockOperations';
import { TransferRequests } from './TransferRequests';
import { OpeningStockWorkspace } from './OpeningStockWorkspace';
type Navigation = (page: WorkspacePage, order?: string, record?: string) => void;

export function StockWorkspace({
  data,
  route,
  go,
  client,
  perform,
  busy,
  canStock,
  actor,
  profile,
  selectedLocation,
}: {
  data: Data;
  route: WorkspaceRoute;
  go: Navigation;
  client: Client;
  perform: Perform;
  busy: boolean;
  canStock: boolean;
  actor: string;
  profile: Tables<'staff_profiles'>;
  selectedLocation: string;
}) {
  const { page, order: orderId, record } = route;
  const product = (id: string) => {
    const p = data.products.find((p) => p.id === id);
    return p ? p.sku + ' · ' + p.name : 'Product';
  };
  const area = (id: string) => data.locations.find((l) => l.id === id)?.name ?? 'Area';
  const options = data.locations.filter((l) => l.is_active).map((l) => ({ value: l.id, label: l.name }));
  const link = (text: string, target: WorkspacePage, targetOrder = orderId, targetRecord = '') => (
    <button type="button" onClick={() => go(target, targetOrder, targetRecord)}>
      {text}
    </button>
  );
  const records = (headers: string[], rows: { id: string; cells: ReactNode[] }[]) => (
    <WorkspaceRecords headers={headers} rows={rows} />
  );
  const stockProps = {
    products: data.products,
    locations: data.locations,
    balances: data.balances,
    transfers: data.transfers,
    receipts: data.receipts,
    initialProduct: record,
    canStock,
    busy,
    client,
    actor,
    perform,
    company: 'Maison Debrah',
  };

  return (
    <>
      {page === 'inventory' &&
        records(
          ['Product', 'Area', 'On hand', 'Reserved', 'Available', 'Damaged', 'Quarantine'],
          data.balances
            .filter((b) => selectedLocation === 'all' || b.location_id === selectedLocation)
            .map((b) => ({
              id: b.product_id + b.location_id,
              cells: [
                product(b.product_id),
                area(b.location_id),
                b.sellable_on_hand,
                b.active_reserved,
                b.sellable_on_hand - b.active_reserved,
                b.damaged_count,
                b.quarantine_count,
              ],
            })),
        )}
      {page === 'receipt' && (
        <>
          <StockOperations {...stockProps} view="receipt" />
          {link('Receipt records', 'receipts', '')}
        </>
      )}
      {page === 'receipts' && <StockOperations {...stockProps} view="receipts" />}
      {page === 'directTransfer' && <StockOperations {...stockProps} view="transfer" />}
      {page === 'receiveTransfer' && (
        <StockOperations
          {...stockProps}
          view="transfer-register"
          key={record}
          initialTransfer={record}
          transfers={data.transfers.filter((t) => t.id === record)}
        />
      )}
      {page === 'transfers' && (
        <>
          <div className="live-actions">
            {canStock && link('Request transfer', 'newTransfer', '')}
            {canStock && link('Direct transfer', 'directTransfer', '')}
          </div>
          {records(
            ['Reference', 'Product', 'Route', 'Status', ''],
            data.workflow.requests
              .map((r) => ({
                id: r.id,
                cells: [
                  r.reference,
                  product(r.product_id),
                  area(r.source_id) + ' → ' + area(r.destination_id),
                  r.transfer_id
                    ? data.transfers.find((t) => t.id === r.transfer_id)?.received_at
                      ? 'Received'
                      : 'In transit'
                    : r.decision,
                  link('View transfer', 'transfer', '', r.id),
                ],
              }))
              .concat(
                data.transfers
                  .filter((t) => !data.workflow.requests.some((r) => r.transfer_id === t.id))
                  .map((t) => ({
                    id: t.id,
                    cells: [
                      t.reference,
                      product(t.product_id),
                      area(t.source_id) + ' → ' + area(t.destination_id),
                      t.received_at ? 'Received' : 'In transit',
                      link('View receipt', 'receiveTransfer', '', t.id),
                    ],
                  })),
              ),
          )}
        </>
      )}
      {(page === 'newTransfer' || page === 'transfer') && (
        <TransferRequests
          requests={data.workflow.requests}
          transfers={data.transfers}
          areas={options}
          products={data.products.map((p) => ({ value: p.id, label: p.sku + ' · ' + p.name }))}
          client={client}
          perform={perform}
          busy={busy}
          view={page === 'newTransfer' ? 'create' : 'detail'}
          requestId={record}
          onCreated={(id) => go('transfer', '', id)}
          onReceive={(id) => go('receiveTransfer', '', id)}
        />
      )}
      {page === 'opening' && (
        <OpeningStockWorkspace
          products={data.products}
          locations={data.locations}
          balances={data.balances}
          canManage={['admin', 'manager'].includes(profile.role)}
          client={client}
          perform={perform}
          busy={busy}
        />
      )}
    </>
  );
}
