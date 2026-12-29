# Architecture

```mermaid
flowchart LR
  S[Barcode scanner] --> W
  W[Web app / PWA] --> C[@books/client]
  D[Electron shell] --> W
  L[CLI] --> C
  C -->|HTTP + JSON| A[Fastify API]
  A --> DB[(SQLite)]
  A --> O[Open Library / K10plus / Google Books]
  A -.->|server-sent events| W
```

| Path              | Responsibility                                               |
| ----------------- | ------------------------------------------------------------ |
| `packages/shared` | ISBN and CSV logic, zod schemas and types: the API contract  |
| `packages/client` | Typed HTTP client                                            |
| `apps/server`     | API, authentication, database, static hosting of the web app |
| `apps/web`        | React PWA                                                    |
| `apps/cli`        | Terminal client                                              |
| `apps/desktop`    | Electron window pointed at a server                          |

## Decisions

- **SQLite via `node:sqlite`.** A household library needs no database server and no native modules.
- **No server build step.** Node 24 runs the TypeScript directly.
- **One UI.** The desktop app loads the web app from the server, so the two cannot drift.
- **Invariant:** open loans never exceed owned copies. Every write is checked inside a transaction.
- **Idempotent scans.** Clients send a `requestId`, so retrying after a dropped connection cannot double count.
- **Cached covers.** Stored in SQLite and fetched in the background one at a time, only from known cover
  hosts. A cover URL on any other host is left to the browser.
- **Shared library.** One instance is one library; accounts control who may change it.

## Limits

One server process: the event listeners and in-flight request map live in memory, and SQLite writes are
serialized. That is ample for a household or a small club, not for a public service.
