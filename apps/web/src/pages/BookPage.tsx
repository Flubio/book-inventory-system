import { type Book, type BookDraft, bookInputSchema, READING_STATUSES } from '@books/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useCanWrite } from '../App.tsx';
import { api } from '../api.ts';
import { Cover } from '../components/Cover.tsx';

export function BookPage() {
  const id = Number(useParams().id) || undefined;
  const isbn = useSearchParams()[0].get('isbn') ?? '';
  const book = useQuery({ queryKey: ['book', id], queryFn: () => api.book(id as number), enabled: !!id });
  if (id && book.isPending) return <p>Loading…</p>;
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
  const autofill = useMutation({
    mutationFn: (code: string) => api.lookup(code),
    onSuccess: (found) => {
      setPrefill((previous) => ({ ...previous, ...found }));
      setVersion((v) => v + 1);
    },
  });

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
      <form key={version} className="card" onSubmit={onSave}>
        <fieldset disabled={!canWrite}>
          {field('isbn', 'ISBN')}
          {canWrite && (
            <button
              type="button"
              className="quiet"
              disabled={autofill.isPending}
              onClick={(e) =>
                autofill.mutate(String(new FormData(e.currentTarget.form as HTMLFormElement).get('isbn')))
              }
            >
              Fill from ISBN
            </button>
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
              Save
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
    </div>
  );
}
