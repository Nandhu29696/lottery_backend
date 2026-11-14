# Logging

All logs are JSON lines (one object per line), written by [pino](https://getpino.io) to rotating files in `LOG_DIR` and, optionally, to the console.

## Channels

| Channel | File | What is written | Source |
| --- | --- | --- | --- |
| `app` | `app.<date>.<n>.log` | Startup, shutdown, configuration summary, unhandled errors, rejected requests (debug) | `logger` from `src/logging/logger.ts` |
| `http` | `http.<date>.<n>.log` | One line per API request: method, URL, route, IP, selected headers, query, body, uploaded-file metadata, status, duration, caller; optional response body | `src/middleware/request-logger.ts` |
| `sql` | `sql.<date>.<n>.log` | Every SQL query: SQL text, bindings, duration, row count, transaction id; slow queries (`warn`); failed queries (`error`); Knex warnings | `src/db/knex.ts` |
| `activity` | `activity.<date>.<n>.log` | Business and audit events: logins, purchases, deposits, withdrawals, results, admin changes, jobs | `logActivity()` from `src/logging/activity.ts` |
| `job` | `job.<date>.<n>.log` | Scheduled jobs (draw generation, earnings reset) | `loggers.job` |
| — | `error.<date>.<n>.log` | Copy of every `error`/`fatal` line from all channels | automatic |

Files rotate daily (or hourly) and when they exceed `LOG_ROTATE_MAX_SIZE`. `LOG_RETENTION_FILES` rotated files are kept per channel.

## Tracing one request

Every line written while a request is handled carries the same `requestId` (taken from an incoming `X-Request-Id` header or generated). It is returned to the client in the `X-Request-Id` response header and inside error bodies. To follow a request across HTTP, SQL and activity logs:

```bash
grep '"requestId":"<id>"' logs/*.log
```

Once authentication is added, the auth middleware calls `setActor(type, id)`; from then on every line also carries `actorType` / `actorId`.

## Usage in code

```ts
import { logger, loggers } from '../logging/logger.js';
import { logActivity } from '../logging/activity.js';

logger.info({ port }, 'listening');                 // app channel
loggers.job.info({ created: 21 }, 'kubera draws');  // job channel

logActivity({
  action: 'wallet.deposit.accept',
  actor: { type: 'admin', id: 1 },
  entity: { type: 'recharge_request', id: 41 },
  details: { amount: '500.00', userId: 13 },
});

logActivity({ action: 'auth.otp.verify', status: 'failure', message: 'wrong OTP', details: { attempts: 3 } });
```

SQL logging needs no code: every query made through `db` (query builder, `db.raw`, transactions) is logged automatically.

## Sensitive data

- Fields named `password`, `otp`, `token`, `authorization`, `cookie`, `account_no`/`accountNo`, `ifsc_code`/`codeIFSC`, `upi_address`/`addressUPI`, `upi_id`, `transactionId`, `payment_proof` (and similar) are replaced with `[REDACTED]` in request bodies, query strings, response bodies and activity details.
- Mobile numbers and e-mails are partly masked (`******3210`).
- SQL bindings are fully redacted when the statement touches password, OTP, token, account, IFSC or UPI columns.
- Only selected request headers are logged; `Authorization` and `Cookie` never are.

## Configuration (`.env`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `LOG_LEVEL` | `info` | Console level |
| `LOG_FILE_LEVEL` | `debug` | File level (`debug` includes every successful SQL query) |
| `LOG_DIR` | `./logs` | Folder for log files |
| `LOG_TO_CONSOLE` / `LOG_TO_FILE` | `true` | Enable each output |
| `LOG_PRETTY` | `false` | Coloured human-readable console |
| `LOG_ROTATE_FREQUENCY` | `daily` | `daily` or `hourly` |
| `LOG_ROTATE_MAX_SIZE` | `50m` | Rotate when a file reaches this size |
| `LOG_RETENTION_FILES` | `30` | Rotated files kept per channel |
| `LOG_HTTP_ENABLED` | `true` | Request logging on/off |
| `LOG_HTTP_BODY` | `true` | Log request bodies |
| `LOG_HTTP_RESPONSE_BODY` | `false` | Log response bodies (verbose) |
| `LOG_HTTP_BODY_MAX_CHARS` | `2000` | Truncate logged bodies |
| `LOG_HTTP_IGNORE_PATHS` | `/health` | Paths not logged |
| `LOG_SQL_ENABLED` | `true` | SQL logging on/off |
| `LOG_SQL_BINDINGS` | `true` | Include bound values |
| `LOG_SQL_SLOW_MS` | `500` | Slow-query threshold (logged as `warn`) |
| `LOG_ACTIVITY_ENABLED` | `true` | Activity logging on/off |

In production, keep `LOG_LEVEL=info`, consider `LOG_FILE_LEVEL=info` if SQL volume is too high (slow and failed queries are still logged), and ship the files to a log service.
