# Pujas.live: notes for AI assistants

Small hobby site (one maintainer, not actively monitored). Production is one
Digital Ocean droplet running `server/docker-compose.yml`. Keep changes small
and reversible.

## Layout

- `backend/`: Strapi 3.6.11 (Node 14, the last v3; see `backend/README.md`),
  GraphQL, admin panel, `lib/init` (rewrites roles and settings on every
  boot). Uploads are restricted to images in the S3 provider, because anyone
  can register and upload; keep `knex` pinned to 0.21.18 there.
- `frontend/`: Next 10, React 17, MUI v4
- `worker/`: Node 24. Bull jobs on Redis (YouTube live detection, recording
  refresh, error email). See `worker/README.md`; it has a backfill script.
- `shared/`: code used by all services
- `server/`: production compose, Caddy, deploy scripts, backups
- `docker/`, `docker-compose.yml`, `./task`: local dev

## Danger: pushing deploys production

A GitHub webhook redeploys production on **any push to any branch**. It runs
`git reset --hard origin/main`, then builds on the droplet and runs `up -d`.
So merging to `main` goes live within minutes, and a branch push redeploys
`main` unchanged. A failed build leaves the old containers running; a build
that succeeds but crashes at start takes the site down.

- Caddy also serves the deploy webhook (`/hooks/*`). If Caddy breaks, a
  reverting push cannot deploy and recovery needs SSH. Be extra careful with
  `server/caddy`.
- Never push or merge without the user asking. The user merges PRs.
- Production images are old-Docker friendly: use Debian **bullseye** based
  images, not bookworm (`redis:latest` already broke this host). Pin versions.
- A manual rollback (`docker tag <svc>:rollback <svc>:latest && docker-compose
  up -d --no-build <svc>`) is undone by the next push of **any** branch, because
  the webhook rebuilds `main`. Merge the revert PR to `main` promptly.
- Public logs: https://pujas.live/logs/deploy/ and /logs/worker/. After a
  merge, check the deploy log finished before judging the result.

## Running things

- Start dev: `docker compose up` (see README). Run commands in the containers:
  `docker compose exec -T worker /app/docker/run worker npx jest <files>`
  (same for `backend`, `frontend`, `shared`).
- `./task lint` and `./task pretty` run on the host and **silently pass without
  running anything** (they end in `exit 0`; the host cannot reach npm). Lint
  like CI instead, in a throwaway container:

  ```sh
  docker run --rm -v "$PWD":/app -v pujas_lint_nm:/app/node_modules -w /app \
    node:14-bullseye sh -c 'npm clean-install --silent >/dev/null 2>&1; \
    npx eslint --ext .js,.json,.yaml,.yml --fix . && echo ESLINT OK'
  docker volume rm pujas_lint_nm
  ```

- CI (`.github/workflows/tests.yml`) runs ESLint and jest for each service
  (Node 14, except the worker on Node 24). It does not run `next build`, `strapi build` or Docker builds.
- Production uses old docker-compose 1.x: no `logs --since`; use `--tail`.

- The worker is on Node 24 / npm 11, the rest on Node 14 / npm 6. npm 7+ links
  `../shared` without installing its dependencies, so the worker's Dockerfile,
  `docker/dev` and CI install `shared` separately. Don't bump `shared`'s
  dependencies casually: the frontend and backend use it too (a newer
  `slugify` already changed URLs).
- Never run `npm install`/`npm update` in `shared/` with npm 7+: it rewrites
  `shared/package-lock.json` to a format npm 6 cannot read, which breaks the CI
  job and builds for the services still on Node 14. Use `npm ci` there.
- Supply chain: `worker/.npmrc` and `shared/.npmrc` set `ignore-scripts=true`
  (explicit `npm run`/`start`/`test` still work) and `min-release-age=7` (npm
  11+ skips versions published in the last 7 days; npm 6 ignores it). For an
  urgent fix use `--min-release-age=0`. The backend (Strapi's upload plugin
  needs `sharp`'s install script, tests need `sqlite3`) and frontend are not
  covered yet; they get it with their upgrades.
- The worker image caps the V8 heap (`NODE_OPTIONS` in its Dockerfile) because
  the droplet has only 2 GB of RAM. See "Memory" in `worker/README.md`.

## Secrets

Never read, edit or print `.env` files, keys, or credentials. Ask the user to
run commands that need them. Do not put API keys in logs or URLs you share; the
worker log scrubs `key=...` but check anything new.

## Conventions

- Tests belong with each change; mutation-check new tests (break the code, see
  them fail).
- Tests for the worker's YouTube scraping use recorded fixtures in
  `worker/tests/fixtures`; they cannot detect YouTube changing again.
- Write down strategy and reasoning in docs near the code (for example
  `worker/README.md`), not only in PR descriptions.
- Report outcomes faithfully: say what was verified and what was not.
