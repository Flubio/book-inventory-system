import { type Book, type BookDraft, bookInputSchema, normalizeIsbn, READING_STATUSES } from '@books/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useCanWrite } from '../App.tsx';
import { api } from '../api.ts';
import { Cover } from '../components/Cover.tsx';
import { Spinner } from '../components/Loading.tsx';
import { Toast } from '../components/Toast.tsx';

export function BookPage() {
  const id = Number(useParams().id) || undefined;
  const isbn = useSearchParams()[0].get('isbn') ?? '';
  const book = useQuery({ queryKey: ['book', id], queryFn: () => api.book(id as number), enabled: !!id });
  if (id && book.isPending) return <Spinner label="Loading book…" />;
  if (book.error) return <p className="error">{book.error.message}</p>;
  // Keyed, so the uncontrolled form starts over when a different book is shown.
  return <BookForm key={id ?? 'new'} book={book.data} isbn={isbn} />;
}

const list = (value: string) =>
  value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

function readForm(form: FormData): BookDraft {
  const get = (name: string) => String(form.get(name) ?? '').trim();
  const number = (name: string) => (get(name) ? Number(get(name)) : null);
  return {
    title: get('title'),
    isbn: get('isbn') || null,
    authors: list(get('authors')),
    publisher: get('publisher'),
    published: get('published'),
    pages: number('pages'),
    language: get('language'),
    description: get('description'),
    coverUrl: get('coverUrl') || null,
    location: get('location'),
    tags: list(get('tags')),
    status: get('status') as BookDraft['status'],
    rating: number('rating'),
    notes: get('notes'),
    quantity: Number(get('quantity')),
  };
}

/** Metadata for an ISBN. Shared by the automatic suggestion and the button, so it is fetched once. */
const lookupOptions = (isbn: string) => ({
  queryKey: ['lookup', isbn],
  queryFn: () => api.lookup(isbn),
  // Published metadata does not change, so a save or live update must not refetch it.
  staleTime: 'static' as const,
  retry: false,
});

/** The value once it has stopped changing, so a half-typed number is never looked up. */
function useSettled(value: string, delayMs = 500) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

