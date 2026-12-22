FROM node:24-bookworm-slim AS native-build
# Native compilation fallback, excluded from the final images.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

FROM native-build AS dependencies
WORKDIR /app
ENV HUSKY=0 SCARF_ANALYTICS=false
COPY package.json package-lock.json .npmrc ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY shared/package.json shared/package.json
COPY scripts/prepare-hooks.ts scripts/prepare-hooks.ts
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
COPY . .
RUN npm run build

FROM native-build AS production-dependencies
WORKDIR /app
ENV HUSKY=0 SCARF_ANALYTICS=false
COPY package.json package-lock.json .npmrc ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY shared/package.json shared/package.json
COPY scripts/prepare-hooks.ts scripts/prepare-hooks.ts
RUN npm ci --no-audit --omit=dev --workspace @2stagram/backend --workspace @2stagram/shared --no-fund

FROM node:24-bookworm-slim AS backend
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
RUN apt-get update && apt-get install -y --no-install-recommends libimage-exiftool-perl && rm -rf /var/lib/apt/lists/*
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/backend ./backend
COPY --from=build --chown=node:node /app/shared/package.json ./shared/package.json
COPY --from=build --chown=node:node /app/shared/dist ./shared/dist
COPY --from=build --chown=node:node /app/scripts/db-backup.ts /app/scripts/db-restore.ts ./scripts/
RUN mkdir -p /app/db /app/media /app/backups && chown node:node /app/db /app/media /app/backups
USER node
EXPOSE 3000
CMD ["node", "backend/src/server.ts"]

FROM nginx:alpine AS frontend
COPY infra/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]

# Self-contained image for the local demonstration, served by one Node process.
FROM backend AS demo
ENV NODE_ENV=development DEMO_CONTAINER=1 DEMO_PORT=4173
COPY --from=build --chown=node:node /app/frontend/dist ./frontend/dist
COPY --from=build --chown=node:node /app/node_modules/@faker-js/faker ./node_modules/@faker-js/faker
COPY --from=build --chown=node:node /app/scripts/start.ts /app/scripts/demo-mail.ts /app/scripts/boite-demo.mjs ./scripts/
COPY --from=build --chown=node:node /app/package.json ./package.json
USER root
RUN mkdir -p /app/data && chown node:node /app/data
USER node
VOLUME ["/app/data"]
EXPOSE 4173
HEALTHCHECK --interval=10s --timeout=4s --start-period=15s --retries=3 CMD node -e "require('node:http').get({host:'127.0.0.1',port:process.env.DEMO_PORT,path:'/'},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
CMD ["node", "scripts/start.ts"]
