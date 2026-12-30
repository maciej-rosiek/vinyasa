FROM node:24-slim AS build
WORKDIR /app
RUN npm install --global pnpm@10.34.7
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build && rm -rf node_modules apps/*/node_modules packages/*/node_modules
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter @vinyasa/server...

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production ADDRESS=0.0.0.0 DATA=/data
COPY --from=build --chown=node:node /app /app
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4800
CMD ["node", "apps/server/src/main.ts"]
