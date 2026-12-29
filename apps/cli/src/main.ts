#!/usr/bin/env node
/** Terminal client. A USB scanner types straight into `books scan`. */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { createClient } from '@books/client';
import { SCAN_MODES, type ScanMode } from '@books/shared';

const USAGE = `Usage: books <command>

  login <server-url>          Sign in and store an API token
  scan [--mode add|lookup|lend|return|remove] [--shelf S] [--borrower B]
                              Read barcodes from the keyboard or scanner, one per line
  list [search words]         Show books
  loans                       Show open loans
  export [file.csv]           Write the library as CSV (stdout without a file)
  import <file.csv>           Add books from CSV

BOOKS_URL and BOOKS_TOKEN override the stored login.`;

const configDir = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'book-inventory');
const configFile = join(configDir, 'config.json');

function stored(): { baseUrl?: string; token?: string } {
  try {
    return JSON.parse(readFileSync(configFile, 'utf8'));
  } catch {
    return {};
  }
}

function ask(question: string, secret = false): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      if (secret) process.stdout.write('\n');
      resolve(answer.trim());
    });
    muted = secret;
  });
}

async function login(url: string) {
  const baseUrl = url.replace(/\/+$/, '');
  const username = await ask('Username: ');
  const password = await ask('Password: ', true);
  const { token: session } = await createClient({ baseUrl }).login(username, password);
  const client = createClient({ baseUrl, token: session });
  const { token } = await client.createToken('cli');
  await client.logout();
  mkdirSync(configDir, { recursive: true, mode: 0o700 });
  writeFileSync(configFile, JSON.stringify({ baseUrl, token }), { mode: 0o600 });
  console.log(`Signed in. Token saved to ${configFile}`);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      mode: { type: 'string', default: 'add' },
      shelf: { type: 'string' },
      borrower: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, ...args] = positionals;
  if (!command || values.help) return console.log(USAGE);
  if (command === 'login') return login(args[0] ?? 'http://localhost:3000');

  const saved = stored();
  const baseUrl = process.env.BOOKS_URL ?? saved.baseUrl;
  const token = process.env.BOOKS_TOKEN ?? saved.token;
  if (!baseUrl || !token) throw new Error('Not signed in. Run: books login <server-url>');
  const client = createClient({ baseUrl, token });

  switch (command) {
    case 'scan': {
      const mode = values.mode as ScanMode;
      if (!SCAN_MODES.includes(mode)) throw new Error(`Unknown mode "${mode}"`);
      console.log(`Mode: ${mode}. Scan away, Ctrl+D to finish.`);
      for await (const line of createInterface({ input: process.stdin })) {
        const code = line.trim();
        if (!code) continue;
        try {
          const { message } = await client.scan({
            code,
            mode,
            location: values.shelf,
            borrower: values.borrower,
            requestId: randomUUID(),
          });
          console.log(`✔ ${message}`);
        } catch (error) {
          console.log(`✘ ${(error as Error).message}\x07`);
        }
      }
      return;
    }
    case 'list': {
      const { items, total } = await client.books({ q: args.join(' '), sort: 'title', pageSize: 200 });
      console.table(
        items.map((b) => ({
          isbn: b.isbn,
          title: b.title,
          authors: b.authors.join(', '),
          free: `${b.available}/${b.quantity}`,
        })),
      );
      if (total > items.length) console.log(`Showing ${items.length} of ${total}. Narrow the search.`);
      return;
    }
    case 'loans':
      return console.table(
        (await client.loans()).map((l) => ({
          title: l.title,
          borrower: l.borrower,
          since: l.loanedAt.slice(0, 10),
          due: l.dueAt,
        })),
      );
    case 'export': {
      const csv = await client.exportCsv();
      if (args[0]) writeFileSync(args[0], csv);
      else process.stdout.write(csv);
      return;
    }
    case 'import': {
      if (!args[0]) throw new Error('Which file?');
      const { imported, errors } = await client.importCsv(readFileSync(args[0], 'utf8'));
      console.log(`Imported ${imported} book(s).`);
      for (const e of errors) console.log(`Line ${e.line}: ${e.message}`);
      return;
    }
    default:
      throw new Error(`Unknown command "${command}"\n\n${USAGE}`);
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
