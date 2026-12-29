/** Collect a whole stack of books first, then add them in one go. */
import { parseIsbnList } from '@books/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { Spinner } from '../components/Loading.tsx';
import { useHandedCode } from '../hooks.ts';

/** The list survives reloads and navigation, so a long scanning session is never lost. */
const KEY = 'bulk-isbns';

interface Result {
  id: number;
  ok: boolean;
  message: string;
  bookId?: number;
}

export function Bulk() {
  const queryClient = useQueryClient();
  const [text, setText] = useState(() => localStorage.getItem(KEY) ?? '');
  const [shelf, setShelf] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [results, setResults] = useState<Result[]>([]);
  const stop = useRef(false);
  const nextId = useRef(0);
  /** Kept until a scan succeeds, so retrying after a lost connection cannot count a book twice. */
  const requestIds = useRef(new Map<string, string>());

  const entries = parseIsbnList(text);
  const valid = entries.filter((e) => e.isbn);
  const invalid = entries.filter((e) => !e.isbn);
  const running = progress !== undefined;

  useEffect(() => localStorage.setItem(KEY, text), [text]);
  useEffect(() => {
    stop.current = false;
    return () => {
      stop.current = true;
    };
  }, []);

  // A scan made while the list did not have focus.
  useHandedCode(
    useCallback((code) => setText((t) => `${t}${t && !t.endsWith('\n') ? '\n' : ''}${code}\n`), []),
  );

  const addAll = async () => {
    const queue = entries;
    const failed: string[] = [];
    const seen = new Map<string, number>();
    let done = 0;
    stop.current = false;
    setResults([]);
    setProgress({ done, total: valid.length });
    // One at a time: the metadata services are free, shared and easy to overload.
    for (const [index, { code, isbn }] of queue.entries()) {
      if (!isbn || stop.current) {
        failed.push(code);
        continue;
      }
      const nth = (seen.get(isbn) ?? 0) + 1;
      seen.set(isbn, nth);
      const key = `${isbn}#${nth}`;
      const requestId = requestIds.current.get(key) ?? crypto.randomUUID?.();
      if (requestId) requestIds.current.set(key, requestId);
      let result: Omit<Result, 'id'>;
      try {
        const { message, book } = await api.scan({ code, location: shelf || undefined, requestId });
        requestIds.current.delete(key);
        result = { ok: true, message, bookId: book.id };
      } catch (error) {
        failed.push(code);
        result = { ok: false, message: `${code}: ${(error as Error).message}` };
      }
      const id = nextId.current++;
      setResults((previous) => [{ ...result, id }, ...previous]);
      setProgress({ done: ++done, total: valid.length });
      // Saved after every book, so a reload halfway does not add the finished ones again.
      localStorage.setItem(KEY, [...failed, ...queue.slice(index + 1).map((e) => e.code)].join('\n'));
    }
    setText(failed.length ? `${failed.join('\n')}\n` : '');
    setProgress(undefined);
    void queryClient.invalidateQueries();
  };

  return (
    <div className="narrow">
      <h2>Bulk add</h2>
      <label>
        Shelf (optional, applied to all of them)
        <input value={shelf} onChange={(e) => setShelf(e.target.value)} disabled={running} />
      </label>
      <label>
        ISBNs, one per line
        <textarea
          // biome-ignore lint/a11y/noAutofocus: a scanner types into the focused field
          autoFocus
          rows={10}
          value={text}
          readOnly={running}
          onChange={(e) => setText(e.target.value)}
          placeholder="Scan one book after another, or paste a list"
        />
      </label>
      <p>
        {valid.length} book(s) ready
        {valid.length > 0 && `, ${new Set(valid.map((e) => e.isbn)).size} different`}
      </p>
      {invalid.length > 0 && (
        <p className="error">Not ISBNs, will be left in the list: {invalid.map((e) => e.code).join(', ')}</p>
      )}
      <div className="row">
        <button type="button" onClick={addAll} disabled={running || valid.length === 0}>
          Add {valid.length} book(s)
        </button>
        {running ? (
          <button type="button" className="quiet" onClick={() => (stop.current = true)}>
            Stop
          </button>
        ) : (
          <button
            type="button"
            className="quiet"
            disabled={!text}
            onClick={() => confirm('Clear the whole list?') && setText('')}
          >
            Clear
          </button>
        )}
      </div>
      {progress && (
        <>
          <Spinner label={`Adding ${progress.done} of ${progress.total}…`} />
          <progress value={progress.done} max={progress.total} />
        </>
      )}
      <ul className="log" aria-live="polite">
        {results.map((r) => (
          <li key={r.id} className={r.ok ? 'ok' : 'error'}>
            <span>{r.message}</span>
            {r.bookId && <Link to={`/books/${r.bookId}`}>Open</Link>}
          </li>
        ))}
      </ul>
    </div>
  );
}
