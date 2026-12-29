# Contributing

1. Open an issue first for anything bigger than a fix.
2. `pnpm install`, then `pnpm dev`.
3. Add a test with your change. `pnpm check` must pass.
4. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`).

The server and packages run as TypeScript without a build, so only erasable syntax is allowed
(no enums, namespaces or parameter properties) and imports carry the `.ts` extension.
