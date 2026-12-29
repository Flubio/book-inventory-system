# Security Policy

Please report vulnerabilities through the repository's private vulnerability reporting, not a public issue.
Only the latest release receives fixes.

## Model

- Passwords are hashed with scrypt. Session and API tokens are random and stored only as SHA-256 hashes.
- Sessions use `HttpOnly`, `SameSite=Strict` cookies. Login is rate limited.
- All input is validated, SQL is parameterized, and CSV exports are guarded against formula injection.
- The first visitor of a fresh install creates the administrator. Set it up before exposing it.
- Without HTTPS, passwords cross the network in clear text.
