# Build context is the monorepo root so `npm ci` uses the single root lockfile.
FROM node:26-alpine3.25 AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
RUN npm ci --workspace=frontend --include-workspace-root=false --no-audit --no-fund

COPY frontend ./frontend/
ARG VITE_API_BASE_URL=""
ARG VITE_SHOW_DEMO_ACCOUNTS="false"
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
ENV VITE_SHOW_DEMO_ACCOUNTS=${VITE_SHOW_DEMO_ACCOUNTS}
RUN npm --workspace=frontend run build

FROM nginx:1.27-alpine AS runner
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/frontend/dist /usr/share/nginx/html
# Run Nginx as the unprivileged `nginx` user (UID 101) on port 8080 using the
# already-pinned official Alpine image (no root worker/master or extra image pull).
RUN sed -i 's,/var/run/nginx.pid,/tmp/nginx.pid,' /etc/nginx/nginx.conf \
  && sed -i 's,/run/nginx.pid,/tmp/nginx.pid,' /etc/nginx/nginx.conf \
  && sed -i '/^user /d' /etc/nginx/nginx.conf \
  && chown -R nginx:nginx /var/cache/nginx /var/log/nginx /etc/nginx/conf.d /usr/share/nginx/html
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ > /dev/null || exit 1
CMD ["nginx", "-g", "daemon off;"]
