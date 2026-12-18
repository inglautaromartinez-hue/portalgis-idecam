FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.9.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
RUN pnpm --filter @portalgis/web install --frozen-lockfile
COPY apps/web apps/web
RUN pnpm --filter @portalgis/web build

FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/apps/web/dist ./dist
COPY apps/web/server.mjs ./
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
