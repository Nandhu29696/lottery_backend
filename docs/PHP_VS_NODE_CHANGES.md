# PHP vs Node — Behaviour Changes

This is the single list of every place where the Node.js API behaves differently from the current PHP backend (`_public_html chakrayudra/chakra/admin`). Anything **not** listed here behaves the same as PHP: same request fields, same response bodies and messages, same database rows.

It is updated at the end of every phase. Last update: **Phase 12 (2026-11-07)**.

**Where it applies**
- **Legacy** — the PHP-compatible routes under `/chakra/admin/auth/…` that the current Android app calls.
- **v1** — the new `/api/v1/…` routes for updated apps and the future admin panel.
- **Both** — both of the above.

**Status**
- ✅ **Decided** — agreed with the business (or a pure safety fix with no visible downside).
- 🔀 **Switchable** — PHP behaviour kept by default; an `.env` switch turns the fix on.
- ⚠️ **Needs decision** — kept as PHP for now; waiting for a business decision.

The `D…` numbers refer to the defect list in `NODEJS_BACKEND_REST_API_PLAN.md` §1.6.

---

## 1. Login and security

| # | Area | PHP today | Node | Where | Status |
| --- | --- | --- | --- | --- | --- |
| 1.1 | Who is calling (D2) | Every endpoint trusts the `user_id` / `userId` sent in the request; anyone can act as any user | Legacy: unchanged (the current app sends no token). v1: identity comes only from the login token; ids in the body are ignored | v1 | ✅ |
| 1.2 | OTP check (D1) | Server sends the OTP back to the app, which compares it on the phone; the server never checks it | Legacy: still returns the OTP (`LEGACY_RETURN_OTP=true`) so the current app keeps working, **and** stores it server-side. v1: never returns the OTP; the server verifies it — 5-minute expiry, 5 wrong tries then locked, single use | Both | ✅ (legacy part 🔀 `LEGACY_RETURN_OTP`) |
| 1.3 | OTP resend | No limit | 60-second cooldown per mobile (`OTP_RESEND_COOLDOWN_SECONDS`). Legacy answers `{"status":"0","message":"Please wait N seconds…"}`. The app already waits 60 s, so normal users never see it | Both | ✅ |
| 1.4 | Rate limits | None | Per-IP limit on the whole API; OTP sending per IP + mobile; login / OTP-verify attempts per IP. Over the limit: v1 `429`, legacy PHP-style failure body | Both | ✅ |
| 1.5 | Sessions | No tokens for customers; admin panel uses PHP sessions | v1 login returns a 15-minute access token and a 30-day refresh token (rotated on every use; re-use of an old one ends all sessions of that account) | v1 | ✅ |
| 1.6 | Admin passwords (D10) | Unsalted MD5 | Still MD5, read-only — not upgraded, so the PHP panel keeps working | Both | ⚠️ upgrade to bcrypt needs approval |
| 1.7 | Error details | PHP runs with `display_errors` on, so warnings/SQL errors can appear in responses | No internal details in production responses; failures are logged with a request id | Both | ✅ |
| 1.8 | Under heavy load | Requests queue until PHP or MySQL times out | A request waits at most 2 s for a database connection, then gets `503 SERVICE_BUSY` with `Retry-After` | Both | ✅ |
| 1.9 | Response `Content-Type` | Many endpoints `echo` JSON with `text/html` | Always `application/json` (body unchanged) | Legacy | ✅ |
| 1.10 | Purchase and wallet flooding | No limit | Per customer (v1: token; legacy: the `user_id` sent): purchases `RATE_LIMIT_PURCHASE_MAX` (60/min), deposit + withdrawal requests `RATE_LIMIT_WALLET_MAX` (10/min). Over the limit: v1 `429` with Retry-After, legacy the PHP-style failure body. With several API processes the counters are shared through Redis (`RATE_LIMIT_STORE=redis`); if Redis is down the limits are skipped, never the requests | Both | ✅ |
| 1.11 | Uploaded files as web pages | Files under `/uploads` are served as normal web content | Served as inert data (`Content-Security-Policy: sandbox`, `nosniff`): a planted HTML/SVG file cannot run scripts. Payment proofs stay private (5.7) | Both | ✅ |
| 1.12 | Unsafe production settings | — | Start-up refuses an OTP bypass code in production and warns about `TRUST_PROXY`, the rate-limit store, public API docs, console SMS and a missing metrics token | Both | ✅ |

