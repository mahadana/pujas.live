# Debian bullseye on purpose: bookworm images fail on the production host's old
# Docker (see CLAUDE.md). Pinned by digest; bump deliberately. Same image as the
# worker.
FROM node:24-bullseye-slim@sha256:f7818cba7c85740e6f9dd31553636131d01e9992fb7d112b9b0893afd884d1d6
RUN mkdir -p /app/shared /app/frontend && \
    chown -R node:node /app
WORKDIR /app/frontend
USER node
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
EXPOSE 3000

COPY --chown=node:node shared/package*.json shared/.npmrc /app/shared/
COPY --chown=node:node frontend/package*.json frontend/.npmrc /app/frontend/
# npm 7+ links ../shared without installing its dependencies, so install both.
RUN (cd /app/shared && npm clean-install --silent --omit=dev) && \
    npm clean-install --silent --omit=dev

COPY --chown=node:node shared /app/shared
COPY --chown=node:node frontend /app/frontend

ARG BACKEND_URL
ARG HCAPTCHA_SITE_KEY
ARG PLAUSIBLE_DOMAIN_KEY
ARG PLAUSIBLE_URL
ARG S3_BUCKET
ARG S3_ENDPOINT
ARG SITE_NAME

RUN NEXT_PUBLIC_BACKEND_URL=$BACKEND_URL \
    NEXT_PUBLIC_HCAPTCHA_SITE_KEY=$HCAPTCHA_SITE_KEY \
    NEXT_PUBLIC_PLAUSIBLE_DOMAIN_KEY=$PLAUSIBLE_DOMAIN_KEY \
    NEXT_PUBLIC_PLAUSIBLE_URL=$PLAUSIBLE_URL \
    NEXT_PUBLIC_S3_BUCKET=$S3_BUCKET \
    NEXT_PUBLIC_S3_ENDPOINT=$S3_ENDPOINT \
    NEXT_PUBLIC_SITE_NAME=$SITE_NAME \
    npm run build && \
    rm -rf .next/cache

# Cap the V8 heap of the running server. Node 24 otherwise lets the heap grow to
# fill the host's RAM, and the production droplet has only 2 GB in total (see
# "Memory" in worker/README.md). Set after the build so it does not limit it.
ENV NODE_OPTIONS=--max-old-space-size=256

CMD ["npm", "start"]
