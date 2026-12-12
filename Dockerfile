# syntax=docker/dockerfile:1.7

# Stage 1: Install production dependencies only (reproducible via package-lock.json)
FROM node:22.24.0-alpine3.25 AS deps

WORKDIR /app

COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Stage 2: Minimal non-root runtime image
FROM node:22.24.0-alpine3.25 AS runtime

ARG APP_VERSION=1.0.0
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    PORT=3000 \
    WORKER_PORT=3001

LABEL org.opencontainers.image.title="data-processing-service" \
      org.opencontainers.image.description="ST2DCE DevOps data-processing API and queue consumer" \
      org.opencontainers.image.version="${APP_VERSION}"

WORKDIR /app

# Remove bundled package managers (npm/corepack/yarn) not needed at runtime
# Eliminates base-image npm/tar/pacote CVEs and minimizes runtime attack surface
RUN rm -rf /usr/local/lib/node_modules \
           /usr/local/bin/npm \
           /usr/local/bin/npx \
           /usr/local/bin/corepack \
           /opt/yarn* \
           /usr/local/bin/yarn \
           /usr/local/bin/yarnpkg

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node app/package.json ./package.json
COPY --chown=node:node app/src ./src

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health/live').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "src/server.js"]
