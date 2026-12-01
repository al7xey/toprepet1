# Setup notes

## Lockfile sync

`package.json` pins `vite` 8.3.7, but `pnpm-lock.yaml` still pinned 8.3.5, so
the frozen-lockfile install failed. Setup ran `pnpm install --lockfile-only` to
bring the lockfile in line with the committed manifest. Only vite and its
bundled rolldown changed.

## Environment variables

None are required for dev or preview. Dev mode uses the built-in mock API.
Deploy and deploy-preview use the explicit demo build (`pnpm build:e2e`),
because no Django API (`VITE_API_URL`) is available in Make.
