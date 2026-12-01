# syntax=docker/dockerfile:1
# KHCOLO Atten HR web app, served by nginx. nginx also forwards /api and the
# JWKS endpoint to the API container (php-fpm), so the browser talks to one
# origin. Build context: smart-attendance/web, plus this folder as "infra".

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Same origin as the API by default; set VITE_API_BASE to use another host.
ARG VITE_API_BASE=/api/v1
ENV VITE_API_BASE=$VITE_API_BASE
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=infra nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1
