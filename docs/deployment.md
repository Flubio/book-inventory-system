# Deployment

## HTTPS

Browsers only allow the camera, PWA installation and offline caching on HTTPS or `localhost`.
Copy `.env.example` to `.env`, uncomment the HTTPS block, then:

```sh
docker compose --profile https up -d --build
```

With a public domain pointing at the host, Caddy obtains a certificate by itself. With `localhost` or a
LAN name it issues one from its own local CA, whose root certificate you must trust on each device
(`/data/caddy/pki/authorities/local/root.crt` inside the caddy container).

Before exposing the server to the internet, create the admin account, and prefer a VPN such as
WireGuard or Tailscale over an open port.

## Backups

The library is a single SQLite database. Do not copy the file while the server runs; take a snapshot:

```sh
docker compose exec app node apps/server/src/backup.ts /data/backup.db
docker compose cp app:/data/backup.db ./library-backup.db
```

The target must not exist yet. To restore, stop the server, replace `library.db` in the volume, delete
`library.db-wal` and `library.db-shm`, and start again.

## Upgrades

Back up first. Then `git pull && docker compose pull && docker compose up -d`, or add `--build` to run
the code in your checkout. Migrations run at start-up.

## Forgotten admin password

There is no e-mail reset. Another admin can create a new account for you. With no admin left, restore a backup.
