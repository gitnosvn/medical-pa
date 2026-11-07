# syntax=docker/dockerfile:1
# Imágenes con versión exacta (ver docs/decisiones.md, DEC-003).
FROM node:24.22.2-alpine3.24 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# --- Dependencias -------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit

# --- Herramientas: migraciones, semilla ficticia e inicialización del almacén ---
FROM deps AS tools
COPY tsconfig.json drizzle.config.ts ./
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
RUN chown -R node:node /app
USER node
CMD ["node", "--version"]

# --- Compilación de producción -----------------------------------------------
FROM deps AS build
COPY . .
ENV BUILD_STANDALONE=1
RUN npm run build

# --- Ejecución (mínima, sin dependencias de desarrollo, usuario sin privilegios) --
FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
