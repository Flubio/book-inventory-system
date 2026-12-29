import { bookInputSchema, CSV_COLUMNS, importSchema, parseCsv, toCsv } from '@books/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { type Context, requireRole } from '../context.ts';

const LIST = ';';

function fromRow(row: Record<string, string>) {
  const list = (value = '') =>
    value
      .split(LIST)
      .map((v) => v.trim())
      .filter(Boolean);
  const entries = Object.entries(row)
    .filter(([, value]) => value !== '')
    // Undo the formula guard added on export.
    .map(([key, value]) => [key, value.replace(/^'(?=[=+\-@])/, '')] as const);
  const values: Record<string, unknown> = Object.fromEntries(entries);
  for (const key of ['pages', 'rating', 'quantity']) {
    if (values[key] !== undefined) values[key] = Number(values[key]);
  }
  return { ...values, authors: list(row.authors), tags: list(row.tags) };
}

export const transferRoutes: FastifyPluginAsyncZod<{ ctx: Context }> = async (app, { ctx }) => {
  app.get('/export.csv', async (_request, reply) => {
    const items = [];
    for (let page = 1; ; page++) {
      const result = ctx.library.list({ sort: 'title', page, pageSize: 200 });
      items.push(...result.items);
      if (items.length >= result.total || !result.items.length) break;
    }
    const rows = items.map((b) => ({ ...b, authors: b.authors.join(LIST), tags: b.tags.join(LIST) }));
    return reply
      .type('text/csv; charset=utf-8')
      .header('content-disposition', 'attachment; filename="library.csv"')
      .send(toCsv(CSV_COLUMNS, rows));
  });

  app.post(
    '/import',
    { preHandler: requireRole('member'), schema: { body: importSchema }, bodyLimit: 6_000_000 },
    async (request) => {
      let imported = 0;
      const errors: { line: number; message: string }[] = [];
      for (const [index, row] of parseCsv(request.body.csv).entries()) {
        try {
          ctx.library.insert(bookInputSchema.parse(fromRow(row)), request.user.username);
          imported++;
        } catch (error) {
          errors.push({ line: index + 2, message: (error as Error).message.slice(0, 300) });
        }
      }
      if (imported) ctx.changed();
      return { imported, errors };
    },
  );
};
