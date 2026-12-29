import { resolve } from 'node:path';

const env = process.env;

export const config = {
  host: env.HOST ?? '0.0.0.0',
  port: Number(env.PORT ?? 3000),
  dbPath: env.DB_PATH ?? resolve(import.meta.dirname, '../../../data/library.db'),
  webDir: env.WEB_DIR ?? resolve(import.meta.dirname, '../../web/dist'),
  /** Set when served over HTTPS so the session cookie is never sent in clear text. */
  secureCookies: env.SECURE_COOKIES === 'true',
  trustProxy: env.TRUST_PROXY === 'true',
  googleBooksKey: env.GOOGLE_BOOKS_API_KEY,
  logLevel: env.LOG_LEVEL ?? 'info',
};
export type Config = typeof config;
