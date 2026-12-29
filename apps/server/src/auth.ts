/** Accounts, password hashing (scrypt) and opaque tokens. Only token hashes are stored. */
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import type { ApiToken, Role, User } from '@books/shared';
import { transaction } from './db.ts';
import { HttpError } from './errors.ts';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const SESSION_DAYS = 30;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 64)).toString('hex')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':') as [string, string];
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

export function createAuth(db: DatabaseSync) {
  // Verified against when the username is unknown, so response time does not reveal which names exist.
  const decoy = hashPassword(randomBytes(16).toString('hex'));
  const userCount = () => Number((db.prepare('SELECT COUNT(*) n FROM users').get() as { n: number }).n);

  const insertUser = (username: string, hash: string, role: Role): User => {
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
      throw new HttpError(409, 'That username is taken');
    }
    const { lastInsertRowid } = db
      .prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
      .run(username, hash, role);
    return { id: Number(lastInsertRowid), username, role };
  };

  const issue = (userId: number, kind: 'session' | 'api', name: string): string => {
    const token = randomBytes(32).toString('base64url');
    const expires =
      kind === 'session' ? new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString() : null;
    db.prepare('INSERT INTO tokens (user_id, hash, name, kind, expires_at) VALUES (?, ?, ?, ?, ?)').run(
      userId,
      sha256(token),
      name,
      kind,
      expires,
    );
    return token;
  };

  return {
    needsSetup: () => userCount() === 0,
    async setup(username: string, password: string) {
      const hash = await hashPassword(password);
      // Checked inside the transaction: two simultaneous setups must not both become admin.
      const user = transaction(db, () => {
        if (userCount()) throw new HttpError(409, 'Setup has already been completed');
        return insertUser(username, hash, 'admin');
      });
      return { user, token: issue(user.id, 'session', 'session') };
    },
    async login(username: string, password: string) {
      const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as
        | (User & { password_hash: string })
        | undefined;
      const ok = await verifyPassword(password, row?.password_hash ?? (await decoy));
      if (!row || !ok) throw new HttpError(401, 'Wrong username or password');
      db.prepare('DELETE FROM tokens WHERE expires_at < ?').run(new Date().toISOString());
      const user: User = { id: row.id, username: row.username, role: row.role };
      return { user, token: issue(user.id, 'session', 'session') };
    },
    authenticate(token: string): User | undefined {
      const row = db
        .prepare(
          `SELECT u.id, u.username, u.role FROM tokens t JOIN users u ON u.id = t.user_id
           WHERE t.hash = ? AND (t.expires_at IS NULL OR t.expires_at > ?)`,
        )
        .get(sha256(token), new Date().toISOString());
      return row as User | undefined;
    },
    logout: (token: string) =>
      db.prepare("DELETE FROM tokens WHERE hash = ? AND kind = 'session'").run(sha256(token)),

    users: () =>
      db.prepare('SELECT id, username, role FROM users ORDER BY username').all() as unknown as User[],
    createUser: async (username: string, password: string, role: Role) =>
      insertUser(username, await hashPassword(password), role),
    deleteUser(id: number, actingUserId: number) {
      if (id === actingUserId) throw new HttpError(409, 'You cannot delete your own account');
      if (!db.prepare('DELETE FROM users WHERE id = ?').run(id).changes) {
        throw new HttpError(404, 'User not found');
      }
    },

    apiTokens: (userId: number) =>
      db
        .prepare(
          "SELECT id, name, created_at AS createdAt FROM tokens WHERE user_id = ? AND kind = 'api' ORDER BY id",
        )
        .all(userId) as unknown as ApiToken[],
    createApiToken: (userId: number, name: string) => issue(userId, 'api', name),
    deleteApiToken(userId: number, id: number) {
      const result = db
        .prepare("DELETE FROM tokens WHERE id = ? AND user_id = ? AND kind = 'api'")
        .run(id, userId);
      if (!result.changes) throw new HttpError(404, 'Token not found');
    },
  };
}
export type Auth = ReturnType<typeof createAuth>;
