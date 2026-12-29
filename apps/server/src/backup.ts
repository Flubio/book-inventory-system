/** Consistent online backup: `pnpm --filter @books/server backup [target.db]`. */
import { config } from './config.ts';
import { openDatabase } from './db.ts';

const target = process.argv[2] ?? `${config.dbPath}.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
const db = openDatabase(config.dbPath);
db.prepare('VACUUM INTO ?').run(target);
db.close();
console.log(`Backup written to ${target}`);
