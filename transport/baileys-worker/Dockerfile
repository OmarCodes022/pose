# Baileys worker (SPEC.md section 9, section 15 Phase 4): one long-lived
# Fargate task per tenant. Multi-stage so the final image carries only
# production dependencies and compiled JS, never the TypeScript source
# or dev tooling.

FROM node:20-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist

# main() itself is gated on this (index.ts) - never started by a bare
# `node dist/index.js` without it, so a local `docker run` without the
# full env still fails fast on requireEnv() rather than half-starting.
ENV RUN_BAILEYS_WORKER=true

CMD ["node", "dist/index.js"]
