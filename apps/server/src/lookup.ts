/**
 * Book metadata from Open Library, then K10plus (the German academic union catalogue, strong on
 * technical and scientific titles), then Google Books if a key is configured. Hits are cached forever.
 */
import type { DatabaseSync } from 'node:sqlite';
import { type BookDraft, bookInputSchema } from '@books/shared';
import { HttpError } from './errors.ts';

export type Fetch = typeof fetch;
type Metadata = Partial<BookDraft> & { title: string };

async function get(fetcher: Fetch, url: string, timeoutMs = 6000): Promise<Response> {
  const response = await fetcher(url, {
    headers: { 'user-agent': 'book-inventory-system/1.0' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response;
}

// biome-ignore lint/suspicious/noExplicitAny: third-party JSON, every field is validated below
const getJson = async (fetcher: Fetch, url: string): Promise<any> => (await get(fetcher, url)).json();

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

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (text: string) =>
  text.replace(/&(#x?[\da-f]+|\w+);/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name] ?? whole;
    const code = name[1] === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** K10plus answers in Dublin Core XML, which is flat enough to read without an XML parser. */
async function k10plus(fetcher: Fetch, isbn: string): Promise<Metadata | null> {
  const response = await get(
    fetcher,
    `https://sru.k10plus.de/opac-de-627?version=1.1&operation=searchRetrieve&query=pica.isb%3D${isbn}&recordSchema=dc&maximumRecords=5`,
    // Regularly needs 5 seconds or more.
    15_000,
  );
  const records = (await response.text()).match(/<oai_dc:dc[\s>][\s\S]*?<\/oai_dc:dc>/g) ?? [];
  // E-book records for the same ISBN are often sparser, so the printed edition wins.
  const record = records.find((r) => />print<\/dc:format>/.test(r)) ?? records[0];
  if (!record) return null;
  const all = (tag: string) =>
    [...record.matchAll(new RegExp(`<dc:${tag}[^>]*>([^<]*)</dc:${tag}>`, 'g'))].map((m) =>
      decodeXml(m[1] as string).trim(),
    );
  const [title] = all('title');
  if (!title) return null;
  const authors = all('contributor')
    .filter((c) => /\((VerfasserIn|Verfasser)\)/.test(c))
    // "Kleppmann, Martin (VerfasserIn)" becomes "Martin Kleppmann".
    .map((c) =>
      c
        .replace(/\s*\(.*\)$/, '')
        .split(', ')
        .reverse()
        .join(' '),
    );
  const pages = all('format')
    .join(' ')
    .match(/(\d+) (Seiten|pages)/)?.[1];
  return {
    title,
    authors,
    published: all('date').join(' ').match(/\d{4}/)?.[0],
    language: all('language')[0],
    pages: pages ? Number(pages) : undefined,
  };
}

async function googleBooks(fetcher: Fetch, isbn: string, key?: string): Promise<Metadata | null> {
  // Without a key the shared anonymous quota is zero, so asking would only report a false outage.
  if (!key) return null;
  const auth = `&key=${encodeURIComponent(key)}`;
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
    for (const provider of [openLibrary, k10plus, googleBooks]) {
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
