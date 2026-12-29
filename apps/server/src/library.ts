/** All reads and writes of books and loans. Invariant: open loans never exceed owned copies. */
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import {
  type Activity,
  type Book,
  type BookInput,
  type BookPage,
  type BookPatch,
  type BookQuery,
  type Loan,
  normalizeIsbn,
  type Stats,
} from '@books/shared';
import { transaction } from './db.ts';
import { HttpError } from './errors.ts';

const COLUMNS: Record<keyof BookInput, string> = {
  isbn: 'isbn',
  title: 'title',
  authors: 'authors',
  publisher: 'publisher',
  published: 'published',
  pages: 'pages',
  language: 'language',
  description: 'description',
  coverUrl: 'cover_url',
  location: 'location',
  tags: 'tags',
  status: 'status',
  rating: 'rating',
  notes: 'notes',
  quantity: 'quantity',
};
const OPEN_LOANS = '(SELECT COUNT(*) FROM loans l WHERE l.book_id = b.id AND l.returned_at IS NULL)';
const SELECT = `SELECT b.*, b.quantity - ${OPEN_LOANS} AS available FROM books b`;
const SORT_SQL = {
  added: 'b.created_at DESC, b.id DESC',
  title: 'b.title COLLATE NOCASE',
  author: "json_extract(b.authors, '$[0]') COLLATE NOCASE, b.title COLLATE NOCASE",
  rating: 'b.rating DESC NULLS LAST, b.title COLLATE NOCASE',
  published: 'b.published DESC, b.title COLLATE NOCASE',
};
const LOAN_SELECT = `SELECT l.id, l.book_id AS bookId, b.title, l.borrower, l.loaned_at AS loanedAt,
  l.due_at AS dueAt, l.returned_at AS returnedAt FROM loans l JOIN books b ON b.id = l.book_id`;

// biome-ignore lint/suspicious/noExplicitAny: a raw SQL row
function toBook(row: Record<string, any>): Book {
  const { cover_url, created_at, updated_at, authors, tags, ...rest } = row;
  return {
    ...(rest as Book),
    authors: JSON.parse(authors),
    tags: JSON.parse(tags),
    coverUrl: cover_url,
    createdAt: created_at,
    updatedAt: updated_at,
  };
}

function toSql(key: keyof BookInput, value: unknown): SQLInputValue {
  if (key === 'isbn') {
    if (!value) return null;
    const isbn = normalizeIsbn(String(value));
    if (!isbn) throw new HttpError(400, `"${value}" is not a valid ISBN`);
    return isbn;
  }
  if (Array.isArray(value)) return JSON.stringify([...new Set(value)]);
  return (value ?? null) as SQLInputValue;
}

