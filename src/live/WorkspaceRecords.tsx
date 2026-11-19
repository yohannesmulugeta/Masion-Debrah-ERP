import type { ReactNode } from 'react';
export function WorkspaceRecords({
  headers,
  rows,
  empty = 'No matching records.',
}: {
  headers: string[];
  rows: { id: string; cells: ReactNode[] }[];
  empty?: string;
}) {
  return (
    <section className="live-card">
      {rows.length ? (
        <div className="live-table-wrap">
          <table>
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
              {rows.map((r) => (
                <tr key={r.id}>
                  {r.cells.map((c, i) => (
                    <td key={i}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="live-empty">{empty}</p>
      )}
    </section>
  );
}
