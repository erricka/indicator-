# syntax=docker/dockerfile:1
# KHCOLO Atten in ONE container, for hosts that run a single service per app
# (Render web services): nginx serves the HR web app, the phone app's browser version
# (/app) and profile photos and passes
# /api to php-fpm, and the scheduler runs alongside. Build context: the repository
# root (smart-attendance/). The Docker Compose set-up in ../docker runs the same
# parts as separate containers instead.

FROM node:22-alpine AS web
WORKDIR /app
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ .
ENV VITE_API_BASE=/api/v1
RUN npm run build

# The phone app's browser version, served at /app on the same address as the API, so
# testers can try it on any phone before installing the real app. Debian, not Alpine:
# some of the app's build tools ship no musl binaries.
FROM node:22-bookworm-slim AS phone
WORKDIR /app
COPY mobile/package.json mobile/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY mobile/ .
RUN EXPO_BASE_URL=/app EXPO_PUBLIC_API_URL=/api/v1 CI=1 npx expo export --platform web --output-dir dist
COPY infrastructure/render/phone-web-app.sh /usr/local/bin/phone-web-app
RUN sh /usr/local/bin/phone-web-app dist assets/images/icon.png
# The installed Android app's code, as an update it downloads by itself on start-up:
# every deploy ships the current app without anyone reinstalling (see AppUpdateController).
COPY infrastructure/render/phone-app.env infrastructure/render/app-update.mjs /tmp/release/
RUN set -a && . /tmp/release/phone-app.env && set +a \
 && CI=1 npx expo export --platform android --output-dir /tmp/release/android \
 && npx expo config --type public --json > /tmp/release/config.json \
 && runtime=$(node -p "require('/tmp/release/config.json').runtimeVersion") \
 && mkdir -p /updates && mv /tmp/release/android "/updates/$runtime" \
 && node /tmp/release/app-update.mjs "/updates/$runtime" /tmp/release/config.json

FROM composer:2 AS vendor
WORKDIR /app
COPY backend/composer.json backend/composer.lock ./
RUN composer install --no-dev --no-interaction --no-progress --no-scripts --prefer-dist --ignore-platform-reqs
COPY backend/ .
RUN composer dump-autoload --no-dev --optimize --classmap-authoritative --no-scripts

FROM php:8.3-fpm-alpine
ARG PHPREDIS_VERSION=6.3.0
RUN apk add --no-cache icu-libs libpq libzip libpng libjpeg-turbo libwebp freetype fcgi su-exec nginx \
 && apk add --no-cache --virtual .build-deps $PHPIZE_DEPS icu-dev postgresql-dev libzip-dev libpng-dev \
      libjpeg-turbo-dev libwebp-dev freetype-dev linux-headers \
 && docker-php-ext-configure gd --with-jpeg --with-webp --with-freetype \
 && docker-php-ext-install -j"$(nproc)" pdo_pgsql pgsql intl gd zip exif bcmath pcntl opcache \
 && curl -fsSL -o /tmp/redis.tgz "https://pecl.php.net/get/redis-${PHPREDIS_VERSION}.tgz" \
 && pecl install /tmp/redis.tgz && docker-php-ext-enable redis \
 && apk del .build-deps \
 && rm -rf /tmp/pear /tmp/redis.tgz

COPY infrastructure/docker/php.ini /usr/local/etc/php/conf.d/zz-khcolo.ini
# Only nginx in this container talks to php-fpm: keep it off the host's private network.
RUN printf '[www]\nlisten = 127.0.0.1:9000\n' > /usr/local/etc/php-fpm.d/zzz-khcolo.conf && php-fpm -t
WORKDIR /var/www/html
COPY --chown=www-data:www-data backend/ .
COPY --chown=www-data:www-data --from=vendor /app/vendor ./vendor
RUN php artisan package:discover --ansi \
 && mkdir -p storage/jwt storage/app/public storage/app/private storage/framework/cache storage/framework/views storage/logs \
 && chown -R www-data:www-data storage bootstrap/cache

COPY --from=web /app/dist /usr/share/khcolo-web
COPY --from=phone /app/dist /usr/share/khcolo-web/app
COPY --from=phone /updates /var/www/html/public/updates
COPY infrastructure/render/nginx.conf /etc/nginx/http.d/default.conf
COPY --chmod=0755 infrastructure/docker/entrypoint.sh /usr/local/bin/khcolo-entrypoint
COPY --chmod=0755 infrastructure/render/serve.sh /usr/local/bin/khcolo-serve

# Render sends traffic to $PORT (10000 unless set).
ENV CONTAINER_ROLE=api PORT=10000
EXPOSE 10000
ENTRYPOINT ["khcolo-entrypoint"]
CMD ["khcolo-serve"]