## 2. Catalogue and content

| # | Area | PHP today | Node | Where | Status |
| --- | --- | --- | --- | --- | --- |
| 2.1 | Privacy page for the app | `privacy_policy_url` does not exist — the app's privacy screen shows a 404 page | Serves the privacy page (same HTML as the PHP view) | Legacy | ✅ |
| 2.2 | `/chakra/admin/api/privacy…` | Redirects to the admin login page for anyone not logged in (blocked by the `Auth_check` hook); not used by the app | Not ported. v1 `/api/v1/content/privacy` replaces it | — | ✅ |
| 2.3 | Booking status | The games list shows a draw until its **draw time**, although booking closes earlier (`end_time`) | Legacy list unchanged. v1 adds `booking.opensAt / closesAt / open` to every draw so the app can disable "Play" at the real cut-off | v1 | ✅ |
| 2.4 | Freshness of prices, games, banners, UPI accounts | Read from the database on every request | Cached briefly for speed: games/prices 15 s, UPI accounts 30 s, banners 60 s. Changes made in the **PHP admin panel** therefore appear in the API up to that many seconds later (Node admin changes clear the cache immediately — 7.20) | Both | ✅ |

## 3. Ticket purchases

| # | Area | PHP today | Node | Where | Status |
| --- | --- | --- | --- | --- | --- |
| 3.1 | Double spending (D4) | No database transaction; two purchases at the same moment can both pass the balance check and overdraw the wallet; a crash half-way leaves a debit without tickets (or the reverse) | Each order is all-or-nothing in one transaction with the wallet row locked. Tested: 20 parallel purchases on a wallet worth 5 tickets → exactly 5 succeed | Both | ✅ |
| 3.2 | Price charged — digits (D3) | Charges the `total_amount` the app sends; the server does not recalculate | Legacy: still charges the app's total, but logs any difference from the server price (`ticket.purchase.price_mismatch`). v1: the server prices every line; optional `expectedTotal` → `409 PRICE_CHANGED` if prices changed | Both | 🔀 `FIX_SERVER_SIDE_PRICING` (legacy) |
| 3.3 | Price charged — Kubera (D3) | Charges `count × amount` where `amount` is sent by the app | Legacy unchanged; v1 uses the server price | Both | 🔀 `FIX_SERVER_SIDE_PRICING` (legacy) |
| 3.4 | Selling after booking closes — digits (D5) | No cut-off check; tickets can be bought until the result is out | Legacy unchanged. v1 refuses outside the booking window (`409 BOOKING_CLOSED`) | Both | 🔀 `FIX_DIGIT_BOOKING_CUTOFF` (legacy) |
| 3.5 | Kubera booking window (D15) | Compares only the clock time, not the date: tomorrow's draw (shown from 19:40) is refused until midnight; a past day's draw is accepted if its time has not passed | Legacy unchanged. v1: a draw is on sale from 19:40 the evening before its date until its `end_time` | Both | 🔀 `FIX_DIGIT_BOOKING_CUTOFF` (legacy) |
| 3.6 | Empty basket / zero total (D13) | Debits the wallet even when no ticket line is valid, or when the total is not a positive number | Refused with `Invalid input`, wallet untouched | Both | ✅ |
| 3.7 | State lottery purchase (D14) | With the app's payload it stores no tickets and no transaction but **debits the wallet** | Legacy answers `{"status":false,"message":"State lottery is not available"}`; no v1 endpoint. The product is hidden and has no configured lotteries, so no user can reach it today | Legacy | ✅ |
| 3.8 | Retried requests | A retry after a timeout buys again | v1 requires an `Idempotency-Key`; a retry returns the first result instead of charging twice | v1 | ✅ |
| 3.9 | Kubera "all board" | The app makes 10 separate calls; a failure half-way leaves some positions bought | v1 accepts several positions in one atomic order | v1 | ✅ |
| 3.10 | Transaction reference | `TXN` + 13 hex characters (`uniqid()`); can repeat under load | `TXN` + 21 hex characters (24 in total), unique under load (tested with 200,000 ids) | Both | ✅ |
| 3.11 | Many purchases at the same moment | Each request waits inside MySQL for the shared earnings row; under a rush every other request slows down too | Purchases wait in a bounded queue in Node (`DB_WRITE_CONCURRENCY`, default half the DB pool), so the rest of the app stays fast. A purchase still waiting after `DB_WRITE_QUEUE_TIMEOUT_MS` (10 s) is refused with `503 SERVICE_BUSY` + Retry-After (legacy: same HTTP 503) — nothing is charged | Both | ✅ |
| 3.12 | Same `Idempotency-Key` sent twice at once | — | The key is stored in the same transaction as the purchase (one commit fewer); a parallel copy waits for the first and then gets `IDEMPOTENCY_IN_PROGRESS` (retry → the stored receipt). Unchanged: never charged twice | v1 | ✅ |

