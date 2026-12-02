#!/bin/sh
# Starts the single-container KHCOLO Atten: php-fpm (API), the scheduler
# (reminders, leave renewal, holiday import) and nginx in front, on $PORT.
# Runs after khcolo-entrypoint has migrated the databases and prepared the keys.
set -eu
sed -i "s/listen 10000;/listen ${PORT:-10000};/" /etc/nginx/http.d/default.conf
mkdir -p /run/nginx
php-fpm -D
su-exec www-data php artisan schedule:work &
exec nginx -g 'daemon off;'
