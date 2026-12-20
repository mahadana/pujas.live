# Frontend

Next.js 16 (Pages Router, built with webpack), React 18, Material-UI v4,
Apollo Client 3. Runs on Node 24 in production and dev. See `CLAUDE.md` for how
the repo deploys.

## Things that look odd, and why

- **`legacy-peer-deps=true` (`.npmrc`).** MUI v4 (`@material-ui/core`, `lab`,
  `icons`), `notistack` 1 and `material-ui-popup-state` 1 declare React 17 as
  their peer dependency. They run on React 18, but npm refuses to install them
  together without the flag. The flag also hides real conflicts, so after
  changing dependencies read `npm ls` and the browser console.
- **React is stuck on 18.** MUI v4 does not work on React 19. Next 16 prints
  "React 18 support is deprecated and will be removed in Next.js 17": the next
  Next major needs a MUI v5+ migration first (a big job: every component and
  `makeStyles`). Plan for it before Next 17 becomes the only supported line.
- **MUI is pinned to 4.11.x / lab alpha.57.** Newer 4.12 only adds deprecation
  warnings to the console, which hides real problems.
- **`next dev`/`next build` use `--webpack`**, not Turbopack (the Next 16
  default): webpack is what this site was developed with, and `../shared` lives
  outside the project directory.
- **SWC, no Babel.** There is no `.babelrc`: any Babel config makes Next drop
  SWC. Jest uses `next/jest` (SWC) too.
- **`experimental.cpus: 2`** keeps `next build` under about 550 MB. Without it
  the build starts one worker per CPU and was killed at a 700 MB limit on a
  9-CPU machine. The droplet has 2 GB of RAM in total.
- **`agentRules: false`**: Next 16 otherwise writes an `AGENTS.md` into the
  project on every `next dev`.
- **`images.unoptimized`**: the site does not use `next/image`. Caddy also
  blocks `/_next/image` (see `server/caddy`), because old Next versions had
  remote code execution flaws in it. Keep both.
- **Links** (`components/Link.js`): `next/link` renders its own `<a>` since
  Next 13, so it is the MUI component's root. MUI v4 checks its `href` prop is a
  string but we pass `{ pathname, query }`, so the Next props go to MUI under
  other names and `NextLinkAdapter` turns them back. `role` is cleared because
  MUI gives every non-`a` root `role="button"`.
- **`components/ClientReactPlayer.js`**: react-player 2.16 renders nothing on
  the server but a `<Suspense>` in the browser. React 18 treats that as a
  hydration mismatch and throws away the server HTML of the whole page. Render
  players on the client only.
- **`getApolloClient()`** (`lib/apollo.js`): a new client for every server call
  (static generation), one shared client in the browser. `pages/_app.js` puts it
  in `ApolloProvider`; components outside React's tree (`UserProvider`, the
  image upload field) call it directly.
- **`apollo-upload-client` 18 is ESM-only** and only exposes
  `apollo-upload-client/createUploadLink.mjs`. Jest cannot load it, so tests
  mock it.

## Console noise in `next dev`

Two warnings are expected and come from inside MUI v4 on React 18.3, not from
our code: `findDOMNode is deprecated` and ``The `css` function is deprecated``.
They do not appear in production builds. Anything else in the console (above
all "Hydration failed") is a real problem: server and browser rendered
different output, and React 18 throws the server HTML away.

## Upgrading

Install with npm 11 (Node 24) so `.npmrc`'s `min-release-age=7` applies, and
generate the lockfile from a clean state, or npm keeps already-installed
versions:

```sh
docker run --rm -v "$PWD":/app -w /app/frontend node:24-bullseye-slim sh -c \
  'rm -rf node_modules package-lock.json && npm install --package-lock-only'
```

(Never run `npm install` in `shared/`; see `CLAUDE.md`.) Then run the jest
tests, build the production image the way the droplet does
(`DOCKER_BUILDKIT=0 docker build -f frontend/Dockerfile .`) and load every page
in a browser with the console open. The CI `frontend-image` job builds the image
under a 900 MB memory limit and fetches pages.