export function createLibrary(db: DatabaseSync) {
  const get = (id: number): Book => {
    const row = db.prepare(`${SELECT} WHERE b.id = ?`).get(id);
    if (!row) throw new HttpError(404, 'Book not found');
    return toBook(row);
  };
  const findByIsbn = (isbn: string): Book | undefined => {
    const row = db.prepare(`${SELECT} WHERE b.isbn = ?`).get(isbn);
    return row && toBook(row);
  };
  const log = (username: string, action: string, detail: string) =>
    db
      .prepare('INSERT INTO activity (username, action, detail) VALUES (?, ?, ?)')
      .run(username, action, detail);

  const insert = (input: BookInput, username: string): Book => {
    const keys = Object.keys(COLUMNS) as (keyof BookInput)[];
    const values = keys.map((k) => toSql(k, input[k]));
    const isbn = values[keys.indexOf('isbn')] as string | null;
    if (isbn && findByIsbn(isbn)) throw new HttpError(409, `ISBN ${isbn} is already in the library`);
    const { lastInsertRowid } = db
      .prepare(`INSERT INTO books (${keys.map((k) => COLUMNS[k])}) VALUES (${keys.map(() => '?')})`)
      .run(...values);
    log(username, 'added', input.title);
    return get(Number(lastInsertRowid));
  };

  const update = (id: number, patch: BookPatch, username: string): Book => {
    const book = get(id);
    const keys = (Object.keys(patch) as (keyof BookInput)[]).filter((k) => patch[k] !== undefined);
    if (!keys.length) return book;
    const onLoan = book.quantity - book.available;
    if (patch.quantity !== undefined && patch.quantity < onLoan) {
      throw new HttpError(409, `${onLoan} copies are on loan, quantity cannot go below that`);
    }
    const values = keys.map((k) => toSql(k, patch[k]));
    if (keys.includes('isbn')) {
      const isbn = values[keys.indexOf('isbn')] as string | null;
      const other = isbn ? findByIsbn(isbn) : undefined;
      if (other && other.id !== id) throw new HttpError(409, `ISBN ${isbn} belongs to "${other.title}"`);
    }
    db.prepare(
      `UPDATE books SET ${keys.map((k) => `${COLUMNS[k]} = ?`)},
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    ).run(...values, id);
    log(username, 'updated', book.title);
    return get(id);
  };

  const remove = (id: number, username: string): void => {
    const book = get(id);
    if (book.available < book.quantity) throw new HttpError(409, 'Return all loaned copies before deleting');
    db.prepare('DELETE FROM books WHERE id = ?').run(id);
    log(username, 'deleted', book.title);
  };

  const list = (query: Required<Pick<BookQuery, 'sort' | 'page' | 'pageSize'>> & BookQuery): BookPage => {
    const where: string[] = [];
    const params: SQLInputValue[] = [];
    // Each word is quoted, so user input can never be parsed as FTS query syntax.
    const words = query.q?.split(/\s+/).filter(Boolean) ?? [];
    if (words.length) {
      where.push('b.id IN (SELECT rowid FROM books_fts WHERE books_fts MATCH ?)');
      params.push(words.map((w) => `"${w.replaceAll('"', '""')}"*`).join(' '));
    }
    if (query.status) {
      where.push('b.status = ?');
      params.push(query.status);
    }
    if (query.location) {
      where.push('b.location = ?');
      params.push(query.location);
    }
    if (query.tag) {
      where.push('EXISTS (SELECT 1 FROM json_each(b.tags) WHERE value = ?)');
      params.push(query.tag);
    }
    const clause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
    const page = Number(query.page);
    const pageSize = Number(query.pageSize);
    const { total } = db.prepare(`SELECT COUNT(*) AS total FROM books b${clause}`).get(...params) as {
      total: number;
    };
    const items = db
      .prepare(`${SELECT}${clause} ORDER BY ${SORT_SQL[query.sort]} LIMIT ? OFFSET ?`)
      .all(...params, pageSize, (page - 1) * pageSize)
      .map(toBook);
    return { items, total, page, pageSize };
  };

  const loan = (id: number): Loan => db.prepare(`${LOAN_SELECT} WHERE l.id = ?`).get(id) as unknown as Loan;

  const lend = (bookId: number, borrower: string, dueAt: string | null, username: string): Loan => {
    const book = get(bookId);
    if (book.available < 1) throw new HttpError(409, `No copy of "${book.title}" is available`);
    const { lastInsertRowid } = db
      .prepare('INSERT INTO loans (book_id, borrower, due_at) VALUES (?, ?, ?)')
      .run(bookId, borrower, dueAt);
    log(username, 'lent', `${book.title} to ${borrower}`);
    return loan(Number(lastInsertRowid));
  };

  const returnLoan = (id: number, username: string): Loan => {
    const result = db
      .prepare(
        "UPDATE loans SET returned_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND returned_at IS NULL",
      )
      .run(id);
    if (!result.changes) throw new HttpError(404, 'No open loan with that id');
    const returned = loan(id);
    log(username, 'returned', `${returned.title} from ${returned.borrower}`);
    return returned;
  };

  const openLoans = (bookId: number, borrower?: string): Loan[] =>
    db
      .prepare(
        `${LOAN_SELECT} WHERE l.book_id = ? AND l.returned_at IS NULL
         AND (? IS NULL OR l.borrower = ? COLLATE NOCASE) ORDER BY l.loaned_at`,
      )
      .all(bookId, borrower ?? null, borrower ?? null) as unknown as Loan[];

  const loans = (includeReturned: boolean): Loan[] =>
    db
      .prepare(
        `${LOAN_SELECT} ${includeReturned ? '' : 'WHERE l.returned_at IS NULL'} ORDER BY l.loaned_at DESC LIMIT 500`,
      )
      .all() as unknown as Loan[];

  const stats = (): Stats => {
    const one = (sql: string) => Number((db.prepare(sql).get() as { n: number | null }).n ?? 0);
    const group = (sql: string) => db.prepare(sql).all() as unknown as { name: string; count: number }[];
    return {
      titles: one('SELECT COUNT(*) n FROM books'),
      copies: one('SELECT SUM(quantity) n FROM books'),
      onLoan: one('SELECT COUNT(*) n FROM loans WHERE returned_at IS NULL'),
      overdue: one("SELECT COUNT(*) n FROM loans WHERE returned_at IS NULL AND due_at < date('now')"),
      byStatus: Object.fromEntries(
        group('SELECT status name, COUNT(*) count FROM books GROUP BY status').map((r) => [r.name, r.count]),
      ),
      topAuthors: group(
        `SELECT value name, COUNT(*) count FROM books, json_each(books.authors)
         GROUP BY value ORDER BY count DESC, name LIMIT 8`,
      ),
      locations: group(
        "SELECT location name, COUNT(*) count FROM books WHERE location <> '' GROUP BY location ORDER BY name",
      ),
      tags: group(
        `SELECT value name, COUNT(*) count FROM books, json_each(books.tags)
         GROUP BY value ORDER BY count DESC, name LIMIT 50`,
      ),
    };
  };

  const activity = (): Activity[] =>
    db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 100').all() as unknown as Activity[];

  return {
    get,
    findByIsbn,
    list,
    loans,
    openLoans,
    stats,
    activity,
    insert: (input: BookInput, user: string) => transaction(db, () => insert(input, user)),
    update: (id: number, patch: BookPatch, user: string) => transaction(db, () => update(id, patch, user)),
    remove: (id: number, user: string) => transaction(db, () => remove(id, user)),
    lend: (id: number, borrower: string, dueAt: string | null, user: string) =>
      transaction(db, () => lend(id, borrower, dueAt, user)),
    returnLoan: (id: number, user: string) => transaction(db, () => returnLoan(id, user)),
  };
}
export type Library = ReturnType<typeof createLibrary>;
