/** Typed API client used by the web app and the CLI. */
import type {
  Activity,
  ApiToken,
  Book,
  BookDraft,
  BookPage,
  BookPatch,
  BookQuery,
  ImportResult,
  Loan,
  LoanInput,
  Role,
  ScanRequest,
  ScanResult,
  Stats,
  User,
} from '@books/shared';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface ClientOptions {
  baseUrl?: string;
  /** Bearer token. Browsers leave this empty and rely on the session cookie. */
  token?: string;
}

export function createClient({ baseUrl = '', token }: ClientOptions = {}) {
  async function send(method: string, path: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`${baseUrl}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const error = (await response.json().catch(() => ({}))) as { message?: string };
      throw new ApiError(response.status, error.message ?? response.statusText);
    }
    return response;
  }
  const json = async <T>(method: string, path: string, body?: unknown) => {
    const response = await send(method, path, body);
    return (response.status === 204 ? undefined : await response.json()) as T;
  };
  const query = (params: object) => {
    const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
    return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : '';
  };

  return {
    status: () => json<{ needsSetup: boolean; version: string }>('GET', '/status'),
    setup: (username: string, password: string) =>
      json<{ user: User; token: string }>('POST', '/auth/setup', { username, password }),
    login: (username: string, password: string) =>
      json<{ user: User; token: string }>('POST', '/auth/login', { username, password }),
    logout: () => json<void>('POST', '/auth/logout'),
    me: () => json<User>('GET', '/auth/me'),

    books: (params: BookQuery = {}) => json<BookPage>('GET', `/books${query(params)}`),
    book: (id: number) => json<Book>('GET', `/books/${id}`),
    createBook: (book: BookDraft) => json<Book>('POST', '/books', book),
    updateBook: (id: number, patch: BookPatch) => json<Book>('PATCH', `/books/${id}`, patch),
    deleteBook: (id: number) => json<void>('DELETE', `/books/${id}`),
    lookup: (isbn: string) => json<Partial<BookDraft>>('GET', `/lookup/${encodeURIComponent(isbn)}`),
    scan: (request: ScanRequest) => json<ScanResult>('POST', '/scan', request),

    loans: (all = false) => json<Loan[]>('GET', `/loans${query({ all: all || undefined })}`),
    lend: (bookId: number, loan: LoanInput) => json<Loan>('POST', `/books/${bookId}/loans`, loan),
    returnLoan: (id: number) => json<Loan>('POST', `/loans/${id}/return`),

    stats: () => json<Stats>('GET', '/stats'),
    activity: () => json<Activity[]>('GET', '/activity'),
    importCsv: (csv: string) => json<ImportResult>('POST', '/import', { csv }),
    exportCsv: async () => (await send('GET', '/export.csv')).text(),

    users: () => json<User[]>('GET', '/users'),
    createUser: (username: string, password: string, role: Role) =>
      json<User>('POST', '/users', { username, password, role }),
    deleteUser: (id: number) => json<void>('DELETE', `/users/${id}`),
    tokens: () => json<ApiToken[]>('GET', '/tokens'),
    createToken: (name: string) => json<{ token: string }>('POST', '/tokens', { name }),
    deleteToken: (id: number) => json<void>('DELETE', `/tokens/${id}`),
  };
}

export type ApiClient = ReturnType<typeof createClient>;
