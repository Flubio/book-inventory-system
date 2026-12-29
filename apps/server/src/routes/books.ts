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
import { HttpError } from '../errors.ts';
import { idParams } from './accounts.ts';

export const bookRoutes: FastifyPluginAsyncZod<{ ctx: Context }> = async (app, { ctx }) => {
  const { library, lookup, changed } = ctx;
  const write = requireRole('member');

  app.get('/books', { schema: { querystring: bookQuerySchema } }, async (request) =>
    library.list(request.query),
  );
  app.get('/books/:id', { schema: { params: idParams } }, async (request) => library.get(request.params.id));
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
