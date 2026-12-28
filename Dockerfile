FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS web-builder
WORKDIR /src
RUN npm install --global pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY contracts/package.json contracts/package.json
COPY fixtures/package.json fixtures/package.json
COPY web/package.json web/package.json
RUN pnpm install --frozen-lockfile --filter @tgwrapped/web...
COPY scripts/prepare-ocr-assets.mjs scripts/ocr-assets-manifest.json scripts/
RUN node scripts/prepare-ocr-assets.mjs
COPY contracts contracts
COPY web web
RUN pnpm --filter @tgwrapped/web build

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=web-builder /src/web/dist /srv/www
COPY docs/spikes/s1.html /srv/www/s1.html
RUN caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
