# Setup notes

## Blocker: package.json and pnpm-lock.yaml out of sync

During initial setup, `package.json` was changed (outside this setup work) from
`vite` 8.3.5 to 8.3.7. `pnpm-lock.yaml` still pins 8.3.5, so
`.figma/make/install` (`pnpm install --frozen-lockfile`) fails with
`ERR_PNPM_OUTDATED_LOCKFILE`.

Setup left both files untouched. To fix it, do one of these:
- Keep 8.3.7: run `pnpm install` locally and commit the updated `pnpm-lock.yaml`.
- Revert `package.json` to `"vite": "8.3.5"`.

Then rerun `figma make verify-bootstrap`, `figma make verify-deploy`, and
`figma make verify-deploy-preview`.

## Environment variables

None are required for dev or preview. Dev mode uses the built-in mock API.
Deploy and deploy-preview use the explicit demo build (`pnpm build:e2e`),
because no Django API (`VITE_API_URL`) is available in Make.
