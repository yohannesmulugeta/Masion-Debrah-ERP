import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Tables } from '../types/database.generated';
import { money, etTime } from './workflowPresentation';

type Purchase = {
  id: string;
  reference: string;
  supplier_name: string;
  product_id: string;
  quantity: number;
  unit_cost: number;
  note: string;
  receipt_movement_id: string | null;
  returned_quantity: number;
  created_at: string;
};
type CostChange = { id: string; purchase_id: string; previous_cost: number; new_cost: number; reason: string; changed_at: string };
type SupplierReturn = { id: string; purchase_id: string; reference: string; quantity: number; reason: string; created_at: string };
type Action = 'receive' | 'cost' | 'return';
const value = (form: HTMLFormElement, name: string) => String(new FormData(form).get(name) ?? '').trim();

export function PurchaseWorkspace({ client, products, balances, warehouseId, canManage, onDataChanged }: {
  client: SupabaseClient;
  products: Tables<'products'>[];
  balances: Tables<'stock_balances'>[];
  warehouseId: string | undefined;
  canManage: boolean;
  onDataChanged: () => Promise<void>;
}) {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [changes, setChanges] = useState<CostChange[]>([]);
  const [returns, setReturns] = useState<SupplierReturn[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [action, setAction] = useState<Action | null>(null);
  const [search, setSearch] = useState('');
  const selected = purchases.find((purchase) => purchase.id === selectedId);
  const productName = (id: string) => {
    const product = products.find((item) => item.id === id);
    return product ? `${product.sku} · ${product.name}` : 'Product unavailable';
  };
  const warehouseAvailable = (productId: string) => {
    const balance = balances.find((item) => item.product_id === productId && item.location_id === warehouseId);
    return Math.max(0, (balance?.sellable_on_hand ?? 0) - (balance?.active_reserved ?? 0));
  };

  const reload = useCallback(async () => {
    const [purchaseResult, changeResult, returnResult] = await Promise.all([
      client.from('erp_supplier_purchases').select('*').order('created_at', { ascending: false }),
      client.from('erp_purchase_cost_changes').select('*').order('changed_at', { ascending: false }),
      client.from('erp_supplier_returns').select('*').order('created_at', { ascending: false }),
    ]);
    const failure = purchaseResult.error ?? changeResult.error ?? returnResult.error;
    if (failure) throw failure;
    setPurchases((purchaseResult.data ?? []) as Purchase[]);
    setChanges((changeResult.data ?? []) as CostChange[]);
    setReturns((returnResult.data ?? []) as SupplierReturn[]);
  }, [client]);

  useEffect(() => {
    let active = true;
    reload().catch((failure: Error) => { if (active) setError(failure.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  async function run(task: () => PromiseLike<{ error: { message: string } | null }>, success: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await task();
      if (result.error) throw new Error(
        'code' in result.error && result.error.code === '23505'
          ? 'This reference has already been recorded.'
          : result.error.message,
      );
      await reload();
      setAction(null);
      try {
        await onDataChanged();
        setMessage(success);
      } catch {
        setMessage(`${success} Other pages could not be refreshed. Use Refresh Data before another action.`);
      }
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The action could not be saved.');
      return false;
    } finally { setBusy(false); }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void run(() => client.rpc('erp_create_supplier_purchase', {
      p_reference: value(form, 'reference'), p_supplier: value(form, 'supplier'),
      p_product: value(form, 'product'), p_quantity: Number(value(form, 'quantity')),
      p_unit_cost: Number(value(form, 'cost')), p_note: value(form, 'note'),
    }), 'Purchase recorded. Receive it when the goods arrive.').then((saved) => { if (saved) form.reset(); });
  }

  function submitAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !action) return;
    const form = event.currentTarget;
    if (action === 'cost') {
      void run(() => client.rpc('erp_adjust_supplier_purchase_cost', {
        p_purchase: selected.id, p_cost: Number(value(form, 'cost')), p_reason: value(form, 'reason'),
      }), 'Cost updated and change recorded.');
    } else if (action === 'return') {
      void run(() => client.rpc('erp_return_supplier_purchase', {
        p_purchase: selected.id, p_reference: value(form, 'reference'),
        p_quantity: Number(value(form, 'quantity')), p_reason: value(form, 'reason'),
      }), 'Supplier return recorded and warehouse stock updated.');
    }
  }

  const visible = purchases.filter((purchase) =>
    `${purchase.reference} ${purchase.supplier_name} ${productName(purchase.product_id)}`
      .toLowerCase().includes(search.trim().toLowerCase()));

  return <>
    {loading && <p role="status">Loading purchases…</p>}
    {error && <p className="live-error" role="alert">{error}</p>}
    {message && <p className="live-success" role="status">{message}</p>}
    {canManage && <section className="live-card">
      <h2>New supplier purchase</h2>
      <p className="live-hint">One furniture product and one warehouse receipt per purchase reference.</p>
      <form onSubmit={create} className="purchase-form">
        <label className="live-field"><span>Purchase reference</span><input name="reference" required /></label>
        <label className="live-field"><span>Supplier or source</span><input name="supplier" required /></label>
        <label className="live-field"><span>Product</span><select name="product" required defaultValue=""><option value="">Choose product</option>
          {products.map((product) => <option key={product.id} value={product.id}>{product.sku} · {product.name}</option>)}
        </select></label>
        <label className="live-field"><span>Quantity</span><input name="quantity" type="number" min="1" step="1" required /></label>
        <label className="live-field"><span>Unit cost in ETB</span><input name="cost" type="number" min="0" step="0.01" required /></label>
        <label className="live-field"><span>Notes</span><input name="note" /></label>
        <button className="live-primary" disabled={busy || loading || !products.length}>{busy ? 'Saving…' : 'Record purchase'}</button>
      </form>
    </section>}
    <section className="live-card">
      <h2>Supplier purchases</h2>
      <label className="live-field workspace-record-search"><span>Find purchase, supplier or product</span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      {visible.length ? <div className="live-table-wrap"><table className="purchase-table"><thead><tr>
        <th>Reference</th><th>Date</th><th>Supplier</th><th>Product</th><th>Quantity</th><th>Unit cost</th><th>Status</th><th>Action</th>
      </tr></thead><tbody>{visible.map((purchase) => <tr key={purchase.id}>
        <td data-label="Reference">{purchase.reference}</td><td data-label="Date">{etTime(purchase.created_at)}</td><td data-label="Supplier">{purchase.supplier_name}</td>
        <td data-label="Product">{productName(purchase.product_id)}</td><td data-label="Quantity">{purchase.quantity}</td><td data-label="Unit cost">{money(Number(purchase.unit_cost))}</td>
        <td data-label="Status">{purchase.receipt_movement_id ? `${purchase.quantity - purchase.returned_quantity} kept · ${purchase.returned_quantity} returned` : 'Awaiting receipt'}</td>
        <td data-label="Action">{canManage && <div className="live-actions">
          {!purchase.receipt_movement_id && <button disabled={busy} onClick={() => { setSelectedId(purchase.id); setAction('receive'); }}>Receive</button>}
          <button disabled={busy} onClick={() => { setSelectedId(purchase.id); setAction('cost'); }}>Change cost</button>
          {purchase.receipt_movement_id && purchase.returned_quantity < purchase.quantity &&
            (warehouseAvailable(purchase.product_id) > 0
              ? <button disabled={busy} onClick={() => { setSelectedId(purchase.id); setAction('return'); }}>Return</button>
              : <span>No unreserved Warehouse stock</span>)}
        </div>}</td>
      </tr>)}</tbody></table></div> : <p className="live-empty">{purchases.length ? 'No purchases match this search.' : 'No supplier purchases recorded.'}</p>}
    </section>
    {canManage && selected && action && <section className="live-card" aria-label={`${action} purchase`}>
      <h2>{action === 'receive' ? 'Confirm warehouse receipt' : action === 'return' ? 'Return to supplier' : 'Change purchase cost'}</h2>
      <p>{selected.reference} · {productName(selected.product_id)} · {selected.supplier_name}</p>
      {action === 'receive' ? <><p>{selected.quantity} units will enter Warehouse stock.</p>
        <div className="live-actions"><button className="live-primary" disabled={busy} onClick={() => void run(
          () => client.rpc('erp_receive_supplier_purchase', { p_purchase: selected.id }), 'Purchase received into Warehouse stock.')}>Confirm receipt</button>
          <button disabled={busy} onClick={() => setAction(null)}>Cancel</button></div></> :
        <form onSubmit={submitAction}>
          {action === 'return' && <><label className="live-field"><span>Return reference</span><input name="reference" required /></label>
            <label className="live-field"><span>Quantity to return</span><input name="quantity" type="number" min="1" max={Math.min(selected.quantity - selected.returned_quantity, warehouseAvailable(selected.product_id))} step="1" required /></label></>}
          {action === 'cost' && <label className="live-field"><span>Revised unit cost in ETB</span><input name="cost" type="number" min="0" step="0.01" defaultValue={selected.unit_cost} required /></label>}
          <label className="live-field"><span>Reason</span><input name="reason" required /></label>
          <div className="live-actions"><button className="live-primary" disabled={busy}>Save {action}</button>
            <button type="button" disabled={busy} onClick={() => setAction(null)}>Cancel</button></div>
        </form>}
    </section>}
    {changes.length > 0 && <section className="live-card"><h2>Cost changes</h2><div className="live-table-wrap"><table className="purchase-table">
      <thead><tr><th>Purchase</th><th>Previous</th><th>Revised</th><th>Reason</th><th>Date</th></tr></thead>
      <tbody>{changes.map((change) => <tr key={change.id}><td data-label="Purchase">{purchases.find((p) => p.id === change.purchase_id)?.reference}</td>
        <td data-label="Previous">{money(Number(change.previous_cost))}</td><td data-label="Revised">{money(Number(change.new_cost))}</td><td data-label="Reason">{change.reason}</td><td data-label="Date">{etTime(change.changed_at)}</td></tr>)}</tbody>
    </table></div></section>}
    {returns.length > 0 && <section className="live-card"><h2>Supplier returns</h2><div className="live-table-wrap"><table className="purchase-table">
      <thead><tr><th>Return reference</th><th>Purchase</th><th>Quantity</th><th>Reason</th><th>Date</th></tr></thead>
      <tbody>{returns.map((item) => <tr key={item.id}><td data-label="Return reference">{item.reference}</td><td data-label="Purchase">{purchases.find((p) => p.id === item.purchase_id)?.reference}</td>
        <td data-label="Quantity">{item.quantity}</td><td data-label="Reason">{item.reason}</td><td data-label="Date">{etTime(item.created_at)}</td></tr>)}</tbody>
    </table></div></section>}
  </>;
}