function BookForm({ book, isbn }: { book?: Book; isbn: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const [prefill, setPrefill] = useState<Partial<BookDraft>>(book ?? { isbn });
  const [version, setVersion] = useState(0);

  const done = () => queryClient.invalidateQueries();
  const save = useMutation({
    mutationFn: (draft: BookDraft) =>
      book ? api.updateBook(book.id, bookInputSchema.parse(draft)) : api.createBook(draft),
    onSuccess: async (saved) => {
      await done();
      navigate(`/books/${saved.id}`);
    },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteBook(book?.id as number),
    onSuccess: async () => {
      navigate('/');
      queryClient.removeQueries({ queryKey: ['book', book?.id] });
      await done();
    },
  });
  const lend = useMutation({
    mutationFn: (form: FormData) =>
      api.lend(book?.id as number, {
        borrower: String(form.get('borrower')),
        dueAt: String(form.get('dueAt')) || null,
      }),
    onSuccess: done,
  });
  const form = useRef<HTMLFormElement>(null);
  const [typed, setTyped] = useState(book?.isbn ?? isbn);
  const [handled, setHandled] = useState('');
  const complete = normalizeIsbn(useSettled(typed)) ?? '';
  // A saved book's own ISBN is not news; only a new or changed one is worth looking up.
  const wanted = canWrite && complete !== book?.isbn ? complete : '';
  const suggestion = useQuery({ ...lookupOptions(wanted), enabled: !!wanted });

  const fill = (found: Partial<BookDraft>) => {
    // Start from what is in the form now, so unsaved typing survives.
    setPrefill({ ...readForm(new FormData(form.current as HTMLFormElement)), ...found });
    setVersion((v) => v + 1);
    setHandled(found.isbn ?? '');
  };
  const autofill = useMutation({
    mutationFn: (code: string) => queryClient.fetchQuery(lookupOptions(normalizeIsbn(code) ?? code)),
    onSuccess: fill,
  });
  const searching = autofill.isPending || (!!wanted && suggestion.isFetching);

  const onSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    save.mutate(readForm(new FormData(event.currentTarget)));
  };
  const field = (name: keyof BookDraft, label: string, props: object = {}) => {
    const value = prefill[name];
    return (
      <label>
        {label}
        <input
          name={name}
          defaultValue={Array.isArray(value) ? value.join(', ') : (value ?? '')}
          {...props}
        />
      </label>
    );
  };
  const error = save.error ?? remove.error ?? lend.error ?? autofill.error;

  return (
    <div className="narrow">
      <h2>{book ? book.title : 'New book'}</h2>
      {book && <Cover book={book} />}
      {error && (
        <p role="alert" className="error">
          {error.message}
        </p>
      )}
      <form key={version} ref={form} className="card" onSubmit={onSave}>
        <fieldset disabled={!canWrite}>
          {field('isbn', 'ISBN', {
            onChange: (e: FormEvent<HTMLInputElement>) => setTyped(e.currentTarget.value),
            // Scanners send Enter, which must not save a half-filled book.
            onKeyDown: (e: KeyboardEvent) => e.key === 'Enter' && e.preventDefault(),
          })}
          {canWrite && (
            <div className="row">
              <button
                type="button"
                className="quiet"
                disabled={searching || !normalizeIsbn(typed)}
                onClick={() => autofill.mutate(typed)}
              >
                Fill from ISBN
              </button>
              {searching && <Spinner label="Looking up this ISBN, this can take a few seconds…" />}
              {!searching && wanted && suggestion.error && (
                <small role="status">{suggestion.error.message}</small>
              )}
            </div>
          )}
          {field('title', 'Title', { required: true })}
          {field('authors', 'Authors (comma separated)')}
          {field('publisher', 'Publisher')}
          {field('published', 'Published')}
          {field('pages', 'Pages', { type: 'number', min: 1 })}
          {field('language', 'Language')}
          {field('location', 'Shelf')}
          {field('tags', 'Tags (comma separated)')}
          <label>
            Status
            <select name="status" defaultValue={prefill.status ?? 'unread'}>
              {READING_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {field('rating', 'Rating (1 to 5)', { type: 'number', min: 1, max: 5 })}
          {field('quantity', 'Copies', {
            type: 'number',
            min: 0,
            required: true,
            defaultValue: prefill.quantity ?? 1,
          })}
          {field('coverUrl', 'Cover image URL', { type: 'url' })}
          <label>
            Description
            <textarea name="description" rows={4} defaultValue={prefill.description ?? ''} />
          </label>
          <label>
            Notes
            <textarea name="notes" rows={3} defaultValue={prefill.notes ?? ''} />
          </label>
          <div className="row">
            <button type="submit" disabled={save.isPending}>
              {save.isPending ? <Spinner label="Saving…" /> : 'Save'}
            </button>
            {book && (
              <button
                type="button"
                className="danger"
                onClick={() => confirm(`Delete "${book.title}"?`) && remove.mutate()}
              >
                Delete
              </button>
            )}
          </div>
        </fieldset>
      </form>
      {book && canWrite && book.available > 0 && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            lend.mutate(new FormData(form), { onSuccess: () => form.reset() });
          }}
        >
          <h3>Lend a copy</h3>
          <label>
            Borrower
            <input name="borrower" required />
          </label>
          <label>
            Due date
            <input name="dueAt" type="date" />
          </label>
          <button type="submit">Lend</button>
        </form>
      )}
      {wanted && suggestion.data && handled !== wanted && (
        <Toast
          action="Fill fields"
          onAction={() => fill(suggestion.data)}
          onDismiss={() => setHandled(wanted)}
        >
          We can fill the fields for you: <strong>{suggestion.data.title}</strong>
          {suggestion.data.authors?.length ? ` by ${suggestion.data.authors.join(', ')}` : ''}
        </Toast>
      )}
    </div>
  );
}
