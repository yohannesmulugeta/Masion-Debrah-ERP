import { useMemo, useState } from 'react';
import type { Data } from './LiveApp';
import { summarizeProductStock } from './inventorySummary';

const format = (value: number) => value.toLocaleString('en-US');

export function InventoryOverview({ data }: {
  data: Data;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'stocked' | 'empty'>('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const areas = data.locations.filter((area) => areaFilter === 'all' || area.id === areaFilter);
  const rows = useMemo(
    () => summarizeProductStock(data.products, data.balances, areaFilter)
      .sort((a, b) => a.product.sku.localeCompare(b.product.sku)),
    [data.products, data.balances, areaFilter],
  );
  const text = query.trim().toLocaleLowerCase();
  const visible = rows.filter((row) =>
    (filter === 'all' || (filter === 'stocked' ? row.onHand > 0 : row.onHand === 0)) &&
    (!text || `${row.product.sku} ${row.product.name} ${row.product.category}`.toLocaleLowerCase().includes(text)));
  const areaName = areaFilter === 'all'
    ? 'all areas'
    : data.locations.find((area) => area.id === areaFilter)?.name ?? 'selected area';
  const onHand = rows.reduce((total, row) => total + row.onHand, 0);
  const reserved = rows.reduce((total, row) => total + row.reserved, 0);
  const physical = rows.reduce((total, row) => total + row.onHand + row.damaged + row.quarantine, 0);
  const warehouse = data.locations.find((area) => area.code === 'WH');
  const warehouseUnits = areaFilter === 'all' && warehouse
    ? data.balances.filter((balance) => balance.location_id === warehouse.id)
      .reduce((total, balance) => total + balance.sellable_on_hand, 0)
    : null;

  return <section className="live-card inventory-overview" aria-labelledby="inventory-overview-title">
    <div className="inventory-overview-heading">
      <div><h2 id="inventory-overview-title">Stock by product</h2>
        <p>Recorded quantities in {areaName}. Area columns show sellable units; a dash means no balance has been recorded there.</p></div>
    </div>
    <div className="inventory-metrics" aria-label="Stock totals">
      <div><span>Product SKUs</span><strong>{format(rows.length)}</strong></div>
      <div><span>SKUs with sellable stock</span><strong>{format(rows.filter((row) => row.onHand > 0).length)}</strong></div>
      {warehouseUnits !== null && <div><span>Warehouse sellable units</span><strong>{format(warehouseUnits)}</strong></div>}
      <div><span>Total physical units</span><strong>{format(physical)}</strong></div>
      <div><span>Sellable on hand · {areaName}</span><strong>{format(onHand)}</strong></div>
      <div><span>Reserved</span><strong>{format(reserved)}</strong></div>
      <div><span>Available</span><strong>{format(onHand - reserved)}</strong></div>
    </div>
    <div className="inventory-controls">
      <label className="live-field"><span>Find product</span>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="Search SKU, name, or category" /></label>
      <label className="live-field"><span>Area</span>
        <select value={areaFilter} onChange={(event) => setAreaFilter(event.target.value)}>
          <option value="all">All areas</option>
          {data.locations.map((area) => <option value={area.id} key={area.id}>{area.code} · {area.name}</option>)}
        </select></label>
      <label className="live-field"><span>Show</span>
        <select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
          <option value="all">All products</option><option value="stocked">With stock</option>
          <option value="empty">Without sellable stock</option>
        </select></label>
    </div>
    <p className="live-list-count">Showing {format(visible.length)} of {format(rows.length)} products</p>
    {visible.length ? <div className="live-table-wrap"><table className="workspace-records-table inventory-table">
      <thead><tr><th scope="col">Product</th>{areas.map((area) => <th scope="col" title={area.name} key={area.id}>{area.code}</th>)}
        <th scope="col">Sellable on hand</th><th scope="col">Reserved</th><th scope="col">Available</th>
        <th scope="col">Damaged</th><th scope="col">Quarantine</th></tr></thead>
      <tbody>{visible.map((row) => <tr key={row.product.id}>
        <td data-label="Product"><div className="inventory-product">
          {row.product.image_url ? <img src={row.product.image_url} alt="" loading="lazy" /> : <span aria-hidden="true">No photo</span>}
          <div><strong>{row.product.sku} · {row.product.name}</strong><small>{row.product.category}</small></div>
        </div></td>
        {areas.map((area) => <td data-label={area.name} key={area.id}>
          {row.byArea.get(area.id) ? format(row.byArea.get(area.id)!.sellable_on_hand) : '—'}
        </td>)}
        <td data-label="Sellable on hand">{format(row.onHand)}</td>
        <td data-label="Reserved">{format(row.reserved)}</td>
        <td data-label="Available"><strong>{format(row.available)}</strong></td>
        <td data-label="Damaged">{format(row.damaged)}</td>
        <td data-label="Quarantine">{format(row.quarantine)}</td>
      </tr>)}</tbody>
    </table></div> : <p className="live-empty">{rows.length ? 'No products match this search and filter.' : 'No products are in the catalogue yet.'}</p>}
  </section>;
}
