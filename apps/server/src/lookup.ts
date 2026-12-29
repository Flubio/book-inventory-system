/** Book metadata from Open Library, falling back to Google Books. Hits are cached forever. */
import type { DatabaseSync } from 'node:sqlite';
import { type BookDraft, bookInputSchema } from '@books/shared';
import { HttpError } from './errors.ts';

export type Fetch = typeof fetch;
type Metadata = Partial<BookDraft> & { title: string };

// biome-ignore lint/suspicious/noExplicitAny: third-party JSON, every field is validated below
async function getJson(fetcher: Fetch, url: string): Promise<any> {
  const response = await fetcher(url, {
    headers: { 'user-agent': 'book-inventory-system/1.0' },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response.json();
}

async function openLibrary(fetcher: Fetch, isbn: string): Promise<Metadata | null> {
  const data = await getJson(
    fetcher,
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`,
  );
  const book = data[`ISBN:${isbn}`];
  if (!book?.title) return null;
  return {
    title: book.subtitle ? `${book.title}: ${book.subtitle}` : book.title,
    authors: book.authors?.map((a: { name: string }) => a.name),
    publisher: book.publishers?.[0]?.name,
    published: book.publish_date,
    pages: book.number_of_pages,
    coverUrl: book.cover?.medium,
  };
}

async function googleBooks(fetcher: Fetch, isbn: string, key?: string): Promise<Metadata | null> {
  const auth = key ? `&key=${encodeURIComponent(key)}` : '';
  const data = await getJson(fetcher, `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}${auth}`);
  const info = data.items?.[0]?.volumeInfo;
  if (!info?.title) return null;
  return {
    title: info.subtitle ? `${info.title}: ${info.subtitle}` : info.title,
    authors: info.authors,
    publisher: info.publisher,
    published: info.publishedDate,
    pages: info.pageCount || undefined,
    language: info.language,
    description: info.description?.slice(0, 10_000),
    coverUrl: info.imageLinks?.thumbnail?.replace(/^http:/, 'https:'),
  };
}

export function createLookup(db: DatabaseSync, fetcher: Fetch = fetch, googleKey?: string) {
  return async function lookup(isbn: string): Promise<Metadata> {
    const cached = db.prepare('SELECT data FROM lookup_cache WHERE isbn = ?').get(isbn);
    if (cached) return JSON.parse(cached.data as string);

    let failed = false;
    for (const provider of [openLibrary, googleBooks]) {
      try {
        const found = await provider(fetcher, isbn, googleKey);
        if (!found) continue;
        // External data is untrusted: drop any field that does not fit our own schema.
        const clean: Record<string, unknown> = { isbn };
        for (const [key, value] of Object.entries(found)) {
          const field = bookInputSchema.shape[key as keyof typeof bookInputSchema.shape];
          if (value !== undefined && field.safeParse(value).success) clean[key] = value;
        }
        if (!clean.title) continue;
        db.prepare('INSERT OR REPLACE INTO lookup_cache VALUES (?, ?)').run(isbn, JSON.stringify(clean));
        return clean as Metadata;
      } catch {
        failed = true;
      }
    }
    // "We could not ask" is not the same answer as "nobody knows this book".
    if (failed)
      throw new HttpError(503, 'Book lookup services are unreachable, try again or add it manually');
    throw new HttpError(404, `No metadata found for ISBN ${isbn}, add it manually`);
  };
}
