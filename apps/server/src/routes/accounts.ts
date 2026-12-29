import { credentialsSchema, tokenInputSchema, userInputSchema } from '@books/shared';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { SESSION_DAYS } from '../auth.ts';
import { type Context, requireRole } from '../context.ts';

export const idParams = z.object({ id: z.coerce.number().int().positive() });

export const accountRoutes: FastifyPluginAsyncZod<{ ctx: Context }> = async (app, { ctx }) => {
  const { auth, config } = ctx;
  const startSession = (reply: FastifyReply, token: string) =>
    reply.setCookie('session', token, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: config.secureCookies,
      maxAge: SESSION_DAYS * 86_400,
    });
  const limited = { config: { public: true, rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.post('/auth/setup', { ...limited, schema: { body: credentialsSchema } }, async (request, reply) => {
    const session = await auth.setup(request.body.username, request.body.password);
    startSession(reply, session.token);
    return session;
  });
  app.post('/auth/login', { ...limited, schema: { body: credentialsSchema } }, async (request, reply) => {
    const session = await auth.login(request.body.username, request.body.password);
    startSession(reply, session.token);
    return session;
  });
  app.post('/auth/logout', async (request, reply) => {
    auth.logout(request.token);
    reply.clearCookie('session', { path: '/' });
    return reply.code(204).send();
  });
  app.get('/auth/me', async (request) => request.user);

  const admin = { preHandler: requireRole('admin') };
  app.get('/users', admin, async () => auth.users());
  app.post('/users', { ...admin, schema: { body: userInputSchema } }, async (request, reply) => {
    const { username, password, role } = request.body;
    return reply.code(201).send(await auth.createUser(username, password, role));
  });
  app.delete('/users/:id', { ...admin, schema: { params: idParams } }, async (request, reply) => {
    auth.deleteUser(request.params.id, request.user.id);
    return reply.code(204).send();
  });

  app.get('/tokens', async (request) => auth.apiTokens(request.user.id));
  app.post('/tokens', { schema: { body: tokenInputSchema } }, async (request, reply) =>
    reply.code(201).send({ token: auth.createApiToken(request.user.id, request.body.name) }),
  );
  app.delete('/tokens/:id', { schema: { params: idParams } }, async (request, reply) => {
    auth.deleteApiToken(request.user.id, request.params.id);
    return reply.code(204).send();
  });
};
