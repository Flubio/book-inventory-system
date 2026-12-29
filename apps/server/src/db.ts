import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Append only. The index of a migration is its version number. */
const migrations = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','member','viewer'))
  );
  CREATE TABLE tokens (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('session','api')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    expires_at TEXT
  );
  CREATE TABLE books (
    id INTEGER PRIMARY KEY,
    isbn TEXT UNIQUE,
    title TEXT NOT NULL,
    authors TEXT NOT NULL DEFAULT '[]',
    publisher TEXT NOT NULL DEFAULT '',
    published TEXT NOT NULL DEFAULT '',
    pages INTEGER,
    language TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    cover_url TEXT,
    location TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'unread',
    rating INTEGER CHECK (rating BETWEEN 1 AND 5),
    notes TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE loans (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    borrower TEXT NOT NULL,
    loaned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    due_at TEXT,
    returned_at TEXT
  );
  CREATE INDEX loans_open ON loans(book_id) WHERE returned_at IS NULL;
  CREATE TABLE activity (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE scan_requests (id TEXT PRIMARY KEY, response TEXT NOT NULL);
  CREATE TABLE lookup_cache (isbn TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE VIRTUAL TABLE books_fts USING fts5(
    title, authors, publisher, isbn, tags, notes,
    content='books', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
  );
  CREATE TRIGGER books_ai AFTER INSERT ON books BEGIN
    INSERT INTO books_fts(rowid,title,authors,publisher,isbn,tags,notes)
    VALUES (new.id,new.title,new.authors,new.publisher,new.isbn,new.tags,new.notes);
  END;
  CREATE TRIGGER books_ad AFTER DELETE ON books BEGIN
    INSERT INTO books_fts(books_fts,rowid,title,authors,publisher,isbn,tags,notes)
    VALUES ('delete',old.id,old.title,old.authors,old.publisher,old.isbn,old.tags,old.notes);
  END;
  CREATE TRIGGER books_au AFTER UPDATE ON books BEGIN
    INSERT INTO books_fts(books_fts,rowid,title,authors,publisher,isbn,tags,notes)
    VALUES ('delete',old.id,old.title,old.authors,old.publisher,old.isbn,old.tags,old.notes);
    INSERT INTO books_fts(rowid,title,authors,publisher,isbn,tags,notes)
    VALUES (new.id,new.title,new.authors,new.publisher,new.isbn,new.tags,new.notes);
  END;
  `,
  `CREATE TABLE covers (url TEXT PRIMARY KEY, type TEXT, data BLOB, fetched_at INTEGER NOT NULL);`,
];

export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = version; i < migrations.length; i++) {
    transaction(db, () => {
      db.exec(migrations[i] as string);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
  return db;
}

/** node:sqlite is synchronous, so a transaction must never span an await. */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
