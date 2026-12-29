import { useQuery } from '@tanstack/react-query';
import { api } from '../api.ts';

function Bars({ title, rows }: { title: string; rows: { name: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className="card">
      <h3>{title}</h3>
      {rows.length === 0 && <p>No data yet.</p>}
      {rows.map((row) => (
        <div key={row.name} className="bar">
          <span>{row.name}</span>
          <meter value={row.count} max={max} />
          <span>{row.count}</span>
        </div>
      ))}
    </section>
  );
}

export function Dashboard() {
  const stats = useQuery({ queryKey: ['stats'], queryFn: api.stats });
  const activity = useQuery({ queryKey: ['activity'], queryFn: api.activity });
  const data = stats.data;
  if (!data) return <p>{stats.error?.message ?? 'Loading…'}</p>;
  return (
    <>
      <div className="grid tiles">
        {[
          ['Titles', data.titles],
          ['Copies', data.copies],
          ['On loan', data.onLoan],
          ['Overdue', data.overdue],
        ].map(([label, value]) => (
          <div key={label} className="card tile">
            <strong>{value}</strong>
            {label}
          </div>
        ))}
      </div>
      <div className="columns">
        <Bars title="Top authors" rows={data.topAuthors} />
        <Bars
          title="Reading status"
          rows={Object.entries(data.byStatus).map(([name, count]) => ({ name, count }))}
        />
        <Bars title="Shelves" rows={data.locations} />
      </div>
      <section className="card">
        <h3>Recent activity</h3>
        <ul>
          {activity.data?.map((a) => (
            <li key={a.id}>
              <small>{new Date(a.at).toLocaleString()}</small> {a.username} {a.action} {a.detail}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
