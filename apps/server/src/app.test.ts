import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { buildApp } from './app.ts';
import { config } from './config.ts';
import { openDatabase } from './db.ts';
import { createLookup, type Fetch } from './lookup.ts';

const ISBN = '9780306406157';
let lookups = 0;
/** Stands in for Open Library so tests never touch the network. */
const fakeFetch: Fetch = async (input) => {
  lookups++;
  const url = String(input);
  const body = url.includes(ISBN)
    ? {
        [`ISBN:${ISBN}`]: { title: 'Signals', authors: [{ name: 'Ada' }], cover: { medium: 'javascript:x' } },
      }
    : {};
  return new Response(JSON.stringify(body));
};

describe('API', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let admin = '';
  let viewer = '';

  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, token = admin) =>
    app.inject({ method, url: `/api${url}`, payload, headers: { authorization: `Bearer ${token}` } });
  const scan = (body: object, token = admin) => call('POST', '/scan', body, token);

  before(async () => {
    app = await buildApp({ ...config, dbPath: ':memory:', logLevel: 'silent' }, fakeFetch);
    const setup = await call('POST', '/auth/setup', { username: 'admin', password: 'correct horse' }, '');
    admin = setup.json().token;
    await call('POST', '/users', { username: 'guest', password: 'password123', role: 'viewer' });
    const login = await call('POST', '/auth/login', { username: 'guest', password: 'password123' }, '');
    viewer = login.json().token;
  });
  after(() => app.close());

  test('rejects anonymous requests and a second setup', async () => {
    assert.equal((await call('GET', '/books', undefined, '')).statusCode, 401);
    const again = await call('POST', '/auth/setup', { username: 'evil', password: 'password123' }, '');
    assert.equal(again.statusCode, 409);
  });

  test('viewers may read but not write', async () => {
    assert.equal((await call('GET', '/books', undefined, viewer)).statusCode, 200);
    assert.equal((await scan({ code: ISBN }, viewer)).statusCode, 403);
    assert.equal((await call('GET', '/users', undefined, viewer)).statusCode, 403);
  });

  test('scanning twice counts copies and drops unsafe metadata', async () => {
    const first = await scan({ code: '0-306-40615-2', location: 'Shelf A' });
    assert.equal(first.statusCode, 200, first.body);
    assert.equal(first.json().book.coverUrl, null);
    const before = lookups;
    assert.equal((await scan({ code: ISBN })).json().book.quantity, 2);
    assert.equal(lookups, before);
  });

  test('a retried request is applied once, even when the two overlap', async () => {
    const requestId = randomUUID();
    const results = await Promise.all([scan({ code: ISBN, requestId }), scan({ code: ISBN, requestId })]);
    await scan({ code: ISBN, requestId });
    assert.equal(results[0].json().book.quantity, 3);
    assert.equal((await scan({ code: ISBN, mode: 'lookup' })).json().book.quantity, 3);
  });

  test('loans can never exceed copies', async () => {
    for (const borrower of ['Bo', 'Cy', 'Di']) {
      assert.equal((await scan({ code: ISBN, mode: 'lend', borrower })).statusCode, 200);
    }
    assert.equal((await scan({ code: ISBN, mode: 'lend', borrower: 'Ed' })).statusCode, 409);
    assert.equal((await scan({ code: ISBN, mode: 'remove' })).statusCode, 409);
    assert.equal((await scan({ code: ISBN, mode: 'return' })).statusCode, 409);
    const returned = await scan({ code: ISBN, mode: 'return', borrower: 'bo' });
    assert.equal(returned.json().book.available, 1);
  });

  test('a partial update keeps the other fields', async () => {
    const id = (await call('GET', '/books')).json().items[0].id;
    const updated = await call('PATCH', `/books/${id}`, { rating: 5 });
    assert.equal(updated.json().location, 'Shelf A');
    assert.equal(updated.json().quantity, 3);
    assert.equal((await call('PATCH', `/books/${id}`, { isbn: '123' })).statusCode, 400);
  });

  test('search treats FTS syntax as plain text', async () => {
    assert.equal((await call('GET', '/books?q=sig+ada')).json().total, 1);
    assert.equal((await call('GET', `/books?q=${encodeURIComponent('" OR (')}`)).statusCode, 200);
  });

  test('unknown ISBN asks for manual entry', async () => {
    assert.equal((await scan({ code: '9791234567896' })).statusCode, 404);
    assert.equal((await scan({ code: 'nonsense' })).statusCode, 400);
  });

  test('an unreachable lookup service is reported as such, not as an unknown book', async () => {
    const down = await buildApp({ ...config, dbPath: ':memory:', logLevel: 'silent' }, async () => {
      throw new Error('offline');
    });
    const setup = await down.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'aa', password: 'password123' },
    });
    const result = await down.inject({
      method: 'POST',
      url: '/api/scan',
      payload: { code: ISBN },
      headers: { authorization: `Bearer ${setup.json().token}` },
    });
    assert.equal(result.statusCode, 503);
    await down.close();
  });

  test('the second source is asked when the first does not know the book', async () => {
    const xml = `<oai_dc:dc x="y"><dc:title>Data &amp; Systems</dc:title>
      <dc:contributor>Kleppmann, Martin (VerfasserIn)</dc:contributor>
      <dc:contributor>Langenau, Frank (ÜbersetzerIn)</dc:contributor>
      <dc:date>February 2026</dc:date><dc:format>xxii, 647 Seiten</dc:format></oai_dc:dc>`;
    const asked: string[] = [];
    const lookup = createLookup(openDatabase(':memory:'), async (input) => {
      const url = String(input);
      asked.push(new URL(url).host);
      return new Response(url.includes('k10plus') ? xml : '{}');
    });
    assert.deepEqual(await lookup('9781098119065'), {
      isbn: '9781098119065',
      title: 'Data & Systems',
      authors: ['Martin Kleppmann'],
      published: '2026',
      pages: 647,
    });
    assert.deepEqual(asked, ['openlibrary.org', 'sru.k10plus.de']);
  });

  test('a book nobody knows is "not found", not an outage', async () => {
    const lookup = createLookup(openDatabase(':memory:'), async () => new Response('{}'));
    await assert.rejects(lookup('9791234567896'), { statusCode: 404 });
  });

  test('a cover is downloaded once, and only from known hosts', async () => {
    const asked: string[] = [];
    const fetcher: Fetch = async (input) => {
      const url = String(input);
      asked.push(url);
      if (url.endsWith('/sneaky.jpg')) {
        return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
      }
      return new Response('jpeg-bytes', { headers: { 'content-type': 'image/jpeg' } });
    };
    const other = await buildApp({ ...config, dbPath: ':memory:', logLevel: 'silent' }, fetcher, 0);
    const setup = await other.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'aa', password: 'password123' },
    });
    const headers = { authorization: `Bearer ${setup.json().token}` };
    const coverOf = async (coverUrl: string) => {
      const book = await other.inject({
        method: 'POST',
        url: '/api/books',
        headers,
        payload: { title: coverUrl, coverUrl },
      });
      return other.inject({ url: `/api/books/${book.json().id}/cover`, headers });
    };

    const good = 'https://covers.openlibrary.org/b/id/1-M.jpg';
    const first = await coverOf(good);
    assert.equal(first.body, 'jpeg-bytes');
    assert.equal((await coverOf(good)).body, 'jpeg-bytes');
    assert.equal(asked.filter((u) => u === good).length, 1);

    assert.equal((await coverOf('https://covers.openlibrary.org/sneaky.jpg')).statusCode, 404);
    assert.equal((await coverOf('http://192.168.1.1/x.jpg')).statusCode, 302);
    assert.ok(
      asked.every((u) => new URL(u).hostname === 'covers.openlibrary.org'),
      asked.join(),
    );
    await other.close();
  });

  test('CSV export imports into an empty library', async () => {
    const csv = (await call('GET', '/export.csv')).body;
    const other = await buildApp({ ...config, dbPath: ':memory:', logLevel: 'silent' }, fakeFetch);
    const setup = await other.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'aa', password: 'password123' },
    });
    const result = await other.inject({
      method: 'POST',
      url: '/api/import',
      payload: { csv },
      headers: { authorization: `Bearer ${setup.json().token}` },
    });
    assert.deepEqual(result.json(), { imported: 1, errors: [] });
    await other.close();
  });
});
