# [Pujas.live](https://pujas.live/)

## Quick Start

Install [Docker](https://docs.docker.com/get-docker/) and
[docker-compose](https://docs.docker.com/compose/install/). Then:

```sh
git clone https://github.com/mahadana/pujas.live.git
cd pujas.live
touch .env
docker-compose up
```

After Docker finishes, browse to:

- Frontend: http://localhost:3000/
- Backend: http://localhost:1337/admin/

The default credentials (for both):

- Email: `admin@pujas.live`
- Password: `Password1`

## Task Helper

```
Usage: ./task <service> [command...]

  Bash shell                        ./task <service>
  Strapi console                    ./task backend console
  PostgreSQL console                ./task postgres console
  Redis console                     ./task redis console
  Mail console                      ./task mail console

  Run all tests                     ./task test
  Run <service> tests               ./task <service> test
  Watch <service> tests             ./task <service> watch

  Run npm install in node services  ./task install
  Apply auto-formatting (prettier)  ./task pretty
  Run linter (eslint)               ./task lint
  Add fake data                     ./task fake
  (Re)build Strapi admin            ./task build-admin
  Reset database                    ./task reset-db
  Clean containers, cache, etc...   ./task clean
```

## Development Notes

- Node, npm and test commands run inside the containers, so use `./task`
  (for example `./task backend install`, `./task test`) rather than running
  them on the host.
- The dev containers use `node:14-bullseye`, which also works on Apple Silicon.
  Production is built from the Dockerfiles in `backend/`, `frontend/` and
  `worker/`, which still use `node:14`.
- `docker/dev` installs node modules on start when
  `node_modules/.install-complete` is missing, and writes that marker only
  after a successful install. If you run `./task install` by hand and it fails,
  rerun it before restarting, since a leftover marker makes the next start skip
  the install.
- To reset a broken install, run `docker-compose down`, remove the
  `*_nm` and `*_snm` volumes (see `docker volume ls`), then
  `docker-compose up`.

## Captchas, YouTube

For how the worker finds livestreams, and how it keeps YouTube requests (and
bandwidth) reasonable, see [worker/README.md](worker/README.md).

A few additional steps are required to work with captchas and YouTube when
developing locally.

1.  Create an account with [hCaptcha](https://www.hcaptcha.com/).

2.  Create an API Key with YouTube API v3 access under
    [Google Developer Console](https://console.developers.google.com/).

3.  Copy `.env.example` to `.env`. Edit as needed using the credentials created
    in steps 1-2.

4.  Edit `/etc/hosts` (or the equivalent):

    ```
    127.0.0.1 pujas.test
    ```

5.  Restart Docker processes:

    ```sh
    docker-compose restart
    ```

6.  Finally, use the following URLs when browsing:

    - Frontend: http://pujas.test:3000/
    - Backend: http://pujas.test:1337/admin/
