import { existsSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { createAuth } from './auth.ts';
import type { Config } from './config.ts';
import type { Context } from './context.ts';
import { createCovers } from './covers.ts';
import { openDatabase } from './db.ts';
import { HttpError } from './errors.ts';
import { createLibrary } from './library.ts';
import { createLookup, type Fetch } from './lookup.ts';
import { accountRoutes } from './routes/accounts.ts';
import { bookRoutes } from './routes/books.ts';
import { scanRoutes } from './routes/scan.ts';
import { transferRoutes } from './routes/transfer.ts';

export const VERSION = '1.0.0';

declare module 'fastify' {
  interface FastifyContextConfig {
    public?: boolean;
  }
}

export async function buildApp(config: Config, fetcher: Fetch = fetch, coverDelayMs?: number) {
  const app = Fastify({
    logger: config.logLevel === 'silent' ? false : { level: config.logLevel },
    trustProxy: config.trustProxy,
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const db = openDatabase(config.dbPath);
  const listeners = new Set<ServerResponse>();
  const covers = createCovers(db, fetcher, coverDelayMs);
  const ctx: Context = {
    config,
    db,
    auth: createAuth(db),
    library: createLibrary(db),
    covers,
    lookup: createLookup(db, fetcher, config.googleBooksKey),
    changed: () => {
      void covers.backfill().catch((error) => app.log.error(error));
      for (const listener of listeners) listener.write('data: changed\n\n');
    },
  };

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        imgSrc: ["'self'", 'data:', 'https:'],
        // Plain-HTTP installs on a home network must keep working.
        upgradeInsecureRequests: config.secureCookies ? [] : null,
      },
    },
    strictTransportSecurity: config.secureCookies,
  });
  await app.register(cookie);
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });
  await app.register(swagger, {
    openapi: {
      info: { title: 'Book Inventory API', version: VERSION },
      components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
      security: [{ bearer: [] }],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/api/docs' });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const message = error.validation
        .map((v) => `${v.instancePath.slice(1) || 'body'}: ${v.message}`)
        .join('; ');
      return reply.code(400).send({ message });
    }
    const status = error.statusCode ?? 500;
    // A 503 from the lookup service carries a message meant for the user. Anything else 5xx is a bug.
    if (status >= 500 && !(error instanceof HttpError)) {
      request.log.error(error);
      return reply.code(status).send({ message: 'Internal server error' });
    }
    return reply.code(status).send({ message: error.message });
  });

  await app.register(
    async (api) => {
      api.decorateRequest('user');
      api.decorateRequest('token', '');
      api.addHook('onRequest', async (request) => {
        if (request.routeOptions.config.public) return;
        const bearer = request.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
        const token = bearer ?? request.cookies.session ?? '';
        const user = token ? ctx.auth.authenticate(token) : undefined;
        if (!user) throw new HttpError(401, 'Please sign in');
        request.user = user;
        request.token = token;
      });

      api.get('/health', { config: { public: true } }, async () => {
        db.prepare('SELECT 1').get();
        return { ok: true };
      });
      api.get('/status', { config: { public: true } }, async () => ({
        needsSetup: ctx.auth.needsSetup(),
        version: VERSION,
      }));
      api.get('/events', (request, reply) => {
        reply.hijack();
        reply.raw.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          'x-accel-buffering': 'no',
        });
        reply.raw.write('retry: 3000\n\n');
        listeners.add(reply.raw);
        const heartbeat = setInterval(() => {
          // Also ends the stream once the session that opened it is revoked.
          if (ctx.auth.authenticate(request.token)) reply.raw.write(': ping\n\n');
          else reply.raw.end();
        }, 25_000);
        request.raw.on('close', () => {
          clearInterval(heartbeat);
          listeners.delete(reply.raw);
        });
      });

      await api.register(accountRoutes, { ctx });
      await api.register(bookRoutes, { ctx });
      await api.register(scanRoutes, { ctx });
      await api.register(transferRoutes, { ctx });
    },
    { prefix: '/api' },
  );

  const hasWeb = existsSync(config.webDir);
  if (hasWeb) await app.register(fastifyStatic, { root: config.webDir });
  app.setNotFoundHandler((request, reply) => {
    // Client-side routes resolve to the single page app; unknown API paths stay 404.
    if (hasWeb && request.method === 'GET' && !request.url.startsWith('/api/')) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ message: 'Not found' });
  });

  // Fetches covers for books that were added before covers were cached.
  app.addHook('onReady', async () => {
    void covers.backfill().catch((error) => app.log.error(error));
  });
  app.addHook('preClose', async () => {
    covers.stop();
    for (const listener of listeners) listener.end();
  });
  app.addHook('onClose', async () => db.close());
  return app;
}
