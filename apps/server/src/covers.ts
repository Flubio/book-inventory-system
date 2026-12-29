/**
 * Covers are downloaded once, kept in the database (so backups include them) and served by us.
 * Only known cover hosts are fetched: a cover URL is user input, and fetching any address it names
 * would let a member make the server probe the local network. Other URLs stay with the browser.
 */
import type { DatabaseSync } from 'node:sqlite';
import type { Fetch } from './lookup.ts';

const HOSTS = ['covers.openlibrary.org', 'archive.org', 'books.google.com', 'books.googleusercontent.com'];
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BYTES = 2_000_000;
/** After a failure (often a rate limit) wait this long before asking again. */
const RETRY_AFTER_MS = 3_600_000;

export interface Cover {
  type: string;
  data: Uint8Array;
}

export function isCacheable(url: string): boolean {
  const { protocol, hostname, port } = new URL(url);
  return (
    /^https?:$/.test(protocol) && !port && HOSTS.some((h) => hostname === h || hostname.endsWith(`.${h}`))
  );
}

export function createCovers(db: DatabaseSync, fetcher: Fetch = fetch, delayMs = 500) {
  const pending = new Map<string, Promise<Cover | null>>();
  let stopped = false;
  let running: Promise<void> | undefined;

  async function download(url: string): Promise<Cover | null> {
    // Redirects are followed by hand so that every hop is checked against the allowlist.
    let next = url;
    for (let hop = 0; hop < 4; hop++) {
      if (!isCacheable(next)) return null;
      const response = await fetcher(next, {
        redirect: 'manual',
        headers: { 'user-agent': 'book-inventory-system/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        next = new URL(location, next).href;
        continue;
      }
      const type = response.headers.get('content-type')?.split(';')[0] ?? '';
      if (!response.ok || !TYPES.includes(type) || !response.body) return null;
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > MAX_BYTES) return null;
        chunks.push(chunk);
      }
      return { type, data: Buffer.concat(chunks) };
    }
    return null;
  }

  async function load(url: string): Promise<Cover | null> {
    const row = db.prepare('SELECT type, data, fetched_at FROM covers WHERE url = ?').get(url);
    if (row?.data) return { type: row.type as string, data: row.data as Uint8Array };
    if (row && Date.now() - Number(row.fetched_at) < RETRY_AFTER_MS) return null;
    const cover = await download(url).catch(() => null);
    if (!stopped) {
      db.prepare('INSERT OR REPLACE INTO covers (url, type, data, fetched_at) VALUES (?, ?, ?, ?)').run(
        url,
        cover?.type ?? null,
        cover?.data ?? null,
        Date.now(),
      );
    }
    return cover;
  }

  /** Concurrent requests for one cover share a single download. */
  function get(url: string): Promise<Cover | null> {
    const existing = pending.get(url);
    if (existing) return existing;
    const promise = load(url).finally(() => pending.delete(url));
    pending.set(url, promise);
    return promise;
  }

  /** One polite pass over every cover we do not have yet, and removal of ones no book uses. */
  async function pass() {
    db.exec('DELETE FROM covers WHERE url NOT IN (SELECT cover_url FROM books WHERE cover_url IS NOT NULL)');
    const missing = db
      .prepare(
        `SELECT DISTINCT cover_url AS url FROM books
         WHERE cover_url IS NOT NULL AND cover_url NOT IN (SELECT url FROM covers WHERE data IS NOT NULL)`,
      )
      .all() as { url: string }[];
    for (const { url } of missing) {
      if (stopped) return;
      if (!isCacheable(url)) continue;
      await get(url);
      await new Promise((resolve) => setTimeout(resolve, delayMs).unref());
    }
  }

  let again = false;
  /** Runs in the background, one download at a time, so an import never bursts the cover host. */
  function backfill(): Promise<void> {
    again = true;
    running ??= (async () => {
      while (again && !stopped) {
        again = false;
        await pass();
      }
    })().finally(() => {
      running = undefined;
    });
    return running;
  }

  return {
    get,
    backfill,
    stop() {
      stopped = true;
    },
  };
}
export type Covers = ReturnType<typeof createCovers>;
