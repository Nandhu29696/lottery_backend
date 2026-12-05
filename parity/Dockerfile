# Tracker B0 step 2: the unchanged PHP customer API (chakra/admin) on PHP 7.2 + Apache,
# for scripts/parity-replay.ts. The PHP folder is COPIED into the image; the files on
# disk are never changed. Only the image's copy gets three additions (see README.md):
# database settings read from the environment, the base URL, and a hook that sets the
# same session time zone and sql_mode as Node.
FROM php:7.2-apache

RUN docker-php-ext-install mysqli \
 && a2enmod rewrite \
 && sed -ri 's#AllowOverride None#AllowOverride All#g' /etc/apache2/apache2.conf \
 && printf 'date.timezone = ${PHP_TIMEZONE}\ndisplay_errors = Off\nlog_errors = On\nerror_log = /dev/stderr\n' \
      > /usr/local/etc/php/conf.d/parity.ini

ENV PHP_TIMEZONE=Asia/Kolkata \
    PHP_BASE_URL=http://localhost:8080/chakra/admin/ \
    DB_TIMEZONE=+05:30 \
    DB_SQL_MODE=NO_ENGINE_SUBSTITUTION

# the PHP code as it is (build context "chakra" = _public_html chakrayudra/chakra)
COPY --from=chakra admin /var/www/html/chakra/admin

ARG APP=/var/www/html/chakra/admin/application
COPY database.php ${APP}/config/database.php
COPY ParitySession.php ${APP}/hooks/ParitySession.php
RUN set -e \
 && sed -ri "s#^\\\$config\['base_url'\].*#\$config['base_url'] = getenv('PHP_BASE_URL');#" ${APP}/config/config.php \
 && grep -q "getenv('PHP_BASE_URL')" ${APP}/config/config.php \
 && printf "\n\$hook['post_controller_constructor'][] = array('class' => 'ParitySession', 'function' => 'apply', 'filename' => 'ParitySession.php', 'filepath' => 'hooks');\n" \
      >> ${APP}/config/hooks.php \
 && php -l ${APP}/config/config.php && php -l ${APP}/config/hooks.php && php -l ${APP}/config/database.php
