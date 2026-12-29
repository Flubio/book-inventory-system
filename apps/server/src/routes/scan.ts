/** The barcode workflow: one code plus a mode becomes one change to the library. */
import { bookInputSchema, normalizeIsbn, type ScanResult, scanSchema } from '@books/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { type Context, requireRole } from '../context.ts';
import { HttpError } from '../errors.ts';

export const scanRoutes: FastifyPluginAsyncZod<{ ctx: Context }> = async (app, { ctx }) => {
  const { db, library, lookup, changed } = ctx;
  /** Requests currently being applied, so a retry that overlaps the original joins it. */
  const inFlight = new Map<string, Promise<ScanResult>>();

  app.post('/scan', { schema: { body: scanSchema } }, async (request) => {
    const { code, mode, location, borrower, requestId } = request.body;
    if (mode !== 'lookup') await requireRole('member')(request);
    const isbn = normalizeIsbn(code);
    if (!isbn) throw new HttpError(400, `"${code}" is not an ISBN barcode`);
    const user = request.user.username;

    const apply = async (): Promise<ScanResult> => {
      let metadata: Awaited<ReturnType<typeof lookup>> | undefined;
      // The only await happens before reading the book, so nothing can change between read and write.
      if (mode === 'add' && !library.findByIsbn(isbn)) metadata = await lookup(isbn);

      let book = library.findByIsbn(isbn);
      if (mode === 'add') {
        if (!book) {
          book = library.insert(bookInputSchema.parse({ ...metadata, isbn, location }), user);
          return { message: `Added "${book.title}"`, book };
        }
        book = library.update(
          book.id,
          { quantity: book.quantity + 1, ...(location ? { location } : {}) },
          user,
        );
        return { message: `Now ${book.quantity} copies of "${book.title}"`, book };
      }
      if (!book) throw new HttpError(404, `ISBN ${isbn} is not in the library`);
      if (mode === 'lookup') {
        const where = book.location ? ` at ${book.location}` : '';
        return { message: `${book.available} of ${book.quantity} available${where}`, book };
      }
      if (mode === 'lend') {
        if (!borrower) throw new HttpError(400, 'Who is borrowing it?');
        library.lend(book.id, borrower, null, user);
        return { message: `Lent "${book.title}" to ${borrower}`, book: library.get(book.id) };
      }
      if (mode === 'return') {
        const open = library.openLoans(book.id, borrower || undefined);
        const [oldest] = open;
        if (!oldest) throw new HttpError(409, `"${book.title}" is not on loan`);
        if (new Set(open.map((l) => l.borrower.toLowerCase())).size > 1) {
          throw new HttpError(409, `Several people have "${book.title}", enter who is returning it`);
        }
        library.returnLoan(oldest.id, user);
        return { message: `${oldest.borrower} returned "${book.title}"`, book: library.get(book.id) };
      }
      if (book.quantity < 1) throw new HttpError(409, `No copies of "${book.title}" left`);
      book = library.update(book.id, { quantity: book.quantity - 1 }, user);
      return { message: `Removed one copy of "${book.title}"`, book };
    };

    const run = async () => {
      const result = await apply();
      if (requestId) {
        db.prepare('INSERT INTO scan_requests VALUES (?, ?)').run(requestId, JSON.stringify(result));
      }
      if (mode !== 'lookup') changed();
      return result;
    };

    if (!requestId) return run();
    const done = db.prepare('SELECT response FROM scan_requests WHERE id = ?').get(requestId);
    if (done) return JSON.parse(done.response as string) as ScanResult;
    const pending = inFlight.get(requestId) ?? run().finally(() => inFlight.delete(requestId));
    inFlight.set(requestId, pending);
    return pending;
  });
};
