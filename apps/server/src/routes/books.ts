import {
  bookInputSchema,
  bookPatchSchema,
  bookQuerySchema,
  loanInputSchema,
  normalizeIsbn,
} from '@books/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { type Context, requireRole } from '../context.ts';
import { isCacheable } from '../covers.ts';
import { HttpError } from '../errors.ts';
import { idParams } from './accounts.ts';

export const bookRoutes: FastifyPluginAsyncZod<{ ctx: Context }> = async (app, { ctx }) => {
  const { library, lookup, changed, covers } = ctx;
  const write = requireRole('member');

  app.get('/books', { schema: { querystring: bookQuerySchema } }, async (request) =>
    library.list(request.query),
  );
  app.get('/books/:id', { schema: { params: idParams } }, async (request) => library.get(request.params.id));
  app.get(
    '/books/:id/cover',
    // A library page asks for dozens of covers at once, which must not eat the normal request budget.
    { schema: { params: idParams }, config: { rateLimit: { max: 3000, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { coverUrl } = library.get(request.params.id);
      if (!coverUrl) throw new HttpError(404, 'This book has no cover');
      if (!isCacheable(coverUrl)) return reply.redirect(coverUrl);
      const cover = await covers.get(coverUrl);
      if (!cover) throw new HttpError(404, 'Cover is not available right now');
      // The web app puts the source URL in the query string, so a changed cover gets a new address.
      return reply
        .header('cache-control', 'private, max-age=31536000, immutable')
        .type(cover.type)
        .send(Buffer.from(cover.data));
    },
  );
  app.post('/books', { preHandler: write, schema: { body: bookInputSchema } }, async (request, reply) => {
    const book = library.insert(request.body, request.user.username);
    changed();
    return reply.code(201).send(book);
  });
  app.patch(
    '/books/:id',
    { preHandler: write, schema: { params: idParams, body: bookPatchSchema } },
    async (request) => {
      const book = library.update(request.params.id, request.body, request.user.username);
      changed();
      return book;
    },
  );
  app.delete('/books/:id', { preHandler: write, schema: { params: idParams } }, async (request, reply) => {
    library.remove(request.params.id, request.user.username);
    changed();
    return reply.code(204).send();
  });

  app.get(
    '/lookup/:isbn',
    { schema: { params: z.object({ isbn: z.string().max(64) }) } },
    async (request) => {
      const isbn = normalizeIsbn(request.params.isbn);
      if (!isbn) throw new HttpError(400, 'Not a valid ISBN');
      return lookup(isbn);
    },
  );

  app.get(
    '/loans',
    { schema: { querystring: z.object({ all: z.stringbool().default(false) }) } },
    async (r) => library.loans(r.query.all),
  );
  app.post(
    '/books/:id/loans',
    { preHandler: write, schema: { params: idParams, body: loanInputSchema } },
    async (request, reply) => {
      const { borrower, dueAt } = request.body;
      const loan = library.lend(request.params.id, borrower, dueAt ?? null, request.user.username);
      changed();
      return reply.code(201).send(loan);
    },
  );
  app.post('/loans/:id/return', { preHandler: write, schema: { params: idParams } }, async (request) => {
    const loan = library.returnLoan(request.params.id, request.user.username);
    changed();
    return loan;
  });

  app.get('/stats', async () => library.stats());
  app.get('/activity', async () => library.activity());
};
