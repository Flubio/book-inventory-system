# 📚 Book Inventory System

[![CI](https://github.com/Flubio/book-inventory-system/actions/workflows/ci.yml/badge.svg)](https://github.com/Flubio/book-inventory-system/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

A self-hosted library for your shelves, built around a barcode scanner. Beep a book and it is catalogued,
with title, authors and cover. Your library is then reachable from every device you own.

**[See it in action →](https://flubio.github.io/book-inventory-system/)**

## Features

- **Scan modes:** add, check, lend, return, remove. Success and failure sound different.
- **Bulk add:** scan a whole stack into a list, then add them all at once.
- **Any scanner:** USB and Bluetooth "keyboard" scanners work from every page. Phones can use the camera.
- **Automatic metadata** from Open Library and K10plus (good for academic and technical books), plus
  Google Books if you set a key, and manual entry for the rest.
- **Covers are cached** on your server: downloaded once, included in backups.
- **Loans** with due dates and overdue highlighting.
- **Shelves, tags, ratings, reading status, notes** and accent-insensitive full-text search.
- **Household accounts** with admin, member and viewer roles.
- **Offline tolerant:** scans made without a connection are queued and synced exactly once.
- **Live sync** between open devices.
- **Your data stays yours:** one SQLite file, CSV import and export.
- **Clients:** installable web app (Android, iOS, any desktop), Electron app (Linux, macOS, Windows), CLI,
  and a documented REST API.

## Quick start

```sh
docker run -d --name books --restart unless-stopped \
  -p 3000:3000 -v book-library:/data \
  ghcr.io/flubio/book-inventory-system
```

The image runs on amd64 and arm64, including a Raspberry Pi with a 64-bit system. For HTTPS and a
hardened setup, clone the repository and use Compose instead:

```sh
git clone https://github.com/Flubio/book-inventory-system.git
cd book-inventory-system
docker compose up -d
```

Open <http://localhost:3000> and create the administrator account.

> **Do this straight away.** Until an account exists, anyone who can reach the server can claim it.

Then open **Scan** and pull the trigger.

## Clients

| Client      | How                                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------------------- |
| Web / phone | Open the server URL, then "Install app" or "Add to Home Screen". Needs [HTTPS](docs/deployment.md) off localhost.     |
| Desktop     | Download from [Releases](https://github.com/Flubio/book-inventory-system/releases) (unsigned), or run `pnpm desktop`. |
| Terminal    | `pnpm cli login http://localhost:3000`, then `pnpm cli scan --shelf "Living room"`.                                   |
| Your own    | Create a token under Settings and see the interactive reference at `/api/docs`.                                       |

## Run from source

Needs Node.js 24+ and pnpm 11.

```sh
pnpm install
pnpm dev        # API on :3000, web app with hot reload on :5173
pnpm check      # lint, types, tests, build
```

`pnpm build && pnpm start` serves the built app from the API on port 3000.

## Configuration

| Variable               | Default            | Meaning                                                                 |
| ---------------------- | ------------------ | ----------------------------------------------------------------------- |
| `PORT` / `HOST`        | `3000` / `0.0.0.0` | Listen address                                                          |
| `DB_PATH`              | `data/library.db`  | SQLite database file                                                    |
| `GOOGLE_BOOKS_API_KEY` | empty              | Enables Google Books as a third source (it has no usable keyless quota) |
| `SECURE_COOKIES`       | `false`            | Set `true` when served over HTTPS                                       |
| `TRUST_PROXY`          | `false`            | Set `true` only when reachable solely through a reverse proxy           |
| `LOG_LEVEL`            | `info`             | `silent`, `error`, `warn`, `info`, `debug`                              |

## Roadmap

- Native Android and iOS apps (Capacitor around the existing web app), built on GitHub Actions.

## Documentation

[Scanner setup](docs/scanner.md) · [Deployment and backups](docs/deployment.md) ·
[Architecture](docs/architecture.md) · [API](docs/api.md) · [Contributing](CONTRIBUTING.md) ·
[Security](SECURITY.md) · [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE)
