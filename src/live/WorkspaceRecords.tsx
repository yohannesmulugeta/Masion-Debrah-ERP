import { useState, type ReactNode } from 'react';
export function WorkspaceRecords({
  headers,
  rows,
  empty = 'No matching records.',
  searchLabel,
}: {
  headers: string[];
  rows: { id: string; cells: ReactNode[]; searchText?: string }[];
  empty?: string;
  searchLabel?: string;
}) {
  const [query, setQuery] = useState('');
  const matchingRows = query.trim()
    ? rows.filter((row) => (row.searchText ?? row.cells.filter((cell) => typeof cell === 'string' || typeof cell === 'number').join(' '))
      .toLowerCase().includes(query.trim().toLowerCase()))
    : rows;
  return (
    <section className="live-card">
      {searchLabel && rows.length > 0 && <label className="live-field workspace-record-search">
        <span>{searchLabel}</span>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>}
      {matchingRows.length ? (
        <div className="live-table-wrap">
          <table className="workspace-records-table">
            <thead>
              <tr>
                {headers.map((h) => (
                  <th scope="col" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matchingRows.map((r) => (
                <tr key={r.id}>
                  {r.cells.map((c, i) => (
                    <td key={i} data-label={headers[i]}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="live-empty">{rows.length ? 'No records match this search.' : empty}</p>
      )}
    </section>
  );
}
