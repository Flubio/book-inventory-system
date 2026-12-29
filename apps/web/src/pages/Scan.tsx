import { normalizeIsbn, SCAN_MODES, type ScanMode, type ScanRequest, type ScanResult } from '@books/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  type FormEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link, useLocation } from 'react-router';
import { useCanWrite } from '../App.tsx';
import { api } from '../api.ts';
import { coverSrc } from '../components/Cover.tsx';
import { Spinner } from '../components/Loading.tsx';
import { flushScans, isOffline, pendingScans, queueScan, subscribePending } from '../offline.ts';

const CameraScanner = lazy(() => import('../components/CameraScanner.tsx'));

const LABELS: Record<ScanMode, string> = {
  add: 'Add',
  lookup: 'Check',
  lend: 'Lend',
  return: 'Return',
  remove: 'Remove',
};
interface Entry {
  id: string;
  ok: boolean;
  message: string;
  isbn?: string;
  result?: ScanResult;
}

function beep(ok: boolean) {
  const audio = new AudioContext();
  const tone = audio.createOscillator();
  tone.frequency.value = ok ? 1320 : 220;
  tone.connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + (ok ? 0.08 : 0.3));
  tone.onended = () => void audio.close();
}

export function Scan() {
  const canWrite = useCanWrite();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<ScanMode>(canWrite ? 'add' : 'lookup');
  const [shelf, setShelf] = useState('');
  const [borrower, setBorrower] = useState('');
  const [camera, setCamera] = useState(false);
  const [log, setLog] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(0);
  const waiting = useSyncExternalStore(subscribePending, () => pendingScans().length);
  const report = useCallback((entry: Omit<Entry, 'id'>) => {
    beep(entry.ok);
    const id = crypto.randomUUID?.() ?? String(Math.random());
    setLog((previous) => [{ ...entry, id }, ...previous].slice(0, 30));
  }, []);

  const submit = useCallback(
    async (code: string) => {
      const request: ScanRequest = {
        code,
        mode,
        location: shelf || undefined,
        borrower: borrower || undefined,
        // randomUUID only exists in secure contexts; without it a retry is simply not deduplicated.
        requestId: crypto.randomUUID?.(),
      };
      setBusy((n) => n + 1);
      try {
        const result = await api.scan(request);
        report({ ok: true, message: result.message, result });
        void queryClient.invalidateQueries();
      } catch (error) {
        if (isOffline(error) && request.requestId && mode !== 'lookup') {
          queueScan(request);
          report({ ok: true, message: `Offline: ${code} saved, will sync later` });
        } else {
          const isbn = normalizeIsbn(code) ?? undefined;
          report({ ok: false, message: (error as Error).message, isbn });
        }
      } finally {
        setBusy((n) => n - 1);
      }
    },
    [mode, shelf, borrower, queryClient, report],
  );

  // A code handed over by the global keyboard wedge.
  const handed = useLocation().state as { code: string; key: number } | null;
  const handledKey = useRef(0);
  useEffect(() => {
    if (handed && handledKey.current !== handed.key) {
      handledKey.current = handed.key;
      void submit(handed.code);
    }
  }, [handed, submit]);

  useEffect(() => {
    const sync = () =>
      void flushScans().then((refused) => {
        for (const message of refused) report({ ok: false, message });
        void queryClient.invalidateQueries();
      });
    if (pendingScans().length) sync();
    window.addEventListener('online', sync);
    const timer = setInterval(() => pendingScans().length && sync(), 15_000);
    return () => {
      window.removeEventListener('online', sync);
      clearInterval(timer);
    };
  }, [queryClient, report]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const field = input.current as HTMLInputElement;
    if (field.value.trim()) void submit(field.value.trim());
    field.value = '';
    field.focus();
  };

  return (
    <div className="narrow">
      <div className="modes">
        {SCAN_MODES.filter((m) => canWrite || m === 'lookup').map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m);
              input.current?.focus();
            }}
          >
            {LABELS[m]}
          </button>
        ))}
      </div>
      {mode === 'add' && (
        <label>
          Shelf (optional, applied to every scan)
          <input value={shelf} onChange={(e) => setShelf(e.target.value)} />
        </label>
      )}
      {(mode === 'lend' || mode === 'return') && (
        <label>
          Borrower {mode === 'return' && '(only needed if several people have this book)'}
          <input value={borrower} onChange={(e) => setBorrower(e.target.value)} />
        </label>
      )}
      <form className="row" onSubmit={onSubmit}>
        <input
          ref={input}
          // biome-ignore lint/a11y/noAutofocus: a scanner types into the focused field
          autoFocus
          aria-label="ISBN"
          placeholder="Scan or type an ISBN"
          autoComplete="off"
        />
        <button type="submit">Go</button>
        <button type="button" className="quiet" onClick={() => setCamera(!camera)}>
          {camera ? 'Stop camera' : 'Camera'}
        </button>
      </form>
      {camera && (
        <Suspense fallback={<Spinner label="Starting camera…" />}>
          <CameraScanner onCode={submit} />
        </Suspense>
      )}
      {busy > 0 && <Spinner label={busy > 1 ? `Working on ${busy} scans…` : 'Looking up your scan…'} />}
      {waiting > 0 && <p className="warn">{waiting} scan(s) waiting to sync</p>}
      <ul className="log" aria-live="polite">
        {log.map((entry) => (
          <li key={entry.id} className={entry.ok ? 'ok' : 'error'}>
            {entry.result?.book.coverUrl && <img src={coverSrc(entry.result.book)} alt="" />}
            <span>{entry.message}</span>
            {entry.result && <Link to={`/books/${entry.result.book.id}`}>Open</Link>}
            {!entry.ok && entry.isbn && canWrite && (
              <Link to={`/books/new?isbn=${entry.isbn}`}>Add manually</Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
