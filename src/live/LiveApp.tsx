import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ArrowRight, BookmarkCheck, Boxes, CreditCard, PlusCircle, TrendingUp, Truck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Enums, Tables } from '../types/database.generated';
import { LiveShell, type LiveTab } from './LiveShell';
import { ProductWorkspace } from './ProductWorkspace';
import { OpeningStockWorkspace } from './OpeningStockWorkspace';
import { StockOperations } from './StockOperations';
import { EvidenceAttachment } from './EvidenceAttachment';
import { dispatchRetry } from './dispatchRetry';
import { SimplifiedApp } from './SimplifiedApp';
import { OrderDetail } from './OrderDetail';
import { Field, Select, WorkflowForm, val } from './workflowForms';
import { allRows, emptyWorkflow, isolatedReview, workflowEnabled, readWorkflow, type WorkflowData } from './workflowData';
import { etDay, etTime, originalHold, reservationLabel } from './workflowPresentation';
import { QuotationRegister } from './QuotationRegister';
import { TransferRequests } from './TransferRequests';
import { PreparationWorkspace } from './PreparationWorkspace';
import { WorkflowQueues } from './WorkflowQueues';
import './live.css';

type Profile = Tables<'staff_profiles'>;
type Location = Tables<'locations'>;
type Product = Tables<'products'>;
type Balance = Tables<'stock_balances'>;
type Order = Tables<'sales_orders'>;
type Line = Tables<'sales_order_lines'>;
type Customer = Tables<'customers'>;
type Reservation = Tables<'reservations'>;
type Delivery = Tables<'deliveries'>;
type Payment = Tables<'payments'>;
type Refund = Tables<'refunds'>;
type Movement = Tables<'stock_movements'>;
type Evidence = Tables<'erp_evidence'>;
export type Data = {
  workflow:WorkflowData; holds:Movement[];
  locations: Location[]; products: Product[]; balances: Balance[];
  orders: Order[]; lines: Line[]; customers: Customer[];
  reservations: Reservation[]; deliveries: Delivery[];
  payments: Payment[]; refunds: Refund[]; movements: Movement[];
  evidence: Evidence[]; transfers: Tables<'erp_room_transfers'>[]; receipts: Movement[];
};

