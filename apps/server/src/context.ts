import type { DatabaseSync } from 'node:sqlite';
import type { Role, User } from '@books/shared';
import type { FastifyRequest } from 'fastify';
import type { Auth } from './auth.ts';
import type { Config } from './config.ts';
import type { Covers } from './covers.ts';
import { HttpError } from './errors.ts';
import type { Library } from './library.ts';
import type { createLookup } from './lookup.ts';

export interface Context {
  config: Config;
  db: DatabaseSync;
  auth: Auth;
  library: Library;
  covers: Covers;
  lookup: ReturnType<typeof createLookup>;
  /** Tells every connected client that the library changed. */
  changed(): void;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: User;
    token: string;
  }
}

const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2 };

/** preHandler that rejects users below the given role. */
export const requireRole = (role: Role) => async (request: FastifyRequest) => {
  if (RANK[request.user.role] < RANK[role]) throw new HttpError(403, `This needs the ${role} role`);
};
