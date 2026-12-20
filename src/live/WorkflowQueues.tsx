import { useState } from 'react';
import type { Data } from './LiveApp';
import type { LiveTab } from './LiveShell';
import { etDay, etTime, quoteStatus, financeSummary } from './workflowPresentation';

type Entry = { key: string; label: string; locations: string[]; date: string; open: () => void };
export function WorkflowQueues({
  data: d,
  location,
  openOrder,
  navigate,
}: {
  data: Data;
  location: string;
  openOrder: (id: string) => void;
  navigate: (tab: LiveTab, id: string) => void;
}) {
  const [group, setGroup] = useState('All');
  const [status, setStatus] = useState('All');
  const [period, setPeriod] = useState<'all' | 'today' | 'week'>('all');
  const today = etDay();
  const weekStart = etDay(new Date(Date.now() - 6 * 86400000));
  const queues = new Map<string, Entry[]>();
  function add(title: string, e: Entry) {
    const entries = queues.get(title) ?? [];
    queues.set(title, entries);
    const day = etDay(new Date(e.date));
    if (
      (location === 'all' || e.locations.includes(location)) &&
      (period === 'all' || (period === 'today' ? day === today : day >= weekStart && day <= today)) &&
      !entries.some((r) => r.key === e.key)
    )
      entries.push(e);
  }
  const orderRef = (id: string) => d.orders.find((o) => o.id === id)?.order_number ?? id;
  for (const q of d.workflow.quotes) {
    const state = quoteStatus(q);
    if (state === 'draft' || state === 'sent')
      add(state === 'draft' ? 'Sales · Draft quotations' : 'Sales · Awaiting customer decision', {
        key: q.id,
        label: q.reference + ' · ' + q.customer_name,
        locations: [q.showroom_id],
        date: q.created_at,
        open: () => navigate('orders', 'quote-' + q.id),
      });
  }
  for (const o of d.orders.filter((o) => !['cancelled', 'refunded', 'delivered'].includes(o.status))) {
    const entry = {
      key: o.id,
      label: o.order_number,
      locations: [o.location_id],
      date: o.created_at,
      open: () => openOrder(o.id),
    };
    add('Sales · Open orders', entry);
    const pay = financeSummary(
      o,
      d.payments.filter((p) => p.order_id === o.id),
      d.refunds.filter((r) => r.order_id === o.id),
    );
    if (pay.clearance !== 'Fully paid') {
      add('Finance · ' + pay.clearance, entry);
      continue;
    }
    const unshipped = d.lines
      .filter((l) => l.order_id === o.id)
      .map((l) => ({
        line: l,
        remaining:
          l.quantity -
          d.deliveries
            .filter((v) => v.line_id === l.id && v.delivery_status !== 'returned_for_review')
            .reduce((s, v) => s + (v.quantity ?? 0), 0),
      }))
      .filter((v) => v.remaining > 0);
    if (unshipped.length) add('Finance · Cleared awaiting fulfillment', entry);
    if (
      unshipped.some(
        (v) =>
          v.remaining >
          d.workflow.batches
            .filter((b) => b.line_id === v.line.id && !['dispatched', 'void'].includes(b.stage))
            .reduce((s, b) => s + b.quantity, 0),
      )
    )
      add('Warehouse · Awaiting picking', entry);
    if (
      unshipped.some(({ line, remaining }) => {
        const available = d.balances
          .filter((b) => b.product_id === line.product_id)
          .reduce((s, b) => s + b.sellable_on_hand - b.active_reserved, 0);
        const own = d.reservations
          .filter((r) => r.order_id === o.id && r.product_id === line.product_id && r.status === 'active')
          .reduce((s, r) => s + r.quantity, 0);
        return remaining > available + own;
      })
    )
      add('Exceptions · Insufficient stock for remaining order', entry);
  }
  for (const r of d.reservations.filter((r) => r.status === 'active')) {
    const e = {
      key: r.id,
      label: orderRef(r.order_id) + ' · ' + r.quantity + ' held',
      locations: [r.location_id],
      date: r.created_at,
      open: () => navigate('reservations', 'hold-' + r.id),
    };
    add('Reservations · Active holds', e);
    if (r.review_at && Date.parse(r.review_at) <= Date.now()) add('Reservations · Review due', e);
    if (Date.parse(r.expires_at) <= Date.now() + 86400000)
      add('Reservations · Expired or due within 24 hours', e);
  }
  for (const r of d.workflow.requests.filter((r) => r.decision === 'pending'))
    add('Warehouse · Requests awaiting approval', {
      key: r.id,
      label: r.reference,
      locations: [r.source_id, r.destination_id],
      date: r.created_at,
      open: () => navigate('operations', 'request-' + r.id),
    });
  for (const t of d.transfers) {
    const e = {
      key: t.id,
      label: t.reference,
      locations: [t.source_id, t.destination_id],
      date: t.received_at ?? t.dispatched_at,
      open: () => navigate('operations', 'transfer-' + t.id),
    };
    if (!t.received_at) add('Warehouse · Transfers awaiting receipt', e);
    else if (t.discrepancy) add('Exceptions · Transfer discrepancies', e);
  }
  for (const b of d.workflow.batches) {
    const stage: Record<string, string> = {
      inspection_failed: 'Exceptions · Failed inspections',
      picked_up: 'Warehouse · Orders ready for dispatch',
      assigned: 'Delivery · Driver awaiting pickup',
      ready: 'Delivery · Awaiting driver assignment',
    };
    if (b.stage === 'assigned')
      add('Warehouse · Orders ready for dispatch', {
        key: b.order_id,
        label: orderRef(b.order_id),
        locations: [b.source_id],
        date: b.created_at,
        open: () => navigate('deliveries', 'batch-' + b.id),
      });
    if (stage[b.stage])
      add(stage[b.stage], {
        key: b.stage === 'picked_up' ? b.order_id : b.id,
        label: orderRef(b.order_id) + ' · ' + b.quantity + ' units',
        locations: [b.source_id],
        date: b.created_at,
        open: () => navigate('deliveries', 'batch-' + b.id),
      });
  }
  for (const dly of d.deliveries) {
    const status: Record<string, string> = {
      out_for_delivery: 'Delivery · Awaiting signature',
      failed: 'Delivery · Failed, awaiting return',
    };
    if (status[dly.delivery_status])
      add(status[dly.delivery_status], {
        key: dly.id,
        label: orderRef(dly.order_id) + ' · ' + dly.recipient_name,
        locations: [dly.source_location_id ?? ''],
        date: dly.dispatch_date ?? dly.created_at,
        open: () => navigate('deliveries', 'delivery-' + dly.id),
      });
  }
  for (const b of d.balances) {
    const key = b.product_id + '-' + b.location_id;
    const e = {
      key,
      label:
        (d.products.find((p) => p.id === b.product_id)?.sku ?? b.product_id) +
        ' · ' +
        d.locations.find((l) => l.id === b.location_id)?.name,
      locations: [b.location_id],
      date: b.updated_at,
      open: () => navigate('inventory', 'balance-' + key),
    };
    if (b.quarantine_count) add('Delivery · Stock awaiting quarantine review', e);
    if (b.damaged_count) add('Exceptions · Damaged stock', e);
  }
  for (const i of d.workflow.issues.filter((i) => !i.resolved_at))
    add('Exceptions · Rejected transactions for review', {
      key: i.id,
      label: i.reference + ' · ' + i.area,
      locations: [],
      date: i.created_at,
      open: () => navigate('overview', 'issue-' + i.id),
    });
  const available = [...queues].filter(
    ([title, rows]) => rows.length && (group === 'All' || title.startsWith(group + ' ·')),
  );
  const visible = available.filter(([title]) => status === 'All' || title === status);
  const entries = visible.flatMap(([title, rows]) => rows.map((entry) => ({ title, entry })))
    .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || a.title.localeCompare(b.title));
  const teams = ['All', 'Sales', 'Finance', 'Reservations', 'Warehouse', 'Delivery', 'Exceptions'];
  const teamCount = (team: string) => [...queues].filter(([title]) => team === 'All' || title.startsWith(team + ' ·'))
    .reduce((total, [, rows]) => total + rows.length, 0);
  return (
    <section className="live-card workflow-queue">
      <h2>Items needing action</h2>
      <div className="queue-filters" aria-label="Queue filters">
        <div><strong>Team</strong><div className="queue-filter-buttons">
          {teams.map((team) => <button type="button" key={team} className={group === team ? 'selected' : ''}
            aria-current={group === team ? 'true' : undefined}
            onClick={() => { setGroup(team); setStatus('All'); }}>
            {team} <span>{teamCount(team)}</span>
          </button>)}
        </div></div>
        <div><strong>Date</strong><div className="queue-filter-buttons">
          {([['all', 'All dates'], ['today', 'Today'], ['week', 'Last 7 days']] as const).map(([value, label]) =>
            <button type="button" key={value} className={period === value ? 'selected' : ''}
              aria-current={period === value ? 'true' : undefined}
              onClick={() => { setPeriod(value); setStatus('All'); }}>{label}</button>)}
        </div></div>
        {group !== 'All' && (available.length > 1 || status !== 'All') && <div><strong>Task</strong><div className="queue-filter-buttons">
          <button type="button" className={status === 'All' ? 'selected' : ''}
            aria-current={status === 'All' ? 'true' : undefined} onClick={() => setStatus('All')}>All tasks</button>
          {available.map(([title]) => <button type="button" key={title} className={status === title ? 'selected' : ''}
            aria-current={status === title ? 'true' : undefined}
            onClick={() => setStatus(title)}>{title.split(' · ').slice(1).join(' · ')}</button>)}
        </div></div>}
      </div>
      <p className="queue-count">{entries.length} item{entries.length === 1 ? '' : 's'} needing action</p>
      {entries.length ? <div className="live-table-wrap"><table className="workspace-records-table queue-table">
        <thead><tr><th scope="col">Team</th><th scope="col">Task</th><th scope="col">Record</th>
          <th scope="col">Recorded</th><th scope="col">Action</th></tr></thead>
        <tbody>{entries.map(({ title, entry }) => {
          const [team, ...task] = title.split(' · ');
          return <tr key={title + ':' + entry.key}>
            <td data-label="Team">{team}</td>
            <td data-label="Task">{task.join(' · ')}</td>
            <td data-label="Record"><strong>{entry.label}</strong></td>
            <td data-label="Recorded">{etTime(entry.date)}</td>
            <td data-label="Action"><button type="button" onClick={entry.open}
              aria-label={`Open ${entry.label} for ${title}`}>Open</button></td>
          </tr>;
        })}</tbody>
      </table></div> : <p className="live-empty">No pending work matches these filters.</p>}
    </section>
  );
}