const emptyData: Data = { workflow:emptyWorkflow, holds:[], locations: [], products: [], balances: [], orders: [], lines: [], customers: [], reservations: [], deliveries: [], payments: [], refunds: [], movements: [], evidence: [], transfers: [], receipts: [] };
const money = (value: number | null | undefined) => `${Number(value ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;
const date = etTime;
const value = (form: HTMLFormElement, key: string) => String(new FormData(form).get(key) ?? '').trim();
const int = (form: HTMLFormElement, key: string) => Number(value(form, key));
const dateTime = (form: HTMLFormElement, key: string) => new Date(value(form, key) + '+03:00').toISOString();
const localDateTimeInDays = (days: number) => {
  const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Date(target.getTime() + 3 * 3600000).toISOString().slice(0, 16);
};

async function readData(): Promise<Data> {
  const client = supabase;
  if (!client) throw new Error('Live backend is not configured');
  const results = await Promise.all([
    allRows((a,b) => client.from('locations').select('*').order('code').order('id').range(a,b)),
    allRows((a,b) => client.from('products').select('*').order('name').order('id').range(a,b)),
    allRows((a,b) => client.from('stock_balances').select('*').order('product_id').order('location_id').range(a,b)),
    allRows((a,b) => client.from('sales_orders').select('*').order('created_at', { ascending: false }).order('id').range(a,b)),
    allRows((a,b) => client.from('sales_order_lines').select('*').order('id').range(a,b)),
    allRows((a,b) => client.from('customers').select('*').order('id').range(a,b)),
    allRows((a,b) => client.from('reservations').select('*').order('created_at', { ascending: false }).order('id').range(a,b)),
    allRows((a,b) => client.from('deliveries').select('*').order('created_at', { ascending: false }).order('id').range(a,b)),
    allRows((a,b) => client.from('payments').select('*').order('created_at', { ascending: false }).order('id').range(a,b)),
    allRows((a,b) => client.from('refunds').select('*').order('created_at', { ascending: false }).order('id').range(a,b)),
    client.from('stock_movements').select('*').order('created_at', { ascending: false }).limit(5),
    allRows((a,b) => client.from('erp_evidence').select('*').order('created_at', { ascending: false }).order('id').range(a,b)),
    allRows((a,b) => client.from('erp_room_transfers').select('*').order('dispatched_at', { ascending: false }).order('id').range(a,b)),
    allRows((a,b) => client.from('stock_movements').select('*').eq('movement_type', 'receipt').not('supplier_name', 'is', null).order('created_at', { ascending: false }).order('id').range(a,b)),
    allRows((a,b) => client.from('stock_movements').select('*').in('movement_type',['reservation_hold','reservation_release']).order('id').range(a,b)),
    readWorkflow().then(data=>({data,error:null})),
  ] as const);
  const failure = results.find(result => result.error);
  if (failure?.error) throw failure.error;
  return {
    workflow:results[15].data, holds:results[14].data ?? [],
    locations: [...(results[0].data ?? [])].sort((a, b) =>
      Number(b.type === 'warehouse') - Number(a.type === 'warehouse') || a.code.localeCompare(b.code)),
    products: results[1].data ?? [],
    balances: results[2].data ?? [], orders: results[3].data ?? [],
    lines: results[4].data ?? [], customers: results[5].data ?? [],
    reservations: results[6].data ?? [], deliveries: results[7].data ?? [],
    payments: results[8].data ?? [], refunds: results[9].data ?? [],
    movements: results[10].data ?? [],
    evidence: results[11].data ?? [],
    transfers: results[12].data ?? [], receipts: results[13].data ?? [],
  };
}

async function duringStartup<T>(request: PromiseLike<T>, step: string): Promise<T> {
  let timeout: number | undefined;
  try {
    return await Promise.race([
      Promise.resolve(request),
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(() => reject(new Error(`${step} took too long. Check your connection and try again.`)), 12000);
      }),
    ]);
  } finally {
    window.clearTimeout(timeout);
  }
}

export function LiveApp() {
  useEffect(() => { document.title = 'Maison Debrah ERP | Staff'; }, []);
  const [passwordSetup, setPasswordSetup] = useState(() => new URLSearchParams(window.location.search).get('setup') === '1');
  const [resetMode, setResetMode] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [testingActor, setTestingActor] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [data, setData] = useState<Data>(emptyData);
  const [tab, setTab] = useState<LiveTab>('overview');
  const [receiptProductId, setReceiptProductId] = useState('');
  const [workflowOrderId, setWorkflowOrderId] = useState('');
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [loading, setLoading] = useState(true);
  const [loadingStage, setLoadingStage] = useState('Connecting to your staff session…');
  const [startupError, setStartupError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [linkExpired] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('error_code') === 'otp_expired');
  const [failure,setFailure]=useState<{id:string;area:string;message:string}|null>(null);
  const [quotationMode,setQuotationMode]=useState(false);
  const quoteAttempt=useRef(crypto.randomUUID());
  const submitting=useRef(false);
  const [orderItems, setOrderItems] = useState([{ product_id: '', quantity: 1 }]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<'all' | 'open' | 'closed'>('open');
  const [stockPlanConfirmed, setStockPlanConfirmed] = useState(false);
  const [needsRefresh,setNeedsRefresh]=useState(false);
  const client = supabase;

  const refresh = useCallback(async () => { setData(await readData()); }, []);
  const clearFeedback=useCallback(()=>{setError('');setMessage('')},[]);
  useEffect(() => {
    if (!client) return;
    let active = true;
    void (async () => {
      try {
        const result = await duringStartup(client.rpc('erp_testing_status'), 'Access mode');
        if (result.error) throw result.error;
        const status = result.data;
        if (status && typeof status === 'object' && !Array.isArray(status)
          && status.enabled === true && typeof status.actor_id === 'string') {
          const records = await duringStartup(readData(), 'Shared testing records');
          if (!active) return;
          setTestingActor(status.actor_id);
          setProfile({ id: status.actor_id, full_name: 'Shared testing', email: 'No sign-in required',
            role: 'admin', is_active: true, default_location_id: null, created_at: '', updated_at: '' });
          setData(records);
          setLoading(false);
        }
        if (active) setAccessChecked(true);
      } catch (cause) {
        if (active) {
          setStartupError(cause instanceof Error ? cause.message : String(cause));
          setLoading(false);
        }
      }
    })();
    return () => { active = false; };
  }, [client]);
  useEffect(() => {
    if (!client) { setLoading(false); return; }
    if (!accessChecked || testingActor) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      if (active) {
        setStartupError('The staff session took too long to load. Check your connection and try again.');
        setLoading(false);
      }
    }, 12000);
    const { data: subscription } = client.auth.onAuthStateChange((event, next) => {
      if (!active || !['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'PASSWORD_RECOVERY'].includes(event)) return;
      window.clearTimeout(timeout);
      setStartupError('');
      setSession(previous => previous?.user.id === next?.user.id ? previous : next);
      if (!next) setLoading(false);
    });
    return () => { active = false; window.clearTimeout(timeout); subscription.subscription.unsubscribe(); };
  }, [client, accessChecked, testingActor]);
  useEffect(() => {
    if (!accessChecked || testingActor) return;
    if (!client || !session) { setProfile(null); setData(emptyData); return; }
    let active = true;
    setLoading(true);
    setLoadingStage('Loading your staff profile…');
    void (async () => {
      try {
        const { data: staff, error: profileError } = await duringStartup(
          client.from('staff_profiles').select('*').eq('id', session.user.id).maybeSingle(), 'Staff profile');
        if (!active) return;
        if (profileError) throw profileError;
        setProfile(staff);
        if (staff?.is_active) {
          setLoadingStage('Loading shared records…');
          const records = await duringStartup(readData(), 'Shared records');
          if (active) setData(records);
        }
        if (active) setLoading(false);
      } catch (cause) {
        if (active) {
          setStartupError(cause instanceof Error ? cause.message : String(cause));
          setLoading(false);
        }
      }
    })();
    return () => { active = false; };
  }, [client, session, refresh, accessChecked, testingActor]);

  const names = useMemo(() => ({
    product: new Map(data.products.map(item => [item.id, `${item.sku} · ${item.name}`])),
    location: new Map(data.locations.map(item => [item.id, item.name])),
    customer: new Map(data.customers.map(item => [item.id, item.full_name])),
    order: new Map(data.orders.map(item => [item.id, item.order_number])),
  }), [data]);
  const productOptions = data.products.filter(item => item.is_active).map(item => ({ value: item.id, label: `${item.sku} · ${item.name}` }));
  const locationOptions = data.locations.filter(item => item.is_active).map(item => ({ value: item.id, label: item.name }));
  const showroomOptions = data.locations.filter(item => item.is_active && item.type === 'showroom').map(item => ({ value: item.id, label: item.name }));
  const openOrders = data.orders.filter(order => !['cancelled', 'delivered', 'refunded'].includes(order.status));
  const activeReservations = data.reservations.filter(item => item.status === 'active');
  const expiredReservations = activeReservations.filter(item => new Date(item.expires_at).getTime() <= Date.now());
  const dueReservations = activeReservations.filter(item => item.review_at && new Date(item.review_at).getTime() <= Date.now());
  const visibleBalances = data.balances.filter(item => selectedLocationId === 'all' || item.location_id === selectedLocationId);
  const visibleReservations = activeReservations.filter(item => selectedLocationId === 'all' || item.location_id === selectedLocationId);
  const sellableOnHand = visibleBalances.reduce((total, item) => total + item.sellable_on_hand, 0);
  const reservedUnits = visibleBalances.reduce((total, item) => total + item.active_reserved, 0);
  const balanceDue = openOrders.reduce((total, item) => total + (item.balance_due ?? 0), 0);
  const outForDelivery = data.deliveries.filter(item => item.delivery_status === 'out_for_delivery');
  const outOfStock = data.products.filter(product => product.is_active &&
    !data.balances.some(balance => balance.product_id === product.id && balance.sellable_on_hand > balance.active_reserved));
  const stockViewName = selectedLocationId === 'all' ? 'all areas' : names.location.get(selectedLocationId) ?? 'the selected area';
  const tabTitles: Record<LiveTab, string> = {
    overview: 'Ethiopia Operations Overview', products: 'Products & Prices',
    inventory: 'Stock by Area', operations: 'Receipts & Transfers', reports: 'Reports',
    orders: 'Showroom Orders', reservations: 'Reservations (Holds)',
    finance: 'Payments & Balances', deliveries: 'Deliveries & Handover',
  };
  const paymentOrderOptions = openOrders.filter(order => (order.balance_due ?? 0) > 0
    && !['dispatched', 'partially_dispatched'].includes(order.status))
    .map(order => ({ value: order.id, label: `${order.order_number} · ${names.customer.get(order.customer_id) ?? 'Customer'} · ${money(order.balance_due)} due` }));
  const refundOrderOptions = openOrders.filter(order => order.paid_amount > 0
    && !data.refunds.some(refund => refund.order_id === order.id)
    && data.deliveries.filter(delivery => delivery.order_id === order.id)
      .every(delivery => delivery.delivery_status === 'returned_for_review'))
    .map(order => ({ value: order.id, label: `${order.order_number} · ${names.customer.get(order.customer_id) ?? 'Customer'} · ${money(order.paid_amount)} paid` }));
  const lineOptions = data.lines.filter(line => openOrders.some(order => order.id === line.order_id)).map(line => ({ value: line.id, label: `${names.order.get(line.order_id)} · ${names.product.get(line.product_id)} · ${line.quantity} item(s)` }));
  const orderPreview = orderItems.map(item => {
    const product = data.products.find(entry => entry.id === item.product_id);
    const available = data.balances.filter(balance => balance.product_id === item.product_id)
      .reduce((sum, balance) => sum + balance.sellable_on_hand - balance.active_reserved, 0);
    return { ...item, product, available, lineTotal: Number(product?.local_price ?? 0) * item.quantity };
  });
  const previewTotal = orderPreview.reduce((sum, item) => sum + item.lineTotal, 0);
  const needsStockPlan = orderPreview.some(item => item.product && item.quantity > item.available);
  const workflowLines = data.lines.filter(line => line.order_id === workflowOrderId);
  const workflowLineId = workflowLines.length === 1 && lineOptions.some(option => option.value === workflowLines[0].id)
    ? workflowLines[0].id : undefined;
  const managedOrders = new Set(data.workflow.batches.map(b=>b.order_id));
  const preparedDeliveries = new Set(data.workflow.batches.map(b=>b.delivery_id));
  const dispatchableLines = lineOptions.filter(o=>data.lines.some(l=>l.id===o.value && !managedOrders.has(l.order_id) && data.orders.some(ord=>ord.id===l.order_id && ord.balance_due===0)));
  const openDispatches = data.deliveries.filter(item => item.delivery_status === 'out_for_delivery');
  const workflowDispatches = openDispatches.filter(item => item.order_id === workflowOrderId);
  const workflowDispatchId = workflowDispatches.length === 1 ? workflowDispatches[0].id : undefined;
  const selectedOrder = data.orders.find(order => order.id === selectedOrderId) ?? null;
  const selectedLines = data.lines.filter(line => line.order_id === selectedOrderId);
  const selectedPayments = data.payments.filter(payment => payment.order_id === selectedOrderId);
  const selectedHolds = data.reservations.filter(hold => hold.order_id === selectedOrderId);
  const selectedDeliveries = data.deliveries.filter(delivery => delivery.order_id === selectedOrderId);
  const visibleOrders = data.orders.filter(order => {
    const closed = ['cancelled', 'refunded', 'delivered'].includes(order.status);
    if (orderFilter === 'open' && closed || orderFilter === 'closed' && !closed) return false;
    const customer = names.customer.get(order.customer_id) ?? '';
    return `${order.order_number} ${customer} ${order.status}`.toLowerCase().includes(orderSearch.trim().toLowerCase());
  });
  const role = profile?.role;
  const canSales = role === 'admin' || role === 'manager' || role === 'showroom_sales';
  const canStock = role === 'admin' || role === 'manager' || role === 'stock_clerk';
  const canFinance = !!testingActor || role === 'finance';

  async function perform(task: () => PromiseLike<{ error: { message: string } | null }>, success: string, form?: HTMLFormElement): Promise<boolean> {
    if (needsRefresh) { setError('Refresh Data to load the last saved transaction before posting another.'); return false; }
    if (busy || submitting.current) return false;
    submitting.current=true;setFailure(null);
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await task();
      if (result.error) {
        const code='code' in result.error ? String(result.error.code) : '';
        const detail=code==='23505'?'This reference or request has already been recorded. Refresh to review the existing record.'
          : code.startsWith('23')?'Some values are missing or invalid. Check the form and retry.'
          : code==='P0001'?result.error.message
          : code==='42501'?'This action is unavailable for the current workspace.'
          : code.startsWith('PGRST')?'The workflow service could not process this request. Refresh and check the backend connection.'
          : result.error.message;
        if (workflowEnabled && (code==='P0001' || code.startsWith('23'))) setFailure({id:crypto.randomUUID(),area:tabTitles[tab],message:detail});
        throw new Error(detail);
      }
      try {
        await refresh();
        form?.reset();
        setMessage(success);
      } catch {
        form?.reset();
        setNeedsRefresh(true);
        setMessage(`${success} The saved record could not be reloaded. Use Refresh Data before another action.`);
      }
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); return false; }
    finally { submitting.current=false; setBusy(false); }
  }
  function submit(task: (form: HTMLFormElement) => PromiseLike<{ error: { message: string } | null }>, success: string) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      void perform(() => task(form), success, form);
    };
  }
  async function manualRefresh() {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await refresh(); setNeedsRefresh(false); setMessage('Records are up to date.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const form = event.currentTarget;
    setBusy(true); setError('');
    const { error: authError } = await client.auth.signInWithPassword({ email: value(form, 'email'), password: value(form, 'password') });
    if (authError) setError(authError.message);
    else {
      setPasswordSetup(false);
      window.history.replaceState(null, '', window.location.pathname);
    }
    setBusy(false);
  }
  async function requestPasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const email = value(event.currentTarget, 'email');
    const redirectTo = new URL(window.location.pathname, window.location.origin);
    redirectTo.searchParams.set('setup', '1');
    setBusy(true); setError(''); setMessage('');
    const { error: resetError } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirectTo.toString() });
    if (resetError) setError(resetError.message);
    else setMessage('If this is your staff account, a new password setup link is on its way. Open the newest email once.');
    setBusy(false);
  }
  async function finishPasswordSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!client) return;
    const form = event.currentTarget;
    const password = value(form, 'password');
    if (password.length < 12 || password !== value(form, 'confirmation')) {
      setError('Use at least 12 characters and enter the same password twice.');
      return;
    }
    setBusy(true); setError('');
    const { error: updateError } = await client.auth.updateUser({ password });
    if (updateError) setError(updateError.message);
    else {
      const url = new URL(window.location.href);
      url.searchParams.delete('setup');
      window.history.replaceState(null, '', url.pathname + url.search);
      form.reset();
      setPasswordSetup(false);
      setMessage('Password set. Your staff account is ready.');
    }
    setBusy(false);
  }

  if (!client) return <div className="live-center">Live backend configuration is missing.</div>;
  if (loading) return <div className="live-center" role="status">{loadingStage}</div>;
  if (startupError) return <main className="live-center"><h1>Unable to load the ERP</h1><p role="alert">{startupError}</p><button type="button" onClick={() => window.location.reload()}>Try again</button></main>;
  if (!session && !testingActor) return <main className="live-auth"><div className="live-auth-card"><p className="live-eyebrow">Maison Debrah</p><h1>{resetMode ? 'Set or reset your password' : 'ERP staff sign in'}</h1><p>{resetMode ? 'Enter your assigned staff email. We will send a new setup link.' : 'Use your assigned staff account. Operational records are shared across the building.'}</p>{linkExpired && !resetMode && <p className="live-error" role="alert">That email link has expired or was already used. Request a new password setup link below.</p>}{resetMode ? <form onSubmit={requestPasswordReset}><Field label="Staff email" name="email" type="email" /><button className="live-primary" disabled={busy}>Send setup link</button></form> : <form onSubmit={signIn}><Field label="Email" name="email" type="email" /><Field label="Password" name="password" type="password" /><button className="live-primary" disabled={busy}>Sign in</button></form>}<button type="button" className="live-text-button" onClick={() => { setResetMode(!resetMode); setError(''); setMessage(''); }}>{resetMode ? 'Back to sign in' : 'Need to set or reset your password?'}</button>{error && <p className="live-error" role="alert">{error}</p>}{message && <p className="live-success" role="status">{message}</p>}</div></main>;
  if (passwordSetup && !testingActor) return <main className="live-auth"><div className="live-auth-card"><p className="live-eyebrow">Maison Debrah</p><h1>Set your ERP password</h1><p>Finish setting up your invited staff account.</p><form onSubmit={finishPasswordSetup}><Field label="New password" name="password" type="password" /><Field label="Confirm password" name="confirmation" type="password" /><button className="live-primary" disabled={busy}>Save password</button></form>{error && <p className="live-error" role="alert">{error}</p>}</div></main>;
  if (!profile?.is_active) return <main className="live-center"><h1>Staff access pending</h1><p>Your account has no active Maison Debrah staff profile. Ask the administrator to assign your role.</p><button onClick={() => void client.auth.signOut()}>Sign out</button></main>;

  const paymentForm = (choices: { value: string; label: string }[], selected?: string) => (
    <form onSubmit={submit(form => client.rpc('erp_record_payment', {
      p_order_id: value(form, 'order'), p_amount: int(form, 'amount'),
      p_method: value(form, 'method') as Enums<'payment_method'>,
      p_reference: value(form, 'reference'),
    }), 'Payment recorded by Finance.')}>
      <Select label="Order with balance due" name="order" options={choices}
        defaultValue={choices.some(option => option.value === selected) ? selected : undefined} />
      <Field label="Amount in ETB" name="amount" type="number" min="0.01" step="0.01" />
      <Select label="Payment method" name="method" options={(['cash', 'telebirr', 'cbe_birr', 'bank_transfer', 'card'] as const).map(item => ({ value: item, label: item.replaceAll('_', ' ') }))} />
      <Field label="Verified payment reference" name="reference" />
      <button className="live-primary" disabled={busy || !choices.length}>Record payment</button>
    </form>
  );
  const reservationForm = (choices: { value: string; label: string }[], selected?: string) => (
    <form onSubmit={submit(form => client.rpc('erp_create_reservation', { p_line_id: value(form, 'line'), p_location_id: value(form, 'location'), p_quantity: int(form, 'quantity'), p_review_at: dateTime(form, 'review'), p_expires_at: dateTime(form, 'collection') }), 'Deposit reservation created.')}><Select label="Order item" name="line" options={choices} defaultValue={selected} /><Select label="Stock area" name="location" options={locationOptions} /><Field label="Quantity" name="quantity" type="number" min="1" step="1" /><Field label="Review with customer (EAT)" name="review" type="datetime-local" defaultValue={localDateTimeInDays(3)} /><Field label="Agreed decision date (EAT)" name="collection" type="datetime-local" defaultValue={localDateTimeInDays(5)} /><button className="live-primary" disabled={busy || !choices.length}>Reserve stock</button></form>
  );
  const dispatchForm = (choices: { value: string; label: string }[], selected?: string) => (
    <form onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const payload = {
          p_line: value(form,'line'), p_quantity:int(form,'quantity'), p_source:value(form,'location'),
          p_address:value(form,'address'), p_recipient:value(form,'recipient'), p_phone:value(form,'phone'),
          p_carrier:value(form,'carrier'), p_planned_date:value(form,'plannedDate'),
        };
        void perform(async () => {
          const retry=await dispatchRetry(import.meta.env.VITE_SUPABASE_URL+'|'+profile.id,payload,sessionStorage);
          const result=await client.rpc('erp_dispatch_with_transport',{...payload,p_request_key:retry.key});
          if (!result.error) retry.complete();
          return result;
        }, 'Items dispatched. Await signed handover.', form);
      }}>
      <Select label="Order item" name="line" options={choices} defaultValue={selected} />
      <Field label="Quantity" name="quantity" type="number" min="1" step="1" />
      <Select label="Stock area" name="location" options={locationOptions} />
      <Field label="Delivery address" name="address" />
      <Field label="Intended recipient" name="recipient" />
      <Field label="Recipient phone" name="phone" />
      <Field label="Driver or carrier" name="carrier" />
      <Field label="Planned delivery date" name="plannedDate" type="date" />
      <button className="live-primary" disabled={busy || !choices.length}>Dispatch item</button>
    </form>
  );
  const handoverForm = (choices: { value: string; label: string }[], selected?: string) => (
    <form onSubmit={submit(form => client.rpc('erp_confirm_delivery', { p_delivery_id: value(form, 'delivery'), p_signed_by: value(form, 'signedBy'), p_signed_reference: value(form, 'signedReference') }), 'Signed handover recorded.')}><Select label="Open dispatch" name="delivery" defaultValue={selected} options={choices} /><Field label="Person who signed" name="signedBy" /><Field label="Signed document reference" name="signedReference" /><button className="live-primary" disabled={busy || !choices.length}>Confirm handover</button></form>
  );

  const handoverOptions = openDispatches.filter(d=>!preparedDeliveries.has(d.id)).map(item => ({ value: item.id, label: `${names.order.get(item.order_id)} · ${names.product.get(item.product_id ?? '')} · ${item.quantity}` }));

  function openOrder(id:string) {
    setTab('orders');setSelectedOrderId(id);setOrderFilter('all');
    window.setTimeout(()=>document.getElementById('selected-order-title')?.focus(),0);
  }
  if(workflowEnabled) return <SimplifiedApp data={data} client={client} perform={perform} busy={busy}
    profile={profile} actor={testingActor ?? session?.user.id ?? ''} testing={!!testingActor}
    selectedLocation={selectedLocationId} onLocation={setSelectedLocationId} onRefresh={()=>void manualRefresh()}
    onDataChanged={refresh}
    onSignOut={()=>void client.auth.signOut()} onScope={setTab} onRouteChange={clearFeedback} error={error} message={message} failure={failure}
    canSales={canSales} canStock={canStock} canFinance={canFinance} dispatchForm={dispatchForm} handoverForm={handoverForm}/>;
  return <LiveShell currentTab={tab} onNavigate={next => { setTab(next); setError(''); setMessage(''); setReceiptProductId(''); setWorkflowOrderId(''); setFailure(null); }}
    locations={data.locations} selectedLocationId={selectedLocationId} onLocationChange={setSelectedLocationId}
    profile={profile} openOrders={openOrders.length} activeReservations={activeReservations.length}
    onRefresh={() => void manualRefresh()}
    onSignOut={() => void client.auth.signOut()} busy={busy} testing={!!testingActor}>
      {error && <p className="live-error" role="alert">{error}</p>}{message && <p className="live-success" role="status">{message}</p>}
      {failure && <details className="live-card"><summary>Flag this rejected action for review</summary>
        <WorkflowForm perform={perform} success="Rejection added to the review queue." save={f=>client.rpc('erp_flag_issue',{p_id:failure.id,p_area:failure.area,p_reference:val(f,'reference'),p_message:failure.message})}>
          <Field label="Affected order, SKU or document reference" name="reference"/><button disabled={busy}>Record review case</button>
        </WorkflowForm></details>}
      {tab !== 'overview' && <div className="view-header"><div className="view-title-group"><h1>{tabTitles[tab]}</h1><p>Live records for Warehouse and Showrooms 1–3.</p></div></div>}

      {tab === 'overview' && <>
        <div className="view-header"><div className="view-title-group"><h1>Ethiopia Operations Overview</h1>
          <p>Warehouse and Showrooms 1–3 are rooms in one building. Stock totals show {stockViewName}; tasks and orders cover all areas.</p>
        </div><div className="view-actions">
          {canStock && <button className="btn btn-primary" onClick={() => setTab('operations')}><PlusCircle size={15} />Post Stock Movement</button>}
          {canSales && <button className="btn btn-accent" onClick={() => setTab('orders')}><TrendingUp size={15} />New Showroom Order</button>}
        </div></div>
        <section className="card" aria-labelledby="live-attention-title"><div className="card-header"><h2 id="live-attention-title">Needs Attention</h2></div>
          <div className="attention-grid">
            <button onClick={() => setTab('reservations')}><strong>{dueReservations.length}</strong><span>reservations due for review</span><ArrowRight size={16} /></button>
            <button onClick={() => setTab('orders')}><strong>{openOrders.length}</strong><span>orders awaiting handover</span><ArrowRight size={16} /></button>
            <button onClick={() => setTab('inventory')}><strong>{outOfStock.length}</strong><span>products with no available stock</span><ArrowRight size={16} /></button>
            <button onClick={() => setTab('deliveries')}><strong>{outForDelivery.length}</strong><span>items out for delivery</span><ArrowRight size={16} /></button>
          </div></section>
        <WorkflowQueues data={data} location={selectedLocationId} openOrder={openOrder} navigate={(target,id)=>{
          setTab(target);
          window.setTimeout(()=>{
            const el=document.getElementById(id); if(el instanceof HTMLDetailsElement) el.open=true;
            el?.scrollIntoView({block:'center'}); el?.focus();
          },0);
        }}/>
        {data.workflow.issues.length>0 && <section className="live-card"><h3>Transaction reviews</h3>{data.workflow.issues.map(i=><details key={i.id} id={'issue-'+i.id}><summary>{i.reference} · {i.area} · {i.resolved_at?'Resolved':'Awaiting review'}</summary>
          <p>{date(i.created_at)} · {i.message}</p>{i.resolved_at?<p>{date(i.resolved_at)} · {i.resolution}</p>:<WorkflowForm perform={perform} success="Review resolved." save={f=>client.rpc('erp_resolve_issue',{p_id:i.id,p_resolution:val(f,'resolution')})}><Field label="Resolution" name="resolution"/><button disabled={busy}>Resolve case</button></WorkflowForm>}</details>)}</section>}
        <div className="metrics-grid">
          <div className="metric-card"><div className="metric-title"><span>Physical Sellable Stock</span><Boxes size={18} /></div><div className="metric-value">{sellableOnHand}</div><div className="metric-sub">{sellableOnHand - reservedUnits} unreserved & immediately sellable</div></div>
          <div className="metric-card"><div className="metric-title"><span>Active Reservations</span><BookmarkCheck size={18} /></div><div className="metric-value">{reservedUnits}</div><div className="metric-sub">{visibleReservations.length} active customer holds in this stock view</div></div>
          <div className="metric-card"><div className="metric-title"><span>Outstanding Balances Due</span><CreditCard size={18} /></div><div className="metric-value live-money-metric">ETB {balanceDue.toLocaleString('en-US')}</div><div className="metric-sub">{openOrders.length} open orders in registry</div></div>
          <div className="metric-card"><div className="metric-title"><span>Out for Delivery</span><Truck size={18} /></div><div className="metric-value">{outForDelivery.length}</div><div className="metric-sub">Awaiting signed handover</div></div>
        </div>
        <section className="card"><div className="card-header"><h2>Stock by Area</h2><button className="btn btn-secondary btn-sm" onClick={() => setTab('inventory')}>Full Inventory Matrix <ArrowRight size={13} /></button></div>
          <div className="table-responsive"><table className="data-table"><thead><tr><th>Area Code</th><th>Area Name</th><th>Type</th><th>Total Units On-Hand</th><th>Reserved Holds</th><th>Net Sellable Available</th></tr></thead>
            <tbody>{data.locations.map(location => { const rows = data.balances.filter(balance => balance.location_id === location.id);
              const onHand = rows.reduce((total, balance) => total + balance.sellable_on_hand, 0);
              const reserved = rows.reduce((total, balance) => total + balance.active_reserved, 0);
              return <tr key={location.id}><td><strong>{location.code}</strong></td><td>{location.name}</td><td>{location.type}</td><td>{onHand}</td><td>{reserved}</td><td>{onHand - reserved}</td></tr>;
            })}</tbody></table></div>
        </section>
        <div className="dashboard-lower-grid">
          <section className="card"><div className="card-header"><h2>Recent Stock Ledger Entries</h2></div>
            {data.movements.length === 0 ? <p className="live-empty">No stock movements recorded yet.</p> : <div className="table-responsive"><table className="data-table"><thead><tr><th>Time</th><th>Action</th><th>Product</th><th>Qty</th><th>Reference</th></tr></thead><tbody>{data.movements.map(movement => <tr key={movement.id}><td>{date(movement.created_at)}</td><td>{movement.movement_type.replaceAll('_', ' ')}</td><td>{names.product.get(movement.product_id)}</td><td>{movement.quantity}</td><td>{movement.reference_no}</td></tr>)}</tbody></table></div>}
          </section>
          <section className="card"><div className="card-header"><h2>Active Customer Holds</h2><button className="btn btn-secondary btn-sm" onClick={() => setTab('reservations')}>Manage <ArrowRight size={13} /></button></div>
            {activeReservations.length === 0 ? <p className="live-empty">No active holds currently.</p> : <div className="live-hold-list">{activeReservations.slice(0, 5).map(hold => <div key={hold.id}><strong>{names.order.get(hold.order_id)}</strong><span>{hold.quantity} unit hold</span><p>{names.product.get(hold.product_id)} · {names.location.get(hold.location_id)}</p></div>)}</div>}
          </section>
        </div>
        {productOptions.length === 0 && <p className="live-note">No products are approved for sale yet. Draft products still need approved prices; no customer order should be entered.</p>}
        {productOptions.length > 0 && data.balances.length === 0 && <p className="live-note">Opening stock has not been posted. Check physical counts before promising an item to a customer.</p>}
      </>}

      {tab === 'products' && <ProductWorkspace products={data.products} balances={data.balances}
        locations={data.locations} canManage={role === 'admin' || role === 'manager'}
        busy={busy} error={error} message={message} client={client} perform={perform}
        onReceiveProduct={id => { setReceiptProductId(id); setTab('operations'); }} />}

      {tab === 'inventory' && <>
        <section className="live-card"><h3>Stock by area</h3>{visibleBalances.length === 0 ? <p className="live-empty">No opening stock has been posted in {stockViewName}.</p> : <div className="live-table-wrap"><table><thead><tr><th>Product</th><th>Area</th><th>On hand</th><th>Reserved</th><th>Available</th><th>Damaged</th><th>Quarantine</th></tr></thead><tbody>{visibleBalances.map(item => <tr id={'balance-'+item.product_id+'-'+item.location_id} tabIndex={-1} key={`${item.product_id}-${item.location_id}`}><td>{names.product.get(item.product_id)}</td><td>{names.location.get(item.location_id)}</td><td>{item.sellable_on_hand}</td><td>{item.active_reserved}</td><td>{item.sellable_on_hand - item.active_reserved}</td><td>{item.damaged_count}</td><td>{item.quarantine_count}</td></tr>)}</tbody></table></div>}</section>
      </>}

      {tab === 'operations' && <>
        {isolatedReview && <TransferRequests requests={data.workflow.requests} transfers={data.transfers} areas={locationOptions}
          products={data.products.map(p=>({value:p.id,label:p.sku+' · '+p.name}))} client={client} perform={perform} busy={busy}/>}
        <StockOperations products={data.products} locations={data.locations} balances={data.balances}
          transfers={data.transfers} receipts={data.receipts} initialProduct={receiptProductId}
          canStock={canStock} busy={busy} client={client} actor={testingActor ?? session?.user.id ?? ''} perform={perform} />
        <OpeningStockWorkspace products={data.products} locations={data.locations} balances={data.balances}
          canManage={role === 'admin' || role === 'manager'} busy={busy} client={client} perform={perform} />
      </>}

      {tab === 'orders' && <>
        {canSales && <section className="live-card"><h3>{quotationMode?'Create quotation':'Create customer order'}</h3>
          {isolatedReview && <div className="live-actions"><button type="button" aria-pressed={!quotationMode} onClick={()=>setQuotationMode(false)}>Direct order</button><button type="button" aria-pressed={quotationMode} onClick={()=>setQuotationMode(true)}>Create quotation</button></div>}
          <p className="live-hint">Check the agreed price, exact item, and physical availability before confirming the order.</p>
          <form onSubmit={event => {
            event.preventDefault();
            const form = event.currentTarget;
            const items = orderItems.filter(item => item.product_id && item.quantity > 0);
            if (!items.length || new Set(items.map(item => item.product_id)).size !== items.length) {
              setError('Choose at least one product, with each SKU only once.'); return;
            }
            if(quotationMode && isolatedReview) {
              void perform(()=>client.rpc('erp_quote_create',{p_id:quoteAttempt.current,p_customer:value(form,'customer'),p_phone:value(form,'phone'),p_showroom:value(form,'showroom'),p_items:items,p_valid_until:value(form,'validUntil'),p_notes:value(form,'notes'),p_arrangements:value(form,'arrangements')}),'Draft quotation saved.',form)
                .then(ok=>{if(ok){quoteAttempt.current=crypto.randomUUID();setOrderItems([{product_id:'',quantity:1}]);}});
              return;
            }
            if (needsStockPlan && (!stockPlanConfirmed || !value(form, 'notes'))) {
              setError('Record the agreed stock or arrival plan in Notes and confirm it with the customer.'); return;
            }
            let createdId: string | null = null;
            void perform(async () => {
              const result = await client.rpc('erp_create_order', {
                p_customer_name: value(form, 'customer'), p_customer_phone: value(form, 'phone'),
                p_showroom_id: value(form, 'showroom'), p_items: items,
                p_notes: value(form, 'notes') || undefined,
              });
              createdId = result.data;
              return result;
            }, 'Order created.', form).then(succeeded => {
              if (succeeded) {
                setOrderItems([{ product_id: '', quantity: 1 }]);
                setStockPlanConfirmed(false);
                setSelectedOrderId(createdId);
              }
            });
          }}>
            <div className="live-grid"><Field label="Customer name" name="customer" /><Field label="Customer phone" name="phone" /><Select label="Showroom" name="showroom" options={showroomOptions} /><Field label="Fulfilment notes" name="notes" required={false} /></div>
            {quotationMode && <div className="live-grid"><Field label="Valid through (Ethiopia date)" name="validUntil" type="date" min={etDay()}/><Field label="Delivery or collection arrangements" name="arrangements" required={false}/></div>}
            <div className="live-items"><strong>Items</strong>{orderItems.map((item, index) => <div className="live-item-row" key={index}><label className="live-field"><span>Product</span><select required value={item.product_id} onChange={event => { setStockPlanConfirmed(false); setOrderItems(current => current.map((entry, position) => position === index ? { ...entry, product_id: event.target.value } : entry)); }}><option value="">Choose…</option>{productOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label className="live-field"><span>Quantity</span><input type="number" min="1" step="1" required value={item.quantity} onChange={event => { setStockPlanConfirmed(false); setOrderItems(current => current.map((entry, position) => position === index ? { ...entry, quantity: Number(event.target.value) } : entry)); }} /></label><button type="button" onClick={() => setOrderItems(current => current.filter((_, position) => position !== index))} disabled={orderItems.length === 1}>Remove</button></div>)}</div>
            <div className="live-order-preview"><strong>Review before creating</strong>
              {orderPreview.filter(item => item.product).map(item => <div className="live-order-preview-item" key={item.product_id}>
                {item.product?.image_url ? <img src={item.product.image_url} alt={item.product.name} loading="lazy" /> : <span className="live-image-pending" aria-label="No product image">No image</span>}
                <div><strong>{item.product?.name}</strong><span>{item.product?.sku} · {item.quantity} × {money(item.product?.local_price)} = {money(item.lineTotal)}</span><span>{item.available} unreserved unit(s) currently available in the building</span></div>
              </div>)}
              <strong>Order total: {money(previewTotal)}</strong>
              {!quotationMode && needsStockPlan && <label className="live-stock-plan"><input type="checkbox" checked={stockPlanConfirmed} onChange={event => setStockPlanConfirmed(event.target.checked)} /> I discussed the unavailable quantity and recorded the agreed plan in Notes.</label>}
            </div>
            <div className="live-actions"><button type="button" onClick={() => setOrderItems(current => [...current, { product_id: '', quantity: 1 }])}>Add item</button><button className="live-primary" disabled={busy || !productOptions.length || (!quotationMode && needsStockPlan && !stockPlanConfirmed)}>{quotationMode?"Save draft quotation":"Confirm order"}</button></div>
          </form>
        </section>}
        {isolatedReview && <QuotationRegister data={data.workflow} products={data.products} balances={data.balances} locations={data.locations} client={client} perform={perform} busy={busy} openOrder={openOrder}/>}
        <section className="live-card"><h3>Orders</h3>
          <div className="live-order-filters"><label className="live-field"><span>Find order</span><input type="search" value={orderSearch} onChange={event => setOrderSearch(event.target.value)} placeholder="Order number, customer, or status" /></label><label className="live-field"><span>Show</span><select value={orderFilter} onChange={event => setOrderFilter(event.target.value as typeof orderFilter)}><option value="open">Open orders</option><option value="closed">Closed orders</option><option value="all">All orders</option></select></label></div>
          {data.orders.length === 0 ? <p className="live-empty">No real orders yet.</p> : visibleOrders.length === 0 ? <p className="live-empty">No orders match these filters.</p> : <div className="live-table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th>Total</th><th>Paid</th><th>Balance</th><th>Created</th><th></th></tr></thead><tbody>{visibleOrders.map(item => { const closed = item.status === 'cancelled' || item.status === 'refunded'; return <tr key={item.id}><td>{item.order_number}</td><td>{names.customer.get(item.customer_id)}</td><td>{item.status.replaceAll('_', ' ')}</td><td>{money(item.total_amount)}</td><td>{money(item.paid_amount)}</td><td>{closed ? <span className="live-closed-balance">Closed <small>{money(item.balance_due)} historical</small></span> : money(item.balance_due)}</td><td>{date(item.created_at)}</td><td><button type="button" onClick={() => { setSelectedOrderId(item.id); window.setTimeout(() => document.getElementById('selected-order-title')?.focus(), 0); }} aria-label={`View order ${item.order_number}`}>View</button></td></tr>; })}</tbody></table></div>}
          <p className="live-list-count">Showing {visibleOrders.length} of {data.orders.length} orders</p>
        </section>
        {selectedOrder && <><OrderDetail workflow={data.workflow} holds={data.holds} testingActor={testingActor} order={selectedOrder} lines={selectedLines} products={data.products}
          balances={data.balances} locations={data.locations}
          customer={data.customers.find(item => item.id === selectedOrder.customer_id)}
          payments={selectedPayments} reservations={selectedHolds} deliveries={selectedDeliveries}
          evidence={data.evidence} refunds={data.refunds.filter(item => item.order_id === selectedOrder.id)}
          canViewPaymentEvidence={['finance', 'admin', 'manager'].includes(role ?? '')}
          onNavigate={target => { setWorkflowOrderId(selectedOrder.id); setTab(target); }} />
          {openOrders.some(order => order.id === selectedOrder.id) && <section className="live-card">
            <h3>Work on this order</h3>
            <div className="live-grid">
              {canFinance && paymentOrderOptions.some(option => option.value === selectedOrder.id) &&
                <details><summary>Record payment</summary>
                  {paymentForm(paymentOrderOptions.filter(option => option.value === selectedOrder.id), selectedOrder.id)}
                </details>}
              {canSales && Number(selectedOrder.paid_amount) > 0 && selectedLines.length > 0 &&
                <details><summary>Reserve stock</summary>
                  {reservationForm(lineOptions.filter(option => selectedLines.some(line => line.id === option.value)),
                    selectedLines.length === 1 ? selectedLines[0].id : undefined)}
                </details>}
              {canStock && !managedOrders.has(selectedOrder.id) && Number(selectedOrder.balance_due) === 0 && selectedLines.length > 0 &&
                <details><summary>Dispatch with transport</summary>
                  {dispatchForm(dispatchableLines.filter(option => selectedLines.some(line => line.id === option.value)),
                    selectedLines.length === 1 ? selectedLines[0].id : undefined)}
                </details>}
              {canStock && openDispatches.some(item => item.order_id === selectedOrder.id) &&
                <details><summary>Confirm signed handover</summary>
                  {handoverForm(handoverOptions.filter(option => selectedDeliveries.some(item => item.id === option.value)),
                    selectedDeliveries.filter(item => item.delivery_status === 'out_for_delivery').length === 1
                      ? selectedDeliveries.find(item => item.delivery_status === 'out_for_delivery')?.id : undefined)}
                </details>}
            </div>
          </section>}
          {selectedPayments.length > 0 && ['finance', 'admin', 'manager'].includes(role ?? '') &&
            <EvidenceAttachment key={selectedOrder.id + '-payment'} kind="payment"
              choices={selectedPayments.map(item => ({ id: item.id, label: item.reference_no }))}
              evidence={data.evidence.filter(file => selectedPayments.some(item => item.id === file.payment_id))}
              canUpload={canFinance} busy={busy} client={client} userId={testingActor ?? session?.user.id ?? ''} perform={perform} />}
          {selectedDeliveries.some(item => item.delivery_status === 'delivered') &&
            <EvidenceAttachment key={selectedOrder.id + '-handover'} kind="handover"
              choices={selectedDeliveries.filter(item => item.delivery_status === 'delivered').map(item => ({ id: item.id, label: item.signed_reference ?? item.recipient_name }))}
              evidence={data.evidence.filter(file => selectedDeliveries.some(item => item.id === file.delivery_id))}
              canUpload={canStock} busy={busy} client={client} userId={testingActor ?? session?.user.id ?? ''} perform={perform} />}
        </>}
      </>}

      {tab === 'reservations' && <>
        {canSales && <div className="live-grid"><section className="live-card"><h3>Reserve after Finance records a deposit</h3><p className="live-hint">The agreed starting point is a review around day 3 and a decision by day 5. Confirm the dates with the customer.</p>{reservationForm(lineOptions, workflowLineId)}</section><section className="live-card"><h3>Extend by agreement</h3><form onSubmit={submit(form => client.rpc('erp_extend_reservation', { p_reservation_id: value(form, 'reservation'), p_review_at: dateTime(form, 'review'), p_expires_at: dateTime(form, 'collection'), p_reason: value(form, 'reason') }), 'Reservation extension recorded.')}><Select label="Active reservation" name="reservation" options={activeReservations.map(item => ({ value: item.id, label: `${names.order.get(item.order_id)} · ${names.product.get(item.product_id)}` }))} /><Field label="New review date (EAT)" name="review" type="datetime-local" /><Field label="New agreed date (EAT)" name="collection" type="datetime-local" /><Field label="Reason agreed with customer" name="reason" /><button className="live-primary" disabled={busy || !activeReservations.length}>Extend reservation</button></form></section></div>}
        {canSales && <section className="live-card"><h3>Expired holds awaiting a decision</h3><p className="live-hint">Discuss an extension with the customer first. Releasing an expired hold frees stock; Finance records any refund separately.</p>{expiredReservations.length === 0 ? <p className="live-empty">No expired active holds.</p> : <form onSubmit={submit(form => client.rpc('erp_release_expired_reservation', { p_reservation_id: value(form, 'reservation'), p_reason: value(form, 'reason') }), 'Expired hold released. Finance still needs to resolve any customer deposit.')}><Select label="Expired reservation" name="reservation" options={expiredReservations.map(item => ({ value: item.id, label: `${names.order.get(item.order_id)} · ${names.product.get(item.product_id)} · ${date(item.expires_at)}` }))} /><Field label="Customer discussion / release reason" name="reason" /><button disabled={busy}>Release expired hold</button></form>}</section>}
        <section className="live-card"><h3>Reservation register</h3>{data.reservations.length === 0 ? <p className="live-empty">No reservations yet.</p> : <div className="live-table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Product</th><th>Area</th><th>Original</th><th>Still held</th><th>Payment</th><th>Status</th><th>Review</th><th>Agreed date</th></tr></thead><tbody>{data.reservations.map(item => <tr tabIndex={-1} id={"hold-"+item.id} key={item.id}><td><button onClick={()=>openOrder(item.order_id)}>{names.order.get(item.order_id)}</button></td><td>{names.customer.get(data.orders.find(o=>o.id===item.order_id)?.customer_id ?? '')}</td><td>{names.product.get(item.product_id)}</td><td>{names.location.get(item.location_id)}</td><td>{originalHold(item,names.order.get(item.order_id) ?? '',data.workflow.audit,data.holds) ?? 'Unrecorded'}</td><td>{item.status==='active'?item.quantity:0}</td><td>{data.refunds.some(r=>r.order_id===item.order_id)?'Refund recorded':data.payments.some(p=>p.order_id===item.order_id)?'Payment recorded':'No posted payment'}</td><td>{reservationLabel(item)}</td><td>{date(item.review_at)}</td><td>{date(item.expires_at)}</td></tr>)}</tbody></table></div>}</section>
      </>}

      {tab === 'deliveries' && <>
        {isolatedReview && <PreparationWorkspace orders={data.orders} lines={data.lines} products={data.products} areas={locationOptions}
          balances={data.balances} deliveries={data.deliveries} batches={data.workflow.batches} client={client} perform={perform} busy={busy} actor={testingActor ?? session?.user.id ?? ''} orderId={workflowOrderId}/>}
        {canStock && <div className="live-grid">
          <section className="live-card"><h3>Dispatch fully paid items</h3>
            <p className="live-hint">The database checks full payment and unreserved stock before deducting any item.</p>
            {dispatchForm(dispatchableLines, workflowLineId)}
          </section>
          <section className="live-card"><h3>Confirm signed handover</h3>
            {handoverForm(handoverOptions, workflowDispatchId)}
            <h4>Delivery exception</h4>
            <form onSubmit={submit(form => client.rpc('erp_fail_delivery', { p_delivery_id: value(form, 'delivery'), p_reason: value(form, 'reason') }), 'Delivery marked failed. Stock remains outside sellable stock until returned.')}><Select label="Open dispatch" name="delivery" defaultValue={workflowDispatchId} options={openDispatches.map(item => ({ value: item.id, label: `${names.order.get(item.order_id)} · ${item.recipient_name}` }))} /><Field label="Failure reason" name="reason" /><button disabled={busy}>Record failed delivery</button></form>
          </section>
          {openDispatches.length > 0 && <section className="live-card"><h3>Update transport assignment</h3>
            <form onSubmit={submit(form => client.rpc('erp_assign_delivery_transport', {
              p_delivery: value(form, 'delivery'), p_carrier: value(form, 'carrier'), p_planned_date: value(form, 'plannedDate'),
            }), 'Transport assignment saved.')}>
              <Select label="Open dispatch" name="delivery" defaultValue={workflowDispatchId}
                options={openDispatches.map(item => ({ value: item.id, label: `${names.order.get(item.order_id)} · ${names.product.get(item.product_id ?? '')} · ${item.recipient_name}` }))} />
              <Field label="Driver or carrier" name="carrier" />
              <Field label="Planned delivery date" name="plannedDate" type="date" />
              <button className="live-primary" disabled={busy}>Save transport assignment</button>
            </form>
          </section>}
        </div>}
        <section className="live-card"><h3>Delivery register</h3>{data.deliveries.length === 0 ? <p className="live-empty">No dispatches yet.</p> : <div className="live-table-wrap"><table><thead><tr><th>Order</th><th>Product</th><th>Quantity</th><th>Recipient</th><th>Driver or carrier</th><th>Planned date</th><th>Status</th><th>Dispatched</th><th>Signature reference</th><th>Action</th></tr></thead><tbody>{data.deliveries.map(item => { const product = data.products.find(entry => entry.id === item.product_id); return <tr tabIndex={-1} id={"delivery-"+item.id} key={item.id}><td>{names.order.get(item.order_id)}</td><td><div className="live-product-cell">{product?.image_url ? <img src={product.image_url} alt="" loading="lazy" /> : <span className="live-image-pending" aria-label="No product image">No image</span>}<span>{product ? `${product.sku} · ${product.name}` : 'Product unavailable'}</span></div></td><td>{item.quantity}</td><td>{item.recipient_name}</td><td>{item.carrier_name ?? '—'}</td><td>{item.planned_delivery_date ?? '—'}</td><td>{item.delivery_status.replaceAll('_', ' ')}</td><td>{date(item.dispatch_date)}</td><td>{item.signed_reference ?? '—'}</td><td>{canStock && item.delivery_status === 'failed' && <button disabled={busy} onClick={() => void perform(() => client.rpc('erp_receive_failed_delivery', { p_delivery_id: item.id }), 'Returned item moved into quarantine.')}>Receive to quarantine</button>}</td></tr>; })}</tbody></table></div>}</section>
        <EvidenceAttachment kind="handover" choices={data.deliveries.filter(item => item.delivery_status === 'delivered').map(item => ({ id: item.id, label: `${names.order.get(item.order_id)} · ${item.signed_reference ?? item.recipient_name}` }))}
          evidence={data.evidence} canUpload={canStock} busy={busy} client={client} userId={testingActor ?? session?.user.id ?? ''} perform={perform} />
      </>}

      {tab === 'finance' && <>
        {canFinance && <div className="live-grid">
          <section className="live-card"><h3>Record Finance-confirmed payment</h3>
            <p className="live-hint">Verify the money received before recording this transaction. Attach the payment proof below when available.</p>
            {paymentForm(paymentOrderOptions, selectedOrderId ?? undefined)}
          </section>
          <section className="live-card"><h3>Full refund and cancellation</h3>
            <p className="live-hint">Finance records this after confirming the refund was sent. If goods left the building, every item must first return to quarantine without a signed handover.</p>
            <form onSubmit={submit(form => client.rpc('erp_refund_cancel_order', {
              p_order_id: value(form, 'order'), p_reason: value(form, 'reason'),
              p_reference: value(form, 'reference'),
            }), 'Refund and cancellation recorded.')}>
              <Select label="Eligible order" name="order" options={refundOrderOptions}
                defaultValue={refundOrderOptions.some(option => option.value === selectedOrderId) ? selectedOrderId ?? '' : ''} />
              <Field label="Reason agreed with customer" name="reason" />
              <Field label="Refund transaction reference" name="reference" />
              <button disabled={busy || !refundOrderOptions.length}>Record full refund and cancel</button>
            </form>
          </section>
        </div>}
        <section className="live-card"><h3>Payment ledger</h3>{data.payments.length === 0 ? <p className="live-empty">No payments recorded.</p> : <div className="live-table-wrap"><table><thead><tr><th>Order</th><th>Amount</th><th>Method</th><th>Reference</th><th>Recorded</th></tr></thead><tbody>{data.payments.map(item => <tr key={item.id}><td>{names.order.get(item.order_id)}</td><td>{money(item.amount)}</td><td>{item.payment_method.replaceAll('_', ' ')}</td><td>{item.reference_no}</td><td>{date(item.created_at)}</td></tr>)}</tbody></table></div>}</section>
        {['finance', 'admin', 'manager'].includes(role ?? '') && <EvidenceAttachment kind="payment" choices={data.payments.map(item => ({ id: item.id, label: `${names.order.get(item.order_id)} · ${item.reference_no} · ${money(item.amount)}` }))}
          evidence={data.evidence} canUpload={canFinance} busy={busy} client={client} userId={testingActor ?? session?.user.id ?? ''} perform={perform} />}
        <section className="live-card"><h3>Refund ledger</h3>{data.refunds.length === 0 ? <p className="live-empty">No refunds recorded.</p> : <div className="live-table-wrap"><table><thead><tr><th>Order</th><th>Amount</th><th>Reference</th><th>Reason</th><th>Recorded</th></tr></thead><tbody>{data.refunds.map(item => <tr key={item.id}><td>{names.order.get(item.order_id)}</td><td>{money(item.amount)}</td><td>{item.reference_no ?? '—'}</td><td>{item.reason}</td><td>{date(item.created_at)}</td></tr>)}</tbody></table></div>}</section>
      </>}
  </LiveShell>;
}
