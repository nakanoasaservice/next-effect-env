# AGENTS.md

## Toolchain

- Development Node.js is pinned only in `package.json#devEngines.runtime`. `mise.toml` provides bootstrap majors; use the global Vite+ CLI with environment management enabled for exact runtime selection. Compatibility CI may override the development pin.
- Node 22 or 24 (CI tests both; see `engines`) and pnpm (version from `packageManager` in `package.json`). Vite+ (`vp`) provides check, test and pack.
- Verify with `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm test`, `pnpm build`, `pnpm test:e2e`. The E2E tests run copies of `examples/nextjs` against `dist/`, so build first.
- pnpm workspace: the library at the root plus `examples/*`, sharing the root `pnpm-lock.yaml`.

## Library compatibility

- This is a library published to npm. Keep the public API (`@nakanoaas/next-effect-env`, `/server`, `/config`, `/vite`) backward compatible unless a breaking release is intended.
- `effect`, `next` and `vite` are peer dependencies. Do not narrow or raise the peer ranges as a side effect of dependency updates; the devDependencies only set the versions tests run against.

## Things that are easy to break

- `exports` in `package.json` is written by hand. The `browser` condition of `./server` must resolve to `client-boundary`, which is what stops server declarations from reaching the browser.
- `src/config.ts` and what it imports are loaded by `next.config.ts`, which Next.js may compile to CommonJS. Do not use `import()` there.
- `src/evaluate-worker.ts` runs user code whose exports end up in the browser. It must delete every variable that is not `NEXT_PUBLIC_` before it loads a file.
- `src/loader.ts` runs in webpack and in Turbopack. Turbopack only takes JSON options and keeps its loader processes, with their environment, when a `.env` file changes. webpack's persistent cache does not see the environment, hence `cacheable(false)`.
- `src/vite.ts` reads the variables in `configResolved`, because vinext loads the `.env` files in its `config` hook. An inlined module has no imports left, so the plugin itself tells Vite when a file that the declaration imports changes.
- The npm package ships the README and `examples/nextjs`, because the prompt in the README sends AI agents to both. List new example files in `files` in `package.json`, and keep the two paths.
- Problem messages must never contain the rejected value. `test/server.test.ts` checks this for every `Config` constructor in use.

## Dependency updates

- Dependabot opens update PRs (`.github/dependabot.yml`). `.github/workflows/dependabot-triage.yml` enables auto-merge for patch/minor updates on versions >= 1.0; GitHub merges them once the required CI checks pass. It does nothing while no ruleset on `main` requires a status check, because GitHub would then merge without waiting for CI.
- Not managed by Dependabot: the Vite+ toolchain. `vite-plus` and the Vite core alias are pinned in the `pnpm-workspace.yaml` catalog; Vitest is bundled with Vite+. Update them together with `vp migrate` and refresh the lockfile.
- Not managed by Dependabot either: `e2e/vinext/package.json`. Its E2E test installs vinext with npm outside the workspace, because the workspace replaces Vite with Vite+.

## Releases

- Merging to `main` does not publish or deploy anything; CI only checks.
- Pushing a `v<version>` tag publishes: `.github/workflows/publish.yml` checks that the tag matches `package.json` and is on `main`, runs all tests, publishes to npm with trusted publishing and provenance, and creates the GitHub release. The repository must be public, because npm does not accept provenance from a private one.
- Do not publish, push release tags, or change the repository visibility unless asked.
