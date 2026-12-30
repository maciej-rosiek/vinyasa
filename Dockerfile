FROM --platform=$BUILDPLATFORM oven/bun:1.5.0-slim AS build
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile && bun run build && rm -rf node_modules apps/*/node_modules packages/*/node_modules
RUN bun install --frozen-lockfile --production --ignore-scripts --filter @vinyasa/server
RUN mkdir /data

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV NODE_ENV=production ADDRESS=0.0.0.0 DATA=/data
COPY --from=build --chown=bun:bun /app /app
COPY --from=build --chown=bun:bun /data /data
USER bun
VOLUME /data
EXPOSE 4800
CMD ["bun", "apps/server/src/main.ts"]
