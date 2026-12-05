# Parity run — PHP and Node on the same local data (tracker B0)

Compares the installed customer app's calls on the old PHP API and on Node, both reading the **local copy** of the database named in `backend-node/.env.e2e`. Staging and production are never used. The PHP code on disk is never changed: Docker copies it into an image, and only that copy gets the changes listed at the end.

## Once

1. Fill in `backend-node/.env.e2e` (copy `.env.e2e.example`); `DB_HOST` must be `localhost` or `127.0.0.1`.
2. Prepare the local copy (import of the dump + API migrations): `npm run test:local` (also runs the API tests on it).
3. The MySQL account in `.env.e2e` must accept connections from Docker. Docker Desktop connects from the host's Docker network, not from `localhost`; if PHP reports "Access denied" or "Host … is not allowed", allow that account from the Docker network in your local MySQL.
4. Start Docker Desktop.

## Each run (from `backend-node`)

```sh
# 1. PHP 7.2 on http://localhost:8080 (first build downloads php:7.2-apache)
docker compose -f parity/docker-compose.yml up --build -d

# 2. Node on http://localhost:4000, on the same local copy (separate terminal)
npm run parity:node

# 3. compare; writes docs/PARITY_REPORT.md
npm run parity -- --php http://localhost:8080 --node http://localhost:4000 --url-map http://localhost:8080/chakra/admin/uploads=http://localhost:4000/uploads

# 4. stop PHP
docker compose -f parity/docker-compose.yml down
```

`--url-map` rewrites the PHP links (which point to the PHP container) to Node's upload address before comparing. Use the `UPLOAD_PUBLIC_BASE_URL` that Node actually serves.

## What the image changes in its copy of the PHP code

| File (in the image only) | Change | Why |
| --- | --- | --- |
| `application/config/database.php` | Connection read from the environment (`.env.e2e`); other settings as in the original | Point PHP at the local copy; the original's live credentials are not copied |
| `application/config/config.php` | `base_url` from `PHP_BASE_URL` (default `http://localhost:8080/chakra/admin/`) | Links point to the container, not the live site |
| `application/config/hooks.php` + `hooks/ParitySession.php` | Sets the session `time_zone` and `sql_mode` to Node's (`DB_TIMEZONE`, `DB_SQL_MODE`) | Both read the data the same way |
| PHP settings | `date.timezone = Asia/Kolkata` (`PHP_TIMEZONE`) | The old code sets India time only in two functions. **To confirm:** the live server's PHP time zone |

## After the run

Every difference in `docs/PARITY_REPORT.md` is either fixed in Node or explained in `docs/PHP_VS_NODE_CHANGES.md`. Then the owner signs off the report (CUTOVER_PLAN.md gate G5).
