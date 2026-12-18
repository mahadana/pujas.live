FROM node:14.21.3-bullseye@sha256:c0bff0d29a742f40650d5f0305dd581351c10954e6cb6676fc96f47590b9666e
RUN mkdir -p /app/shared /app/backend/public/uploads \
    /app/backend/providers/strapi-provider-upload-s3 && \
    chown -R node:node /app
WORKDIR /app/backend
USER node
ENV NODE_ENV=production
EXPOSE 1337

COPY --chown=node:node shared/package*.json /app/shared/
COPY --chown=node:node backend/package*.json /app/backend/
COPY --chown=node:node backend/providers/strapi-provider-upload-s3/package*.json \
                       /app/backend/providers/strapi-provider-upload-s3/
RUN npm clean-install --silent --production

COPY --chown=node:node shared /app/shared
COPY --chown=node:node backend /app/backend
RUN npm run build

CMD ["npm", "start"]
