import { useEffect, useState } from 'react';

export const pageTitles = {
  dashboard: 'Dashboard',
  sales: 'Sales',
  newOrder: 'New order',
  quotes: 'Quotations',
  newQuote: 'New quotation',
  order: 'Order overview',
  orderPayments: 'Order payments',
  orderReservations: 'Order reservations',
  orderDeliveries: 'Order deliveries',
  history: 'Order history',
  documents: 'Order documents',
  finance: 'Finance',
  payment: 'Record payment',
  refund: 'Refund and cancellation',
  paymentLedger: 'Payment records',
  refundLedger: 'Refund records',
  paymentProof: 'Payment proof',
  warehouse: 'Warehouse',
  prepare: 'Prepare order',
  batch: 'Preparation',
  deliveries: 'Deliveries',
  legacyDispatch: 'Dispatch existing order',
  sign: 'Record signed handover',
  failure: 'Failed delivery',
  transport: 'Update transport',
  deliveryDocuments: 'Signed documents',
  reservations: 'Reservations',
  reserve: 'Reserve stock',
  extend: 'Extend reservation',
  release: 'Release expired hold',
  inventory: 'Stock by area',
  receipt: 'Receive stock',
  transfers: 'Room transfers',
  newTransfer: 'Request transfer',
  transfer: 'Transfer decision',
  receiveTransfer: 'Receive transfer',
  directTransfer: 'Direct transfer',
  receipts: 'Receipt records',
  purchases: 'Supplier purchases',
  opening: 'Opening counts',
  catalogue: 'Company catalogue',
  catalogueAdmin: 'Catalogue administration',
  overview: 'Reports',
  queues: 'Work queues',
  issues: 'Transaction reviews',
} as const;
export type WorkspacePage = keyof typeof pageTitles;
export type WorkspaceRoute = { page: WorkspacePage; order: string; record: string };
function readRoute(): WorkspaceRoute {
  const [path, query = ''] = window.location.hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  return {
    page: Object.hasOwn(pageTitles, path) ? (path as WorkspacePage) : 'dashboard',
    order: params.get('order') ?? '',
    record: params.get('record') ?? '',
  };
}
export function useWorkspaceRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const sync = () => {
      if (window.location.hash.split('?')[0] === '#more') {
        window.history.replaceState(null, '', '#dashboard');
      }
      setRoute(readRoute());
    };
    if (window.location.hash.split('?')[0] === '#more') sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById('workspace-title')?.focus();
  }, [route.page, route.order, route.record]);
  const navigate = (page: WorkspacePage, order = '', record = '') => {
    const params = new URLSearchParams();
    if (order) params.set('order', order);
    if (record) params.set('record', record);
    window.location.hash = page + (params.size ? '?' + params : '');
    setRoute({ page, order, record });
  };
  return { route, navigate };
}
