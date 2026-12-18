# Backend (Strapi 3)

Strapi 3.6.11 (the last v3 release; end of life), GraphQL, Postgres. It must
stay on **Node 14**: `strapi@3.6.11` declares `node <=14`. The image is
`node:14.21.3-bullseye`, pinned by digest (see "Base image" below).

## Uploads: images only, checked by content

Anyone can register (`allow_register` in `lib/init/setting.js`) and registered
users may upload (`upload.upload` in `lib/init/permission.js`), including
through GraphQL, which does not go through the REST route policies. Strapi 3
has an unfixed "dangerous file upload" advisory and will never get a fix. The
bucket is public, so an HTML or SVG file in it would be served from our own
storage domain.

So the check lives in the one place every upload passes through, the storage
provider `providers/strapi-provider-upload-s3/lib/index.js`:

- The type is read from the first bytes of the file (`detect-image.js`):
  JPEG, PNG, GIF and WebP only. Name and client-supplied mime type are not
  trusted. SVG, HTML, PDF, HEIC and everything else are rejected before
  anything is sent to S3.
- The extension must match the detected type (a PNG named `photo.jpg` is
  rejected). The stored `ContentType` comes from the detected type, and
  `ACL`/`ContentType` cannot be overridden by `customParams`.
- `maxFileSize` in `config/middleware.js` is 10 MB. Uploads are buffered in
  memory on a 2 GB server, so keep it small.

- `file.path` (a client-supplied folder name) must be plain `a/b` folder names;
  `../` and similar are rejected for upload and delete.
- Replacing a file (`POST /upload?id=<id>`) is admin-only. Strapi 3 has no
  ownership check, and replace deletes the old objects from storage, so any
  registered user could otherwise break another user's image. The route is
  overridden in `extensions/upload/config/routes.json` with the policy
  `config/policies/noReplaceUpload.js`. Deleting (`DELETE /files/:id`) needs
  the `upload.destroy` permission, which `lib/init/permission.js` does not
  grant to registered users; keep it that way.

Rejected uploads surface as a generic HTTP 500 from Strapi. Nothing is stored.
Tests: `tests/upload-provider.test.js`. Local dev uses Strapi's local provider
unless the `S3_*` variables are set, so the S3 provider is not exercised by
default in dev.

### Known gaps

- The 10 MB limit applies to REST uploads. GraphQL uploads (`mutation upload`)
  go through `graphql-upload`, which has no size limit here and buffers the
  file before the provider rejects it. A registered user could use that to
  spend memory on the 2 GB server (a denial of service, not a content problem).
  A Caddy `request_body { max_size }` on the API host would close it; Caddy
  changes need their own careful PR (it is also the deploy webhook).
- If `S3_ACCESS_KEY_ID` or `S3_SECRET_ACCESS_KEY` is empty, `config/plugins.js`
  silently falls back to Strapi's local provider, which has none of these
  checks. `server/docker-compose.yml` only fails when the variables are
  *unset*, not when they are empty.
- Only the file header is checked, so an image header followed by arbitrary
  bytes is accepted. It is stored and served as an image (correct
  `Content-Type`), which browsers do not execute.

If you ever need more types (for example PDFs), add them to `detect-image.js`
deliberately and serve them with `Content-Disposition: attachment`; never allow
SVG or HTML.

## knex must be 0.21.18

`strapi-connector-bookshelf@3.6.11` has `knex@0.21.18` as a **peer**
dependency, and `backend/package.json` must pin exactly that. A newer top-level
`knex` is picked up by the connector and breaks it. (The worker has its own,
newer knex; it is a separate service.)

## `@babel/core` and `semver` are listed on purpose

The admin panel is compiled during `docker build` with
`npm clean-install --production`. npm 6 hoists `@babel/core` and `semver` only
as dev dependencies (via jest), so a production install had neither at the top
level and `strapi build` failed. Both are direct dependencies so they stay in
the production tree. Dev (`npm install`) hides this problem, so after any
Strapi or lockfile change, build the real image:
`docker build -f backend/Dockerfile .` from the repo root.

## Upgrading Strapi

There are no official migration guides after 3.4.x. Bump every `strapi*`
package to the same exact version, regenerate the lockfile with **npm 6**
(Node 14; the lockfile must stay `lockfileVersion: 1`; npm 6 ignores
`min-release-age`, so pass `--before=<date 7 days ago>` to
`npm install --package-lock-only --ignore-scripts`), and rehearse on a copy
of production data (the 3.6.11 upgrade PR has the checklist that was used). A Strapi 3.6
database may not boot on 3.4 code, so a rollback means restoring the database
backup as well as the old image (`server/backup/restore.sh`).

## Base image

Before 3.6.11 the backend built `FROM node:14`, which is Debian 10 (buster).
It now uses bullseye like the other services. Do not use bookworm images: they
fail on the production host (see `CLAUDE.md`).
