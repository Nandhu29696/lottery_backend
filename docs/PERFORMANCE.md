# Performance and capacity (Phase 12, 2026-11-07)

Goal (plan PERF-16): 3,000 customers at the same time without failures or slowdowns — p95 < 200 ms for reads, < 300 ms for purchases, no money errors.

## 1. Local load test — what was measured

Machine: one Windows laptop (4 cores) running **both** the load generator and one API process (`NODE_ENV=production`, file logging on, pool of 10 connections) against MySQL 8 on the same disk. This is far weaker than the planned server, so the numbers show *where* the limits are, not the production capacity.

Tool: `loadtest/run-local.ts`, "home" mix — 1,000 customers opening the app and browsing (digit games, Kubera, banners, profile, tickets, notifications, results) with 1–3 s pauses, 5 % buying tickets.

| Run | Change | Req/s | Read p50 | Read p95 | Read errors | Purchases/s | Purchase p50 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | baseline | 207 | 1.3–3 s | 2–4 s | **3–8 % `503`** | ~10 | 12.2 s |
| 2 | idempotency key in the purchase transaction (3 commits → 2) | 231 | 1.3–2.3 s | 2–3.7 s | 2–4 % `503` | ~10 | 8.4 s |
| 3 | + purchase write-queue (half the pool) | **327** | **2–10 ms** | **12–275 ms** | **0** | ~10 | 10 s (queued; extra purchases → `503` + Retry-After) |

**Money after every run** (`loadtest/verify.ts`): 568 + 598 + 585 purchases, no negative wallet, every customer's wallet change = their purchase transactions, admin earnings increase = total purchases to the paisa.

## 2. The one hard limit: the admin earnings row

Every purchase adds to `admin.Earned_amount` (id 1) inside its transaction, exactly as PHP does. That row is locked until the purchase **commits**, so purchases run one after the other at the speed of **one commit**:

    purchases per second (max) ≈ 1 / commit time

`loadtest/commit-probe.ts` measures it. On this laptop: **11 commits/s** (≈ 80 ms each — MySQL 8 with binary log on and two disk syncs per commit). That is exactly the ~10 purchases/s seen above.

| Commit time on the DB server | Purchases/s ceiling | 3,000-user rush (150/s, k6 scenario) |
| --- | --- | --- |
| 80 ms (this laptop) | ~12 | ❌ |
| 5 ms (SSD, binary log off or `sync_binlog=0`) | ~200 | ✅ |
| 1–2 ms (NVMe) | 500–1,000 | ✅ |

The same applies per agent to `commission_earned` (customers of one agent buying together).

**Options** (plan PERF-01/02):
1. *(no code change)* Run the DB on SSD/NVMe and keep `innodb_flush_log_at_trx_commit=1` (safe); disable the binary log, or use `sync_binlog=0`, unless replication needs it. **Run `npx tsx loadtest/commit-probe.ts` on the production DB server: it must show ≥ 150 commits/s on one row.**
2. *(code change, needs your decision — PERF-02)* Write each sale to a Node-owned `api_earnings_ledger` table (no shared row) and add the totals into `admin.Earned_amount` every few seconds. Removes the limit completely; the PHP dashboard figure lags a few seconds.

What is already in place so the limit never takes the API down: purchases wait in a bounded in-memory queue (`DB_WRITE_CONCURRENCY`, default half the pool) instead of holding database connections, so all other requests stay fast; a purchase that waits longer than `DB_WRITE_QUEUE_TIMEOUT_MS` (10 s) gets `503 SERVICE_BUSY` + `Retry-After` and is never half-done.

## 3. Production database settings

Check with `SELECT @@log_bin, @@sync_binlog, @@innodb_flush_log_at_trx_commit, @@innodb_buffer_pool_size, @@max_connections`.

| Setting | Recommended | Why |
| --- | --- | --- |
| `innodb_flush_log_at_trx_commit` | `1` | Money: a committed purchase must survive a crash |
| binary log | off, or `sync_binlog=0`/`100` if needed for replication/backup | Each sync doubles the commit time (§2) |
| `innodb_buffer_pool_size` | ~50 % of RAM (e.g. 4 GB on 8 GB) | Local copy has 128 MB |
| `max_connections` | > `API_INSTANCES × DB_POOL_MAX` + worker + PHP panel | e.g. 4 × 20 + 10 + 30 → 151 is tight, use 200 |

## 4. Indexes (PERF-11) — prepared, **not applied**

Every table has only its primary key; each lookup reads the whole table (`EXPLAIN`, local copy, 2026-11-07):

| Query | Rows read today | Grows with |
| --- | --- | --- |
| Tickets of a draw (settlement, bidding, holds) | 3,801 (all) | every ticket sold |
| My digit tickets | 3,801 (all) | every ticket sold |
| Kubera draws of a day | 4,558 (all) | 21 per day |
| Draws of a game and day | 1,722 (all) | 9 per day |
| Agent commission report | 2,569 (all) | every agent sale |
| My transactions / pending withdrawal | 366 (all) | every purchase |
| Customer login by mobile, unread notifications, result of a draw, UPI reference | all rows | users / notifications |

Small today (well under 1 ms), but at 3,000 active customers `digits_prizeselection` gains thousands of rows a day, and these reads run on every "my tickets", settlement and app start. Full scans inside locking statements also lock more rows than needed (PHP's updates too).

`sql/optional/perf-indexes.sql` adds 19 secondary indexes online (`ALGORITHM=INPLACE, LOCK=NONE`; no row or column changes; PHP unaffected). `sql/optional/perf-indexes-rollback.sql` removes them. **Needs written approval** before running on any shared database.

## 5. The 3,000-user test (k6)

`loadtest/k6/lottery.js`: 3,000 customers ramp up over 3 minutes and browse for 5; from minute 6 a purchase rush of 150 purchases/s for 2 minutes. Thresholds: reads p95 < 200 ms, purchases p95 < 300 ms, > 99 % success.

Run it from a separate machine against a **staging copy** on the production-size server:

    npx tsx loadtest/seed.ts --users 3000        # temporary customers (555xxxxxxx) + an open draw
    k6 run -e BASE_URL=https://staging.example.com loadtest/k6/lottery.js
    npx tsx loadtest/verify.ts                   # money invariants
    npx tsx loadtest/cleanup.ts                  # removes everything, restores admin earnings

Set `RATE_LIMIT_GLOBAL_MAX` high for the test (one k6 machine = one IP). Tokens last 15 minutes: seed right before the run.

## 6. Watching it in production

`GET /metrics` (Prometheus; token `METRICS_TOKEN`): request rate and latency per route, purchases by result, settlement duration, job runs, rate-limit refusals, DB pool (used/free/pending), purchase queue (active/waiting), CPU, memory, event-loop lag. Alert on: `chakra_purchase_slots{state="waiting"}` > 0 for minutes, `chakra_db_pool_connections{state="pending"}` > 0, 5xx rate, `chakra_job_runs_total{status="failed"}`.
