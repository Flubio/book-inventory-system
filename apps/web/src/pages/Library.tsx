import { type BookQuery, READING_STATUSES, SORTS } from '@books/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { useCanWrite } from '../App.tsx';
import { api } from '../api.ts';
import { Cover } from '../components/Cover.tsx';

export function Library() {
  const [params, setParams] = useSearchParams();
  const canWrite = useCanWrite();
  const query = Object.fromEntries(params) as BookQuery;
  const books = useQuery({
    queryKey: ['books', params.toString()],
    queryFn: () => api.books(query),
    placeholderData: keepPreviousData,
  });
  const stats = useQuery({ queryKey: ['stats'], queryFn: api.stats });
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const page = Number(params.get('page') ?? 1);
  const data = books.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const select = (key: string, label: string, options: readonly string[]) => (
    <select aria-label={label} value={params.get(key) ?? ''} onChange={(e) => set(key, e.target.value)}>
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  );

  return (
    <>
      <div className="row filters">
        <input
          type="search"
          aria-label="Search"
          placeholder="Search title, author, ISBN, tag, note…"
          value={params.get('q') ?? ''}
          onChange={(e) => set('q', e.target.value)}
        />
        {select('status', 'Any status', READING_STATUSES)}
        {select('location', 'Any shelf', stats.data?.locations.map((l) => l.name) ?? [])}
        {select('tag', 'Any tag', stats.data?.tags.map((t) => t.name) ?? [])}
        {select(
          'sort',
          'Sort: added',
          SORTS.filter((s) => s !== 'added'),
        )}
        {canWrite && (
          <Link className="button" to="/books/new">
            New book
          </Link>
        )}
      </div>
      {books.error && <p className="error">{books.error.message}</p>}
      <p>{data ? `${data.total} title(s)` : 'Loading…'}</p>
      <div className="grid">
        {data?.items.map((book) => (
          <Link key={book.id} to={`/books/${book.id}`} className="card book">
            <Cover book={book} />
            <strong>{book.title}</strong>
            <small>{book.authors.join(', ')}</small>
            <small>
              {book.available}/{book.quantity} available{book.location && ` · ${book.location}`}
            </small>
          </Link>
        ))}
      </div>
      {pages > 1 && (
        <div className="row">
          <button type="button" disabled={page <= 1} onClick={() => set('page', String(page - 1))}>
            Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button type="button" disabled={page >= pages} onClick={() => set('page', String(page + 1))}>
            Next
          </button>
        </div>
      )}
    </>
  );
}
