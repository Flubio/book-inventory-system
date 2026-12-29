import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCsv, toCsv } from './csv.ts';
import { normalizeIsbn, parseIsbnList } from './isbn.ts';
import { bookPatchSchema } from './schemas.ts';

test('normalizeIsbn accepts the shapes scanners and humans produce', () => {
  assert.equal(normalizeIsbn('9780306406157'), '9780306406157');
  assert.equal(normalizeIsbn('ISBN 0-306-40615-2'), '9780306406157');
  assert.equal(normalizeIsbn('978-0-306-40615-7'), '9780306406157');
  assert.equal(normalizeIsbn('080442957x'), '9780804429573');
  assert.equal(normalizeIsbn('978030640615751995'), '9780306406157');
});

test('normalizeIsbn rejects bad checksums and non-book barcodes', () => {
  for (const code of ['9780306406158', '0306406153', '4006381333931', 'hello', '']) {
    assert.equal(normalizeIsbn(code), null, code);
  }
});

test('CSV survives quotes, commas and newlines', () => {
  const rows = [{ title: 'A "quoted", title', notes: 'two\nlines' }];
  assert.deepEqual(parseCsv(toCsv(['title', 'notes'], rows)), rows);
});

test('CSV export defuses spreadsheet formulas', () => {
  assert.match(toCsv(['title'], [{ title: '=HYPERLINK("x")' }]), /"'=HYPERLINK/);
});

test('a patch never fills in defaults', () => {
  assert.deepEqual(bookPatchSchema.parse({ rating: 4 }), { rating: 4 });
});

test('a bulk list keeps repeats and flags junk', () => {
  assert.deepEqual(parseIsbnList('9780306406157\r\n\n0-306-40615-2, nope;\t'), [
    { code: '9780306406157', isbn: '9780306406157' },
    { code: '0-306-40615-2', isbn: '9780306406157' },
    { code: 'nope', isbn: null },
  ]);
});
