# Debian bullseye on purpose: bookworm images fail on the production host's old
# Docker (see CLAUDE.md). Pinned by digest; bump deliberately.
ARG NODE_IMAGE=node:24-bullseye-slim@sha256:f7818cba7c85740e6f9dd31553636131d01e9992fb7d112b9b0893afd884d1d6

# Build stage: installs everything (including babel) and compiles src to build/.
FROM ${NODE_IMAGE} AS build
RUN mkdir -p /app/shared /app/worker && \
    chown -R node:node /app
WORKDIR /app/worker
USER node

COPY --chown=node:node shared/package*.json shared/.npmrc /app/shared/
COPY --chown=node:node worker/package*.json worker/.npmrc /app/worker/
# npm 7+ links ../shared without installing its dependencies, so install both.
RUN (cd /app/shared && npm clean-install --silent) && \
    npm clean-install --silent

COPY --chown=node:node shared /app/shared
COPY --chown=node:node worker /app/worker
RUN npm run build

# Runtime stage: production dependencies and the compiled code only, so the
# build tooling (babel, nodemon, jest) is not shipped.
FROM ${NODE_IMAGE}
RUN mkdir -p /app/shared /app/worker && \
    chown -R node:node /app
WORKDIR /app/worker
USER node
ENV NODE_ENV=production
# Cap the V8 heap. Node 24 otherwise lets the heap grow to fill the host's RAM
# (about 540 MB while parsing YouTube's 1.3 MB pages, measured), and the
# production droplet has 2 GB total. With the cap the same workload peaks at
# about 350 MB, lower than the old Node 14 worker (about 440 MB). See
# "Memory" in worker/README.md.
ENV NODE_OPTIONS=--max-old-space-size=192

COPY --chown=node:node shared/package*.json shared/.npmrc /app/shared/
COPY --chown=node:node worker/package*.json worker/.npmrc /app/worker/
RUN (cd /app/shared && npm clean-install --silent --omit=dev) && \
    npm clean-install --silent --omit=dev

COPY --chown=node:node shared /app/shared
COPY --from=build --chown=node:node /app/worker/build /app/worker/build

CMD ["npm", "start"]