## 4. Results and payouts

| # | Area | PHP today | Node | Where | Status |
| --- | --- | --- | --- | --- | --- |
| 4.1 | Declaring the same result twice | Inserts a second result row and **pays all winners again** | Refused: `409 RESULT_EXISTS` (correct it instead) | v1 admin | ✅ |
| 4.2 | Declaring before the draw | Allowed at any time — a result could be published while tickets are still on sale | Refused until the draw time has passed: `409 DRAW_NOT_FINISHED` | v1 admin | ✅ |
| 4.3 | Correcting a result | No edit function: the admin deletes and declares again, and because the first payout is never taken back, **winners are paid twice** | `PUT …/result` takes back the previous payout and pays the winners of the new number, in one step | v1 admin | ✅ |
| 4.4 | Deleting a result (D7) | Deletes the result and zeroes the ticket lines, but **keeps the winnings already credited** to customers and agents | Takes back exactly what was paid (winnings and agent commission), using the new payout record. If a customer already withdrew the money, their winnings balance goes negative and the response lists them | v1 admin | ✅ |
| 4.5 | Results paid by the PHP system | — | No payout record exists for them, so Node cannot take the money back exactly: deleting works like PHP (no reversal, reported as `reversed: false`), correcting is refused with `409 LEGACY_SETTLEMENT` | v1 admin | ✅ |
| 4.6 | 1D/2D agent win commission (D16) | Never paid: a code change broke the loop (it now walks over the fields of each ticket instead of the numbers). 3D/4D win commission works | Same as PHP (not paid) | Both | 🔀 `FIX_DIGIT_WIN_COMMISSION_1D2D` — ⚠️ needs decision (paying it also **deducts it from customers' winnings**, as PHP does for 3D/4D) |
| 4.7 | Payout safety | Dozens of separate updates; an error half-way leaves some winners paid and others not | One transaction per draw: everyone is paid or nobody is | v1 admin | ✅ |
| 4.8 | Payout records | None — no record of who was paid how much | `api_settlements` / `api_settlement_credits` store every payout per customer; every declare/correct/delete is in `api_audit_log` | v1 admin | ✅ |
| 4.9 | Agent win commission rows after a deletion | Left at their old value | Reset to 0 when the payout is taken back | v1 admin | ✅ |
| 4.10 | Winning number format | Not checked; a short number (e.g. `86`) silently mis-pays | Digits: exactly 4 digits. Kubera: exactly one digit per position A–J | v1 admin | ✅ |
| 4.11 | Results entered in the **PHP admin panel** | — | Still handled entirely by PHP (old rules, no payout record) until admins switch to the Node admin API | — | ℹ️ transition note |

## 5. Wallet, deposits, withdrawals and profile

| # | Area | PHP today | Node | Where | Status |
| --- | --- | --- | --- | --- | --- |
| 5.1 | **Free wallet credit** (`add_wallet`, `recharge`) | Two public endpoints add **any amount to any user's wallet without payment** (the `Auth` controller needs no login) | Not ported. ⚠️ **They are live in PHP today** — see the security note at the top of the plan | — | ✅ (PHP needs an urgent fix) |
| 5.2 | Accepting a deposit (D6) | The admin link carries the amount (`?amount=`); the wallet is credited with that value, not the requested one | Credits the amount stored on the request; refused if it is not a positive number | v1 admin | ✅ |
| 5.3 | Processing a deposit twice | Guarded (only from pending) | Same, plus the request row is locked so two admins clicking at once cannot both credit (tested: 4 parallel accepts → 1) | v1 admin | ✅ |
| 5.4 | Same UPI reference submitted twice in parallel | Check-then-insert without a lock: both can be stored, and both could be accepted | Duplicate check and insert run under one lock | Both | ✅ |
| 5.5 | Deposit amount | Stored as typed (`-500` or `abc` accepted) | Must be a positive number (legacy: `Invalid amount`; v1: within `DEPOSIT_MIN/MAX_AMOUNT`, at most 2 decimals) | Both | ✅ |
| 5.6 | Deposit account / user | Any `account_id` and `user_id` stored | Must be an existing UPI account and user (legacy: `Invalid account` / `User not found`) | Both | ✅ |
| 5.7 | Payment proof | Optional; checked by file extension only; served **publicly** at `/uploads/payment_proofs/…` | Legacy: still optional, same allowed types, but checked by file content and capped at 5 MB. v1: required. Proofs are **not public**: admins download them via `/api/v1/admin/deposits/{id}/proof` | Both | ✅ |
| 5.8 | Withdrawal request — balance (D8) | No balance check when requested (only when the admin completes it) | Legacy unchanged by default. v1 checks `wallet + winnings` | Both | 🔀 `FIX_WITHDRAW_BALANCE_CHECK` (legacy) |
| 5.9 | Withdrawal request — amount and user | Any value stored (non-numeric becomes 0.00); a request for a non-existent user is stored | Must be a positive number and an existing user. v1 also: between `WITHDRAW_MIN_AMOUNT` (100) and `WITHDRAW_MAX_AMOUNT` (100,000), bank account required, `Idempotency-Key` required | Both | ✅ |
| 5.10 | One pending withdrawal | Checked without a lock: two parallel requests can both be stored | Customer row locked during the check (tested: 6 parallel requests → 1) | Both | ✅ |
| 5.11 | Completing a withdrawal | Works on **any** transaction in **any** state: completing twice deducts twice; a ticket purchase id could be "completed" as a withdrawal | Only a `Withdrawal` that is still `Pending`; balance deduction in the same transaction; insufficient balance leaves it pending | v1 admin | ✅ |
| 5.12 | Bank account endpoints | No checks: missing `user_id` stores an account for user 0 | `user_id` required (legacy: `Failed to add/update bank account`). v1 validates IFSC, account number (9–17 digits), UPI id and e-mail, and shows only the last 4 digits | Both | ✅ |
| 5.13 | Profile picture | Checked by extension only | Checked by content (a renamed text file is refused with the same CodeIgniter message), max 5 MB | Both | ✅ |
| 5.14 | `get_profile` amounts | `totalWithdrawal` / `todayWithdrawal` formatted by `number_format()` (e.g. `8,200.00`) | Same on legacy. v1 returns plain decimals (`8200.00`) and separate `wallet`, `winnings`, `withdrawable` | v1 | ✅ |

## 6. Ticket history, results, notifications and reports

| # | Area | PHP today | Node | Where | Status |
| --- | --- | --- | --- | --- | --- |
| 6.1 | Number format in JSON | Whole floats printed as `13.0` | Printed as `13` — the same number for every JSON parser (Gson, org.json) | Legacy | ✅ |
| 6.2 | Marking notifications as read | The app sends `user_id` in the URL (GET), PHP only reads the POST body → always `User ID is required`; notifications never become read | Reads the URL or the body, so it works. The history and notification endpoints accept `user_id` in either place | Legacy | ✅ |
| 6.3 | Result history screens (`getResultHistory`, `getStateLotteryResultHistory`) | Read tables that were never filled → always `No result history found` | Legacy unchanged (reads the same tables). v1 `/results/digits/history` returns the real declared results | Both | ✅ |
| 6.4 | Ticket detail totals (`get_my_digits_lotteries_new` / `_last`) | Display quirks: some totals are `count × winning_amount` although `winning_amount` already includes the count; `price` = unit price ÷ count; `_new` ignores 4D | Legacy unchanged (the app shows the same numbers as before). v1 `/me/tickets/digits/{drawId}` shows the stored winnings per line — the amounts actually credited | Both | ✅ |
| 6.5 | Kubera "current tickets" before 09:00 and after 19:40 | Looks for a draw spanning 09:00–10:00, which never exists → always empty at those times | Legacy unchanged. v1 `/me/tickets/kubera?scope=today\|all\|winning` shows all lines with their status | Both | ✅ |
| 6.6 | Holding 1D/2D numbers (risk report) | Inserts `type_id = NULL` into a NOT NULL column → the database rejects it (with errors hidden in production the panel may still say "held successfully") | Stores `''` like the existing hold rows, so 1D/2D holds are saved | v1 admin | ✅ |
| 6.7 | Bidding CSV exports | Three PHP layouts (bidding, held, extra tickets) generated by the admin panel | One CSV of the bidding report (`/admin/draws/{id}/bidding.csv`, formula-injection safe). The PHP "held" and "extra tickets" layouts stay in the PHP panel for now | v1 admin | ℹ️ partial |
| 6.8 | Support message length | No limit | Legacy: stored up to 5,000 characters; v1: 1–1,000 | Both | ✅ |
| 6.9 | Admin dashboard | Users, draws, results, transactions, today's earnings | Same counters plus pending deposits, pending withdrawals and today's ticket sales | v1 admin | ✅ |

## 7. Admin and agent management

These are the screens of the PHP admin panel, now also available as `/api/v1/admin/…` and `/api/v1/agent/…`. The PHP panel keeps working unchanged against the same database; the rules below apply only when the Node API is used.

| # | Area | PHP today | Node | Where | Status |
| --- | --- | --- | --- | --- | --- |
| 7.1 | Who may manage | The sidebar shows the management screens only to the super admin (`admin.role = 1`); the second admin type sees the dashboard only. The controllers themselves check nothing, so any logged-in user who types the URL can use them | Enforced on the server: every Phase 9 route is super-admin only; agents only reach `/agent/…`. The earlier admin routes (results, deposits, withdrawals, bidding, holds, dashboard) still accept both admin types | v1 | ✅ (⚠️ restrict the earlier routes too? needs decision) |
| 7.2 | Agent editing prices | An agent's edit form posts the owner id: an agent can edit **another agent's** price table, or move it to another owner | The agent id comes from the login token; an agent sees and edits only its own tables; the owner and sub-category of a table never change | v1 agent | ✅ |
| 7.3 | Deleting things still in use | Categories, game types, price tables, tiers and draws are deleted outright, leaving tickets, prices and draws pointing at nothing (the dump already has such orphans) | Refused with `409` while still used: a category with draws/prices/types (`CATEGORY_IN_USE`); a game type with price rows (`GAME_TYPE_IN_USE`); a tier or price table used by tickets of a draw **without a result** (`TIER_IN_USE`); a draw with tickets or a result (`DRAW_IN_USE`). Moving a draw is refused once its result is declared | v1 admin | ✅ |
| 7.4 | Tier labels on price rows (latent money bug) | New tiers get an empty `type_name`, and **new agents' copied tiers lose it** too. The purchase code pairs an agent tier with the admin tier *by that name* to compute the agent's price difference; with an empty name it finds nothing and pays the agent the **whole ticket price** as commission. Not hit yet: no ticket has been sold on an unlabelled tier (checked on the dump) | New and copied tier rows get a label: the admin tier's label for the same game type, else the game type's name. Existing rows are not changed | v1 admin | ⚠️ 10 existing rows still have empty labels (agent 13: 3D 46–51, 4D 27–29; agent 8: 3D 45, 4D 26). Re-saving those tables through the Node API (`PUT /admin/price-tables/{id}`) fills them, or approve a one-off data fix |
| 7.5 | Agent commission rules (latent bug) | The panel saves each rule with `lottery_id` = the **sub-category id**; the purchase code looks rules up by the **admin price-table id**. Today both ids are 6/7/8, so it works by coincidence; for a new sub-category the agent would silently earn nothing | Rules are saved under the admin price-table id (what purchases and payouts read). Saving rules for a sub-category replaces both kinds of old rows. Tiers must be the agent's own; 1D/2D commission can be saved without any 3D/4D tier (PHP saved nothing in that case) | v1 admin | ✅ |
| 7.6 | Deleting commission rules | "Delete" removes **all** digit rules of the agent, whatever sub-category was chosen | Removes the rules of the chosen sub-category only | v1 admin | ✅ |
| 7.7 | Agent payout | Reads the balance without a lock, accepts any amount (also negative or text), the payout time is written with a wrong format (`H:i:S`) | Commission row locked; amount must be positive and ≤ balance (`409 INSUFFICIENT_BALANCE`); `Idempotency-Key` required so a double click pays once (tested: 5 parallel payouts of 20 on a balance of 70 → 3 paid, balance 10) | v1 admin | ✅ |
| 7.8 | Deleting an agent | Customers move to "no agent", the agent is deleted — unpaid commission disappears with it | Same, but refused while the agent has unpaid commission (`AGENT_HAS_BALANCE`); the agent's sessions end at once. Its price tables and rules stay, like PHP | v1 admin | ✅ |
| 7.9 | New agent | Unique phone/email/username/referral code; password hashed; the admin price tables are copied (Kubera prices are not) | Same rules and the same `$2y$` password format (the PHP login still works); copies keep their tier labels (7.4) | v1 admin | ✅ |
| 7.10 | Editing an agent | Deactivating or changing the password leaves existing logins working | Existing sessions end at once | v1 admin | ✅ |
| 7.11 | Editing a customer | Name, mobile, wallet and agent can be changed with no record; two customers can get the same mobile number (the login) | Same fields; the mobile must be unique (`MOBILE_IN_USE`); a wallet change needs a `reason` and is written to the audit log with the old and new value | v1 admin | ✅ |
| 7.12 | Deleting a customer | Deleted outright, even with money in the wallet or a pending withdrawal | Refused while wallet or winnings are above 0 or a deposit/withdrawal is pending (`USER_HAS_BALANCE`); the customer's sessions end | v1 admin | ✅ |
| 7.13 | Customer list / CSV | Whole table in one page | Paginated, searchable by name or mobile, filter by agent (`agentId=0` = no agent); CSV with wallet and winnings in separate columns | v1 admin | ✅ |
| 7.14 | Changing a transaction status (`update_transaction_status`) | Sets any status on any transaction; "Completed" deducts winnings (floored at 0) | Not offered as a free edit: withdrawals are completed/failed through `/admin/withdrawals/{id}` (5.11); the transaction list is read-only | v1 admin | ✅ |
| 7.15 | Notifications | A broadcast is one `INSERT` per customer (slow with many customers, partly sent on error); the edit page writes a column that does not exist and always fails | One `INSERT … SELECT` for all customers in one transaction, or one customer by id; edit and delete work on the whole broadcast (or one copy) | v1 admin | ✅ |
| 7.16 | Support requests | Opening the page marks every request read | Listing does not change anything; `POST /admin/support-requests/mark-read` marks all or chosen ones | v1 admin | ✅ |
| 7.17 | Banner / UPI uploads | Checked by file extension; banner limit 2 MB | Checked by content (same allowed types), 5 MB limit; same folders and names (`<time>_<name>` for banners, 32 hex characters for QR codes); a UPI time slot must be one of the 8 slots the deposit rotation uses | v1 admin | ✅ |
| 7.18 | Draw times | Not checked | Booking must close at or before the draw time; times normalised to `HH:MM:SS` | v1 admin | ✅ |
| 7.19 | Kubera "create day" | 21 fixed slots; refused when the date already has draws | Same slots (shared with the Phase 10 scheduler); per Kubera sub-category | v1 admin | ✅ |
| 7.20 | Cache after admin changes | — | Node admin changes clear the catalogue, banner and UPI caches at once on the instance that made the change; other instances (PM2 cluster) follow within the cache time (≤ 60 s). Changes in the PHP panel follow within the cache time (2.4) | Both | ✅ |
| 7.21 | Audit | No record of admin changes | Every price, commission, payout, wallet, account, schedule and content change is in `api_audit_log` (who, when, before/after, request id) | v1 | ✅ |

## 8. Scheduled jobs

PHP runs three cron URLs. Node runs the same work in one worker process (`npm run worker`, PM2 app `chakra-worker`).

| # | Area | PHP today | Node | Where | Status |
| --- | --- | --- | --- | --- | --- |
| 8.1 | Digit draws (`add_digit_newgame`, 00:05) | One draw per template whose start date has arrived; dated tomorrow when the booking window crosses midnight; skipped if an identical draw exists | Same rule (checked against 12 days of PHP history in the dump: every draw matches). All draws of a run are inserted in one transaction | Worker | ✅ |
| 8.2 | Kubera draws (`add_kubera_newgame`, 19:40) | The 21 slots of tomorrow per Kubera sub-category; skipped when the day exists | Same (same slot table as the admin "create day" button) | Worker | ✅ |
| 8.3 | Earnings reset (`reset_admin_earned`, 00:05) | `Earned_amount = 0` on every admin row | Same. If the worker was down, the reset is skipped after `JOB_EARNINGS_RESET_GRACE_MINUTES` (60) — a late reset would wipe the morning's earnings | Worker | ✅ |
| 8.4 | Running twice | The cron URLs are public and unprotected (the secret-key check is commented out): anyone can trigger them; two runs at once can create the same draw twice | Each job runs once per day: the run is claimed in `api_job_runs` (unique job + date), even with several workers. Manual runs only through `POST /api/v1/admin/jobs/{name}/run` (super admin, audited) | Worker | ✅ (the PHP URLs stay open until the switch-over) |
| 8.5 | Missed or failed runs | A missed cron minute means no draws that day; failures are only written to `cron_test.log` | A worker that was down catches up when it starts (same day); a failed run is retried every 15 minutes; a run left half-done by a crash is taken over after 30 minutes; every run (result, counts, error) is in `api_job_runs` and the `job` log | Worker | ✅ |
| 8.6 | Switch-over | — | `JOBS_MODE=shadow` (default): Node writes nothing and only checks what the PHP cron created (missing or duplicated draws → failed run + warning). After several clean days: remove the three PHP cron entries, then set `JOBS_MODE=live`. **Never run both**: PHP and Node creating draws at the same minute could duplicate them | Worker | ℹ️ procedure |
| 8.7 | Housekeeping (new) | — | Daily 03:30: expired OTP codes (after 7 days), expired refresh tokens and idempotency keys, job runs older than 90 days — only `api_*` tables. Upload files no row points at (older than a day) are **reported**, or moved to `UPLOAD_ROOT/_orphaned/<date>/` with `UPLOAD_ORPHAN_ACTION=quarantine`; never deleted (the folders are shared with PHP) | Worker | ✅ |

## 9. Not ported (by design)

| Item | Reason |
| --- | --- |
| Shop / POS platform (`admin/`, Sri Chakara app): shop login, regions, bulk tickets, bill numbers, shop reports | Out of scope — the API uses the single customer database |
| PHP `send_otp`, `verify_otp` | Not used by the app; they write columns that do not exist in `users` |
| Older purchase variants (`submitdigitsPrizeSelection`, `_new1`, `_new2`, `_old`, `submitstatePrizeSelection1/2`) | Not called by the current app |
| `add_wallet`, `recharge` | Credit wallets without payment (security hole, §5.1); the app does not call them |
| `getDigits`, `getStateLottery` (by category name) | Not called by the current app; return nothing in PHP either (they look for category names that are not stored) |
| Admin screens not in the PHP sidebar: alerts, disputes, prizes / prize history, suppliers, sales history (the `sales_history` table is empty), old game/ticket screens | Unreachable from the PHP menu; can be added if the business still needs them |
| PHP "held" and "extra tickets" CSV layouts | Stay in the PHP panel (6.7) |

## 10. Switches in `.env`

| Switch | Default | Effect when `true` |
| --- | --- | --- |
| `LEGACY_RETURN_OTP` | `true` | Legacy `login`/`signup` include the OTP (needed by the current app). Set `false` once all users have an app that verifies on the server |
| `FIX_SERVER_SIDE_PRICING` | `false` | Legacy purchases charge the server price instead of the app's total |
| `FIX_DIGIT_BOOKING_CUTOFF` | `false` | Legacy purchases refuse sales outside the booking window (digits and Kubera) |
| `FIX_DIGIT_WIN_COMMISSION_1D2D` | `false` | Pay 1D/2D agent win commission (deducted from the customer's winnings, like 3D/4D) |
| `FIX_WITHDRAW_BALANCE_CHECK` | `false` | Legacy `withdraw_request` refuses amounts above `wallet + winnings` (`Insufficient balance`) |
| `JOBS_MODE` | `shadow` | Not a true/false switch: `off` / `shadow` (check the PHP cron only) / `live` (Node creates the draws and resets the earnings — only after the PHP cron is removed) |
| `UPLOAD_ORPHAN_ACTION` | `report` | `quarantine` moves unreferenced upload files to `UPLOAD_ROOT/_orphaned/<date>/` |
| `RATE_LIMIT_STORE` | `memory` | `redis` (with `REDIS_URL`): rate-limit counters shared by all API processes |
