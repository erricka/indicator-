# syntax=docker/dockerfile:1
# KHCOLO Atten API (Laravel). One image runs the API (php-fpm) and the
# scheduler (and a queue worker if one is added); CONTAINER_ROLE picks which.
# Build context: smart-attendance/backend, plus this folder as the named
# context "infra" (docker compose passes it; with plain docker build add
# --build-context infra=infrastructure/docker).

FROM composer:2 AS vendor
WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-interaction --no-progress --no-scripts --prefer-dist --ignore-platform-reqs
COPY . .
RUN composer dump-autoload --no-dev --optimize --classmap-authoritative --no-scripts

FROM php:8.3-fpm-alpine
# phpredis from PECL, pinned for reproducible builds.
ARG PHPREDIS_VERSION=6.3.0
RUN apk add --no-cache icu-libs libpq libzip libpng libjpeg-turbo libwebp freetype fcgi su-exec \
 && apk add --no-cache --virtual .build-deps $PHPIZE_DEPS icu-dev postgresql-dev libzip-dev libpng-dev \
      libjpeg-turbo-dev libwebp-dev freetype-dev linux-headers \
 && docker-php-ext-configure gd --with-jpeg --with-webp --with-freetype \
 && docker-php-ext-install -j"$(nproc)" pdo_pgsql pgsql intl gd zip exif bcmath pcntl opcache \
 && curl -fsSL -o /tmp/redis.tgz "https://pecl.php.net/get/redis-${PHPREDIS_VERSION}.tgz" \
 && pecl install /tmp/redis.tgz && docker-php-ext-enable redis \
 && apk del .build-deps \
 && rm -rf /tmp/pear /tmp/redis.tgz

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
COPY --from=infra php.ini /usr/local/etc/php/conf.d/zz-khcolo.ini
WORKDIR /var/www/html
COPY --chown=www-data:www-data . .
COPY --chown=www-data:www-data --from=vendor /app/vendor ./vendor
RUN php artisan package:discover --ansi \
 && mkdir -p storage/jwt storage/app/public storage/app/private storage/framework/cache storage/framework/views storage/logs \
 && chown -R www-data:www-data storage bootstrap/cache

COPY --from=infra --chmod=0755 entrypoint.sh /usr/local/bin/khcolo-entrypoint
# php-fpm answers FastCGI pings for the health check.
RUN sed -i 's/^;ping.path = .*/ping.path = \/fpm-ping/' /usr/local/etc/php-fpm.d/www.conf
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD [ "$CONTAINER_ROLE" != "api" ] || \
  SCRIPT_NAME=/fpm-ping SCRIPT_FILENAME=/fpm-ping REQUEST_METHOD=GET cgi-fcgi -bind -connect 127.0.0.1:9000 >/dev/null || exit 1

ENV CONTAINER_ROLE=api
EXPOSE 9000
ENTRYPOINT ["khcolo-entrypoint"]
CMD ["php-fpm"]
