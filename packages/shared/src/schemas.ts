/** The API contract. The server validates with these, and every client derives its types from them. */
import { z } from 'zod';

export const READING_STATUSES = ['unread', 'reading', 'read', 'wishlist'] as const;
export const ROLES = ['admin', 'member', 'viewer'] as const;
export const SCAN_MODES = ['add', 'lookup', 'lend', 'return', 'remove'] as const;
export const SORTS = ['added', 'title', 'author', 'rating', 'published'] as const;

export const CSV_COLUMNS = [
  'isbn',
  'title',
  'authors',
  'publisher',
  'published',
  'pages',
  'language',
  'location',
  'tags',
  'status',
  'rating',
  'quantity',
  'notes',
  'coverUrl',
] as const;

const text = (max: number) => z.string().trim().max(max);
const webUrl = z.url({ protocol: /^https?$/ }).max(2000);

export const bookInputSchema = z.object({
  isbn: text(32).nullish(),
  title: text(500).min(1),
  authors: z.array(text(200).min(1)).max(50).default([]),
  publisher: text(300).default(''),
  published: text(40).default(''),
  pages: z.number().int().positive().max(100_000).nullish(),
  language: text(20).default(''),
  description: text(10_000).default(''),
  coverUrl: webUrl.nullish(),
  location: text(200).default(''),
  tags: z.array(text(60).min(1)).max(50).default([]),
  status: z.enum(READING_STATUSES).default('unread'),
  rating: z.number().int().min(1).max(5).nullish(),
  notes: text(10_000).default(''),
  quantity: z.number().int().min(0).max(10_000).default(1),
});

type PatchShape = {
  [K in keyof typeof bookInputSchema.shape]: z.ZodOptional<
    z.ZodType<z.output<(typeof bookInputSchema.shape)[K]>>
  >;
};

/** Every field optional, and no defaults, so a PATCH never resets fields it did not mention. */
export const bookPatchSchema = z
  .object(
    Object.fromEntries(
      Object.entries(bookInputSchema.shape).map(([key, schema]) => [
        key,
        (schema instanceof z.ZodDefault ? schema.unwrap() : schema).optional(),
      ]),
    ) as unknown as PatchShape,
  )
  .strict();

export const bookQuerySchema = z.object({
  q: text(200).optional(),
  status: z.enum(READING_STATUSES).optional(),
  tag: text(60).optional(),
  location: text(200).optional(),
  sort: z.enum(SORTS).default('added'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(48),
});

export const scanSchema = z.object({
  code: text(64).min(1),
  mode: z.enum(SCAN_MODES).default('add'),
  location: text(200).optional(),
  borrower: text(200).optional(),
  /** Lets a client retry safely: the same id is only ever applied once. */
  requestId: z.uuid().optional(),
});

export const loanInputSchema = z.object({
  borrower: text(200).min(1),
  dueAt: z.iso.date().nullish(),
});

export const credentialsSchema = z.object({
  username: text(60)
    .min(2)
    .regex(/^[\w.-]+$/, 'letters, digits, dot, dash and underscore only'),
  password: z.string().min(8).max(200),
});
export const userInputSchema = credentialsSchema.extend({ role: z.enum(ROLES).default('member') });
export const tokenInputSchema = z.object({ name: text(60).min(1) });
export const importSchema = z.object({ csv: z.string().max(5_000_000) });

export type BookInput = z.output<typeof bookInputSchema>;
export type BookDraft = z.input<typeof bookInputSchema>;
export type BookPatch = Partial<BookInput>;
export type BookQuery = z.input<typeof bookQuerySchema>;
export type ScanRequest = z.input<typeof scanSchema>;
export type LoanInput = z.input<typeof loanInputSchema>;
export type ScanMode = (typeof SCAN_MODES)[number];
export type ReadingStatus = (typeof READING_STATUSES)[number];
export type Role = (typeof ROLES)[number];

export interface Book extends Omit<BookInput, 'isbn' | 'pages' | 'coverUrl' | 'rating'> {
  id: number;
  isbn: string | null;
  pages: number | null;
  coverUrl: string | null;
  rating: number | null;
  available: number;
  createdAt: string;
  updatedAt: string;
}
export interface Loan {
  id: number;
  bookId: number;
  title: string;
  borrower: string;
  loanedAt: string;
  dueAt: string | null;
  returnedAt: string | null;
}
export interface User {
  id: number;
  username: string;
  role: Role;
}
export interface ApiToken {
  id: number;
  name: string;
  createdAt: string;
}
export interface Activity {
  id: number;
  username: string;
  action: string;
  detail: string;
  at: string;
}
export interface BookPage {
  items: Book[];
  total: number;
  page: number;
  pageSize: number;
}
export interface Stats {
  titles: number;
  copies: number;
  onLoan: number;
  overdue: number;
  byStatus: Record<string, number>;
  topAuthors: { name: string; count: number }[];
  locations: { name: string; count: number }[];
  tags: { name: string; count: number }[];
}
export interface ScanResult {
  message: string;
  book: Book;
}
export interface ImportResult {
  imported: number;
  errors: { line: number; message: string }[];
}
