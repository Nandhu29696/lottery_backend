# API reference — Chakrayudha Lottery (Node.js backend)

Generated 2026-11-18 by `npm run docs:api` from the code (OpenAPI), the legacy route list and **real request/response examples recorded while the test suite runs**. Personal data in the examples is replaced by placeholders. Do not edit by hand — regenerate. Postman: `postman/chakra-api.postman_collection.json` (+ `postman/chakra-local.postman_environment.json`).

## Conventions

| | |
| --- | --- |
| Base URL | `http://localhost:4000` locally; production URL set at deployment |
| v1 API | `/api/v1/…` — JSON in, JSON out |
| Legacy API | `/chakra/admin/auth/…` — the routes the current Android app calls, same request fields and response bodies as PHP; form fields (`application/x-www-form-urlencoded` or multipart); always HTTP 200 with `status` in the body (except 5xx) |
| Authentication (v1) | `Authorization: Bearer <accessToken>`. Customers: `POST /api/v1/auth/customer/otp` → `POST /api/v1/auth/customer/otp/verify`. Admins, staff (manager, finance) and agents: `POST /api/v1/auth/staff/login` — the response lists the `roles` and `permissions` of the caller. Access tokens last 15 min; renew with `POST /api/v1/auth/refresh` (refresh tokens are single-use, 30 days) |
| Authentication (legacy) | None — the app sends `user_id` (PHP behaviour, see security review) |
| Success (v1) | `{ "success": true, "data": …, "meta": { "page", "limit", "total", "totalPages" } }` (`meta` on paginated lists) |
| Error (v1) | `{ "success": false, "error": { "code", "message", "details", "requestId" } }` with HTTP 400/401/403/404/409/422/429/503 |
| Pagination | `?page=1&limit=20` (max 100) |
| Idempotency | Money-moving POSTs need `Idempotency-Key: <uuid>` (new per user action). A retry with the same key returns the first answer (`Idempotent-Replayed: true`) |
| Rate limits | Per IP (all routes), OTP, login, purchases and deposits/withdrawals per customer → `429` + `Retry-After` |
| Busy | `503 SERVICE_BUSY` + `Retry-After` when the server is overloaded — safe to retry |
| Money | Decimal strings with 2 decimals, e.g. `"1250.00"`; times are IST |
| Request id | Every response has `X-Request-Id`; quote it when reporting a problem |
| Admin permissions | Each `/api/v1/admin` route needs one of the permissions shown under Auth; the permissions of a person are the sum of their roles (`GET /api/v1/auth/session`) |
| Approvals | A result declaration or wallet change by someone without `approvals.decide` is not done at once: HTTP `202` with `{ approvalRequired: true, approval }`; it runs when a super admin approves it (`/api/v1/admin/approvals`) |

### Common error codes

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `BAD_REQUEST`, `IDEMPOTENCY_KEY_REQUIRED` | Malformed request / missing Idempotency-Key |
| 401 | `UNAUTHORIZED`, `TOKEN_EXPIRED`, `ACCOUNT_INACTIVE` | No or invalid token — log in or refresh; account disabled |
| 403 | `FORBIDDEN` | Your roles do not include the permission this endpoint needs |
| 404 | `NOT_FOUND` | Unknown id |
| 409 | e.g. `INSUFFICIENT_BALANCE`, `BOOKING_CLOSED`, `RESULT_EXISTS`, `APPROVAL_PENDING`, `ALREADY_DECIDED`, `*_IN_USE`, `*_EXISTS` | Business rule refused the action |
| 413 | `FILE_TOO_LARGE` | Upload above 5 MB |
| 422 | `VALIDATION_FAILED` (`details`: field + message), `INVALID_FILE` | Input not valid |
| 429 | `RATE_LIMITED`, `OTP_RATE_LIMITED`, `LOGIN_RATE_LIMITED`, `PURCHASE_RATE_LIMITED`, `WALLET_RATE_LIMITED` | Too many requests |
| 503 | `SERVICE_BUSY` | Overloaded; retry after `Retry-After` seconds |

## Contents

- **Auth**
  - [`POST /api/v1/auth/customer/signup`](#post-api-v1-auth-customer-signup) — Register a customer and send a signup OTP
  - [`POST /api/v1/auth/customer/otp`](#post-api-v1-auth-customer-otp) — Send a login OTP to an existing customer
  - [`POST /api/v1/auth/customer/otp/verify`](#post-api-v1-auth-customer-otp-verify) — Verify the OTP and receive tokens
  - [`POST /api/v1/auth/staff/login`](#post-api-v1-auth-staff-login) — Admin, staff (manager / finance) or agent login with username and password
  - [`POST /api/v1/auth/staff/password`](#post-api-v1-auth-staff-password) — Change my own password (admin, staff or agent); ends my other sessions and returns new tokens
  - [`POST /api/v1/auth/refresh`](#post-api-v1-auth-refresh) — Exchange a refresh token for a new token pair (rotation); web panel: header X-Session-Mode: cookie, token read from the HttpOnly cookie
  - [`POST /api/v1/auth/logout`](#post-api-v1-auth-logout) — Revoke a refresh token
  - [`GET /api/v1/auth/session`](#get-api-v1-auth-session) — Identity of the current access token (admin and staff: with roles and permissions)
- **Catalogue**
  - [`GET /api/v1/categories`](#get-api-v1-categories) — Game sub-categories (e.g. Kerala / Dear / Shurabi lottery)
  - [`GET /api/v1/digit-games`](#get-api-v1-digit-games) — Active digit game per sub-category, with prices for the caller
  - [`GET /api/v1/digit-games/:subCategoryId/draws`](#get-api-v1-digit-games-subcategoryid-draws) — Draw timings offered for booking in a sub-category
  - [`GET /api/v1/kubera-games/active`](#get-api-v1-kubera-games-active) — Next Kubera draw open for booking (null when none)
  - [`GET /api/v1/state-lotteries`](#get-api-v1-state-lotteries) — State lotteries with upcoming draws (product currently dormant)
  - [`GET /api/v1/state-lotteries/:subCategoryId/draws`](#get-api-v1-state-lotteries-subcategoryid-draws) — Upcoming state lottery draws of a sub-category
- **Content**
  - [`GET /api/v1/banners`](#get-api-v1-banners) — Banners active today
  - [`GET /api/v1/content/:page`](#get-api-v1-content-page) — Policy page as HTML (terms, privacy, legal)
- **Me**
  - [`GET /api/v1/me`](#get-api-v1-me) — My profile and balances
  - [`PATCH /api/v1/me`](#patch-api-v1-me) — Update my name and profile picture (multipart: name, profileImage?)
  - [`GET /api/v1/me/transactions`](#get-api-v1-me-transactions) — My transactions
  - [`GET /api/v1/me/bank-account`](#get-api-v1-me-bank-account) — My payout bank account
  - [`PUT /api/v1/me/bank-account`](#put-api-v1-me-bank-account) — Create or update my payout bank account
  - [`GET /api/v1/me/tickets/digits`](#get-api-v1-me-tickets-digits) — My digit tickets, one entry per draw
  - [`GET /api/v1/me/tickets/digits/:drawId`](#get-api-v1-me-tickets-digits-drawid) — My lines in one draw with result and winnings
  - [`GET /api/v1/me/tickets/kubera`](#get-api-v1-me-tickets-kubera) — My Kubera lines with status (scope: all, today, winning)
  - [`GET /api/v1/me/notifications`](#get-api-v1-me-notifications) — My unread notifications
  - [`GET /api/v1/me/notifications/unread-count`](#get-api-v1-me-notifications-unread-count) — Number of unread notifications
  - [`POST /api/v1/me/notifications/read-all`](#post-api-v1-me-notifications-read-all) — Mark all my notifications as read
  - [`POST /api/v1/me/support-requests`](#post-api-v1-me-support-requests) — Send a message to support
- **Orders**
  - [`POST /api/v1/orders/digits`](#post-api-v1-orders-digits) — Buy digit tickets (1D/2D/3D/4D) for one draw
  - [`POST /api/v1/orders/kubera`](#post-api-v1-orders-kubera) — Buy Kubera tickets (one or more positions, atomic)
- **Payback**
  - [`GET /api/v1/admin/payback/target`](#get-api-v1-admin-payback-target) — Payback target per game (percent of sales)
  - [`GET /api/v1/agent/payback/target`](#get-api-v1-agent-payback-target) — Payback limit for my own prize tables, and the admin prizes my customers are paid for 1D, 2D and Kubera
  - [`GET /api/v1/admin/payback/review`](#get-api-v1-admin-payback-review) — Every prize table (admin and agents) with its payback, status and prizes for the target
  - [`GET /api/v1/admin/payback/actual`](#get-api-v1-admin-payback-actual) — Actual payback of declared draws: sales, winnings, agent commission and profit by day, game, lottery or agent
- **Results**
  - [`GET /api/v1/results/digits`](#get-api-v1-results-digits) — Digit results of a day (null number = not declared yet)
  - [`GET /api/v1/results/kubera`](#get-api-v1-results-kubera) — Kubera results of a day
  - [`GET /api/v1/results/digits/history`](#get-api-v1-results-digits-history) — Latest declared results of a lottery
- **Shop app**
  - [`POST /api/v1/auth/shop/login`](#post-api-v1-auth-shop-login) — Shop sign-in with mobile and device id (tokens)
  - [`GET /api/v1/shop/me`](#get-api-v1-shop-me) — My shop: name, code, region, area, status
  - [`GET /api/v1/shop/games`](#get-api-v1-shop-games) — Digit draws and the Kubera draw on sale now
  - [`GET /api/v1/shop/games/digits/:drawId`](#get-api-v1-shop-games-digits-drawid) — Prices and prizes of a digit draw
  - [`POST /api/v1/shop/bills`](#post-api-v1-shop-bills) — Take the next bill number (digits or Kubera)
  - [`POST /api/v1/shop/sales/digits`](#post-api-v1-shop-sales-digits) — Sell a digit bill (server prices, unique bill)
  - [`POST /api/v1/shop/sales/kubera`](#post-api-v1-shop-sales-kubera) — Sell a Kubera bill
  - [`GET /api/v1/shop/tickets/today`](#get-api-v1-shop-tickets-today) — Today's tickets of my shop
  - [`GET /api/v1/shop/account-report`](#get-api-v1-shop-account-report) — Sales, winnings and balance per day and draw (digits and Kubera)
- **Shops**
  - [`GET /api/v1/admin/shop-regions`](#get-api-v1-admin-shop-regions) — Shop regions with their number of areas and shops
  - [`POST /api/v1/admin/shop-regions`](#post-api-v1-admin-shop-regions) — Add a region
  - [`PUT /api/v1/admin/shop-regions/:id`](#put-api-v1-admin-shop-regions-id) — Rename or (de)activate a region
  - [`DELETE /api/v1/admin/shop-regions/:id`](#delete-api-v1-admin-shop-regions-id) — Delete an unused region
  - [`GET /api/v1/admin/shop-areas`](#get-api-v1-admin-shop-areas) — Areas (of one region)
  - [`POST /api/v1/admin/shop-areas`](#post-api-v1-admin-shop-areas) — Add an area
  - [`PUT /api/v1/admin/shop-areas/:id`](#put-api-v1-admin-shop-areas-id) — Edit an area
  - [`DELETE /api/v1/admin/shop-areas/:id`](#delete-api-v1-admin-shop-areas-id) — Delete an unused area
  - [`GET /api/v1/admin/shops`](#get-api-v1-admin-shops) — Shops with region, area and status
  - [`POST /api/v1/admin/shops`](#post-api-v1-admin-shops) — Register a shop (optionally active at once)
  - [`PATCH /api/v1/admin/shops/:id`](#patch-api-v1-admin-shops-id) — Edit a shop: name, region and area, activate / deactivate, new device id
  - [`GET /api/v1/admin/shop-reports/summary`](#get-api-v1-admin-shop-reports-summary) — What shops sold: bills, tickets, sales, winnings and balance owed, per shop, draw or day (CSV)
  - [`GET /api/v1/admin/shop-reports/tickets`](#get-api-v1-admin-shop-reports-tickets) — Shop ticket lines with bill, draw, number, count, amount and result (CSV)
  - [`GET /api/v1/admin/shop-reports/bills`](#get-api-v1-admin-shop-reports-bills) — Bill numbers handed out and sold, with totals (CSV)
- **Wallet**
  - [`GET /api/v1/payment-accounts/current`](#get-api-v1-payment-accounts-current) — UPI account to pay a deposit into (rotates by time slot)
  - [`GET /api/v1/me/deposits`](#get-api-v1-me-deposits) — My deposit requests
  - [`POST /api/v1/me/deposits`](#post-api-v1-me-deposits) — Submit a deposit (UPI payment proof, multipart)
  - [`GET /api/v1/me/withdrawals`](#get-api-v1-me-withdrawals) — My withdrawal requests
  - [`POST /api/v1/me/withdrawals`](#post-api-v1-me-withdrawals) — Request a withdrawal (Idempotency-Key header required)
- **Admin: account reports**
  - [`GET /api/v1/admin/reports/digit-tickets`](#get-api-v1-admin-reports-digit-tickets) — Digit tickets sold per draw, position, number and 3D/4D tier, with totals (PHP Accounts → Digits Tickets)
  - [`GET /api/v1/admin/reports/kubera-tickets`](#get-api-v1-admin-reports-kubera-tickets) — Kubera tickets sold per draw, position and number, with totals (PHP Accounts → Kubera Tickets)
  - [`GET /api/v1/admin/reports/digit-history`](#get-api-v1-admin-reports-digit-history) — Digit sales and winnings per agent (PHP Accounts → Digits History)
  - [`GET /api/v1/admin/reports/kubera-history`](#get-api-v1-admin-reports-kubera-history) — Kubera sales and winnings per agent (PHP Accounts → Kubera History)
  - [`GET /api/v1/admin/reports/payments`](#get-api-v1-admin-reports-payments) — Sales, winnings and balance per agent or customer, with sales of all games (PHP Accounts → Payments)
  - [`GET /api/v1/admin/reports/accounts`](#get-api-v1-admin-reports-accounts) — Sales, winnings and balance per agent or customer, broken down by type/tier or position (PHP Accounts → Accounts)
  - [`GET /api/v1/admin/reports/game-wise`](#get-api-v1-admin-reports-game-wise) — Sales, winnings and balance per lottery and draw time; breakdown=true adds type/tier or position (PHP game-wise views)
  - [`GET /api/v1/admin/commission-earned`](#get-api-v1-admin-commission-earned) — Commission balance and total sales per agent (commission_earned running totals; PHP Agent Management → Commission Earned)
- **Admin: agents**
  - [`GET /api/v1/admin/agents`](#get-api-v1-admin-agents) — Agents with customers and commission totals
  - [`POST /api/v1/admin/agents`](#post-api-v1-admin-agents) — Create an agent (copies the admin price tables)
  - [`GET /api/v1/admin/agents/:id`](#get-api-v1-admin-agents-id) — One agent
  - [`PATCH /api/v1/admin/agents/:id`](#patch-api-v1-admin-agents-id) — Edit name, email, status or password
  - [`DELETE /api/v1/admin/agents/:id`](#delete-api-v1-admin-agents-id) — Delete an agent without unpaid commission (customers move to no agent)
  - [`GET /api/v1/admin/agents/:id/users`](#get-api-v1-admin-agents-id-users) — The agent's customers
  - [`GET /api/v1/admin/agents/:id/commissions`](#get-api-v1-admin-agents-id-commissions) — Digit and Kubera commission rules
  - [`PUT /api/v1/admin/agents/:id/commissions/digits/:subCategoryId`](#put-api-v1-admin-agents-id-commissions-digits-subcategoryid) — Replace the digit commission rules of a sub-category
  - [`DELETE /api/v1/admin/agents/:id/commissions/digits/:subCategoryId`](#delete-api-v1-admin-agents-id-commissions-digits-subcategoryid) — Remove the digit commission rules of a sub-category
  - [`PUT /api/v1/admin/agents/:id/commissions/kubera/:subCategoryId`](#put-api-v1-admin-agents-id-commissions-kubera-subcategoryid) — Set the Kubera commission of a sub-category
  - [`DELETE /api/v1/admin/agents/:id/commissions/kubera/:subCategoryId`](#delete-api-v1-admin-agents-id-commissions-kubera-subcategoryid) — Remove the Kubera commission of a sub-category
  - [`POST /api/v1/admin/agents/:id/payouts`](#post-api-v1-admin-agents-id-payouts) — Pay out commission (needs Idempotency-Key; amount ≤ balance)
  - [`GET /api/v1/admin/agent-payouts`](#get-api-v1-admin-agent-payouts) — Payout history
  - [`GET /api/v1/admin/agent-commission-report`](#get-api-v1-admin-agent-commission-report) — Commission earned per draw/position/tier for a date range
- **Admin: approvals**
  - [`GET /api/v1/admin/approvals`](#get-api-v1-admin-approvals) — Approval requests (approvers: all; others: their own)
  - [`GET /api/v1/admin/approvals/:id`](#get-api-v1-admin-approvals-id) — One approval request
  - [`POST /api/v1/admin/approvals/:id/approve`](#post-api-v1-admin-approvals-id-approve) — Approve and run the request (declares the result / changes the wallet)
  - [`POST /api/v1/admin/approvals/:id/reject`](#post-api-v1-admin-approvals-id-reject) — Reject the request with a reason
  - [`POST /api/v1/admin/approvals/:id/cancel`](#post-api-v1-admin-approvals-id-cancel) — Withdraw my own pending request
- **Admin: catalogue**
  - [`GET /api/v1/admin/categories`](#get-api-v1-admin-categories) — Game sub-categories
  - [`POST /api/v1/admin/categories`](#post-api-v1-admin-categories) — Create a sub-category
  - [`PATCH /api/v1/admin/categories/:id`](#patch-api-v1-admin-categories-id) — Rename a sub-category
  - [`DELETE /api/v1/admin/categories/:id`](#delete-api-v1-admin-categories-id) — Delete an unused sub-category
  - [`GET /api/v1/admin/game-types`](#get-api-v1-admin-game-types) — 3D/4D game types (tiers)
  - [`POST /api/v1/admin/game-types`](#post-api-v1-admin-game-types) — Create a 3D/4D game type
  - [`PATCH /api/v1/admin/game-types/:id`](#patch-api-v1-admin-game-types-id) — Update a game type
  - [`DELETE /api/v1/admin/game-types/:id`](#delete-api-v1-admin-game-types-id) — Delete an unused game type
  - [`GET /api/v1/admin/price-tables`](#get-api-v1-admin-price-tables) — Digit price tables of an owner (agentId 0 = admin defaults)
  - [`POST /api/v1/admin/price-tables`](#post-api-v1-admin-price-tables) — Create a digit price table (1D/2D prices and 3D/4D tiers)
  - [`GET /api/v1/admin/price-tables/:id`](#get-api-v1-admin-price-tables-id) — One digit price table with its tiers
  - [`PUT /api/v1/admin/price-tables/:id`](#put-api-v1-admin-price-tables-id) — Replace prices and tiers (tiers not sent are removed unless unsettled tickets use them)
  - [`DELETE /api/v1/admin/price-tables/:id`](#delete-api-v1-admin-price-tables-id) — Delete a digit price table
  - [`GET /api/v1/admin/kubera-prices`](#get-api-v1-admin-kubera-prices) — Kubera prices of an owner
  - [`POST /api/v1/admin/kubera-prices`](#post-api-v1-admin-kubera-prices) — Create a Kubera price
  - [`PATCH /api/v1/admin/kubera-prices/:id`](#patch-api-v1-admin-kubera-prices-id) — Update a Kubera price
  - [`DELETE /api/v1/admin/kubera-prices/:id`](#delete-api-v1-admin-kubera-prices-id) — Delete a Kubera price
- **Admin: customers**
  - [`GET /api/v1/admin/users`](#get-api-v1-admin-users) — Customers (filter by agent; agentId=0 = no agent)
  - [`GET /api/v1/admin/users.csv`](#get-api-v1-admin-users-csv) — Customers as CSV
  - [`GET /api/v1/admin/users/:id`](#get-api-v1-admin-users-id) — Customer with bank account and totals
  - [`PATCH /api/v1/admin/users/:id`](#patch-api-v1-admin-users-id) — Edit name, mobile, agent (customers.edit) or wallet (customers.wallet, needs a reason; without approvals.decide it waits for super admin approval — HTTP 202)
  - [`DELETE /api/v1/admin/users/:id`](#delete-api-v1-admin-users-id) — Delete a customer without balance or pending requests
  - [`GET /api/v1/admin/transactions`](#get-api-v1-admin-transactions) — All wallet transactions
- **Admin: engagement**
  - [`GET /api/v1/admin/banners`](#get-api-v1-admin-banners) — All banners
  - [`POST /api/v1/admin/banners`](#post-api-v1-admin-banners) — Create a banner (multipart, image required)
  - [`PATCH /api/v1/admin/banners/:id`](#patch-api-v1-admin-banners-id) — Update a banner (multipart, image optional)
  - [`DELETE /api/v1/admin/banners/:id`](#delete-api-v1-admin-banners-id) — Delete a banner
  - [`GET /api/v1/admin/payment-accounts`](#get-api-v1-admin-payment-accounts) — UPI accounts used for deposits
  - [`POST /api/v1/admin/payment-accounts`](#post-api-v1-admin-payment-accounts) — Add a UPI account (multipart, QR code required)
  - [`PATCH /api/v1/admin/payment-accounts/:id`](#patch-api-v1-admin-payment-accounts-id) — Update a UPI account (multipart, QR code optional)
  - [`DELETE /api/v1/admin/payment-accounts/:id`](#delete-api-v1-admin-payment-accounts-id) — Delete a UPI account
  - [`GET /api/v1/admin/notifications`](#get-api-v1-admin-notifications) — Sent notifications (one entry per broadcast)
  - [`POST /api/v1/admin/notifications`](#post-api-v1-admin-notifications) — Send to every customer, or to one customer with userId
  - [`PATCH /api/v1/admin/notifications/:id`](#patch-api-v1-admin-notifications-id) — Edit a notification (all copies of its broadcast)
  - [`DELETE /api/v1/admin/notifications/:id`](#delete-api-v1-admin-notifications-id) — Delete a broadcast (broadcast=false: only this copy)
  - [`GET /api/v1/admin/support-requests`](#get-api-v1-admin-support-requests) — Customer support requests
  - [`POST /api/v1/admin/support-requests/mark-read`](#post-api-v1-admin-support-requests-mark-read) — Mark support requests read (all, or the given ids)
- **Admin: exposure**
  - [`GET /api/v1/admin/draws/:drawId/exposure`](#get-api-v1-admin-draws-drawid-exposure) — Digit draw: cap per number and the numbers that would cost most (EXPOSURE_LIMIT_MODE)
  - [`GET /api/v1/admin/kubera-draws/:drawId/exposure`](#get-api-v1-admin-kubera-draws-drawid-exposure) — Kubera draw: cap per number and the numbers that would cost most
- **Admin: jobs**
  - [`GET /api/v1/admin/jobs`](#get-api-v1-admin-jobs) — Job schedule, mode and recent runs
  - [`POST /api/v1/admin/jobs/:name/run`](#post-api-v1-admin-jobs-name-run) — Run a job now (shadow = check only, live = do the work)
- **Admin: reports**
  - [`GET /api/v1/admin/dashboard`](#get-api-v1-admin-dashboard) — Dashboard of my role: operations / finance / approvals sections by permission, today’s draws and the daily trend (super admin also gets the original flat fields)
  - [`GET /api/v1/agent/dashboard`](#get-api-v1-agent-dashboard) — Agent dashboard: own customers, commission balance, payouts and daily trend
  - [`GET /api/v1/admin/draws/:drawId/bidding`](#get-api-v1-admin-draws-drawid-bidding) — Tickets sold per number/position/tier, with holds
  - [`GET /api/v1/admin/draws/:drawId/bidding.csv`](#get-api-v1-admin-draws-drawid-bidding-csv) — Bidding report as CSV
  - [`PUT /api/v1/admin/draws/:drawId/holds`](#put-api-v1-admin-draws-drawid-holds) — Hold tickets of a position/tier (0 removes; max = tickets sold)
  - [`GET /api/v1/admin/kubera-draws/:drawId/bidding`](#get-api-v1-admin-kubera-draws-drawid-bidding) — Kubera tickets sold per position and number
- **Admin: result sources**
  - [`GET /api/v1/admin/result-sources`](#get-api-v1-admin-result-sources) — Every lottery with its result source (official / random)
  - [`PUT /api/v1/admin/result-sources/:kind/:subCategoryId`](#put-api-v1-admin-result-sources-kind-subcategoryid) — Set where a lottery’s result comes from (super admin)
  - [`GET /api/v1/admin/draws/:drawId/result/source`](#get-api-v1-admin-draws-drawid-result-source) — Result source of a digit draw and its recorded draw
  - [`GET /api/v1/admin/kubera-draws/:drawId/result/source`](#get-api-v1-admin-kubera-draws-drawid-result-source) — Result source of a Kubera draw and its recorded draw
  - [`POST /api/v1/admin/draws/:drawId/result/random-draw`](#post-api-v1-admin-draws-drawid-result-random-draw) — Draw the random number of a house-game digit draw (once; recorded)
  - [`POST /api/v1/admin/kubera-draws/:drawId/result/random-draw`](#post-api-v1-admin-kubera-draws-drawid-result-random-draw) — Draw the random Kubera numbers of a draw (once; recorded)
- **Admin: results**
  - [`GET /api/v1/admin/draws/:drawId/result/preview`](#get-api-v1-admin-draws-drawid-result-preview) — What declaring this digit result would pay (read-only; nothing is changed)
  - [`GET /api/v1/admin/kubera-draws/:drawId/result/preview`](#get-api-v1-admin-kubera-draws-drawid-result-preview) — What declaring this Kubera result would pay (read-only; nothing is changed)
  - [`GET /api/v1/admin/draws/:drawId/result`](#get-api-v1-admin-draws-drawid-result) — Result, payout summary and winners of a digit draw
  - [`POST /api/v1/admin/draws/:drawId/result`](#post-api-v1-admin-draws-drawid-result) — Declare a digit result and pay the winners (without approvals.decide: queued for super admin approval, HTTP 202)
  - [`PUT /api/v1/admin/draws/:drawId/result`](#put-api-v1-admin-draws-drawid-result) — Correct a digit result: reverses the previous payout and pays the new winners
  - [`DELETE /api/v1/admin/draws/:drawId/result`](#delete-api-v1-admin-draws-drawid-result) — Delete a digit result and reverse its payout
  - [`GET /api/v1/admin/kubera-draws/:drawId/result`](#get-api-v1-admin-kubera-draws-drawid-result) — Result, payout summary and winners of a Kubera draw
  - [`POST /api/v1/admin/kubera-draws/:drawId/result`](#post-api-v1-admin-kubera-draws-drawid-result) — Declare a Kubera result and pay the winners (without approvals.decide: queued for super admin approval, HTTP 202)
  - [`PUT /api/v1/admin/kubera-draws/:drawId/result`](#put-api-v1-admin-kubera-draws-drawid-result) — Correct a Kubera result: reverses the previous payout and pays the new winners
  - [`DELETE /api/v1/admin/kubera-draws/:drawId/result`](#delete-api-v1-admin-kubera-draws-drawid-result) — Delete a Kubera result and reverse its payout
- **Admin: schedule**
  - [`GET /api/v1/admin/draw-templates`](#get-api-v1-admin-draw-templates) — Daily digit draw templates
  - [`POST /api/v1/admin/draw-templates`](#post-api-v1-admin-draw-templates) — Create a draw template
  - [`PATCH /api/v1/admin/draw-templates/:id`](#patch-api-v1-admin-draw-templates-id) — Update a draw template
  - [`DELETE /api/v1/admin/draw-templates/:id`](#delete-api-v1-admin-draw-templates-id) — Delete a draw template
  - [`GET /api/v1/admin/draws`](#get-api-v1-admin-draws) — Digit draws with result status and tickets sold
  - [`POST /api/v1/admin/draws`](#post-api-v1-admin-draws) — Create one digit draw
  - [`PATCH /api/v1/admin/draws/:id`](#patch-api-v1-admin-draws-id) — Change date/times of a draw without a result
  - [`DELETE /api/v1/admin/draws/:id`](#delete-api-v1-admin-draws-id) — Delete a draw without tickets or result
  - [`GET /api/v1/admin/kubera-draws`](#get-api-v1-admin-kubera-draws) — Kubera draws with result status and tickets sold
  - [`POST /api/v1/admin/kubera-draws/generate`](#post-api-v1-admin-kubera-draws-generate) — Create the 21 Kubera draws of a date
  - [`PATCH /api/v1/admin/kubera-draws/:id`](#patch-api-v1-admin-kubera-draws-id) — Change date/times of a Kubera draw without a result
  - [`DELETE /api/v1/admin/kubera-draws/:id`](#delete-api-v1-admin-kubera-draws-id) — Delete a Kubera draw without tickets or result
- **Admin: staff and roles**
  - [`GET /api/v1/admin/permissions`](#get-api-v1-admin-permissions) — Every permission, grouped for the role editor
  - [`GET /api/v1/admin/roles`](#get-api-v1-admin-roles) — Roles with their permissions and number of holders
  - [`POST /api/v1/admin/roles`](#post-api-v1-admin-roles) — Create a role
  - [`PATCH /api/v1/admin/roles/:id`](#patch-api-v1-admin-roles-id) — Rename a role or replace its permissions (super admin role: name only)
  - [`DELETE /api/v1/admin/roles/:id`](#delete-api-v1-admin-roles-id) — Delete a role nobody holds (system roles cannot be deleted)
  - [`GET /api/v1/admin/staff`](#get-api-v1-admin-staff) — All admin-panel accounts: admin rows (type admin) and staff accounts (type staff), with roles
  - [`POST /api/v1/admin/staff`](#post-api-v1-admin-staff) — Create a staff account (manager, finance …); a generated password is returned once
  - [`GET /api/v1/admin/staff/:id`](#get-api-v1-admin-staff-id) — One staff account
  - [`PATCH /api/v1/admin/staff/:id`](#patch-api-v1-admin-staff-id) — Edit name, contact, status or roles (disabling ends the sessions)
  - [`POST /api/v1/admin/staff/:id/reset-password`](#post-api-v1-admin-staff-id-reset-password) — Set a new password (or generate one, returned once); ends the sessions
  - [`PUT /api/v1/admin/admins/:id/roles`](#put-api-v1-admin-admins-id-roles) — Roles of an admin-table account (the admin table itself is not changed)
  - [`GET /api/v1/admin/audit-log`](#get-api-v1-admin-audit-log) — Audit log of admin changes (finance: money actions only)
- **Admin: wallet**
  - [`GET /api/v1/admin/deposits`](#get-api-v1-admin-deposits) — Deposit requests
  - [`PUT /api/v1/admin/deposits/:id`](#put-api-v1-admin-deposits-id) — Accept (credits the stored amount) or reject a pending deposit
  - [`GET /api/v1/admin/deposits/:id/proof`](#get-api-v1-admin-deposits-id-proof) — Download the payment proof of a deposit
  - [`GET /api/v1/admin/withdrawals`](#get-api-v1-admin-withdrawals) — Withdrawal requests
  - [`PUT /api/v1/admin/withdrawals/:id`](#put-api-v1-admin-withdrawals-id) — Complete (deducts winnings first, then wallet) or fail a pending withdrawal
- **Agent**
  - [`GET /api/v1/agent/tickets`](#get-api-v1-agent-tickets) — Tickets bought by my customers, one row per ticket line (format=csv for a file)
  - [`GET /api/v1/agent/buyers`](#get-api-v1-agent-buyers) — Who bought: one row per customer of mine with tickets, sales, winnings, last purchase
  - [`GET /api/v1/agent/users`](#get-api-v1-agent-users) — My customers
  - [`GET /api/v1/agent/price-tables`](#get-api-v1-agent-price-tables) — My digit price tables
  - [`GET /api/v1/agent/price-tables/:id`](#get-api-v1-agent-price-tables-id) — One of my digit price tables
  - [`PUT /api/v1/agent/price-tables/:id`](#put-api-v1-agent-price-tables-id) — Edit my prices and tiers
  - [`GET /api/v1/agent/kubera-prices`](#get-api-v1-agent-kubera-prices) — My Kubera prices
  - [`PATCH /api/v1/agent/kubera-prices/:id`](#patch-api-v1-agent-kubera-prices-id) — Edit my Kubera price
  - [`GET /api/v1/agent/commissions`](#get-api-v1-agent-commissions) — My commission rules (set by the admin)
  - [`GET /api/v1/agent/commission-report`](#get-api-v1-agent-commission-report) — My commission per draw/position/tier
  - [`GET /api/v1/agent/payouts`](#get-api-v1-agent-payouts) — My payouts
  - [`GET /api/v1/agent/transactions`](#get-api-v1-agent-transactions) — Wallet transactions of my customers (PHP Agent → User Management → Transactions)
- **Legacy app: auth**
  - [`POST /chakra/admin/auth/login`](#post-chakra-admin-auth-login) — Send a login OTP to an existing customer (the current app compares the returned OTP)
  - [`POST /chakra/admin/auth/signup`](#post-chakra-admin-auth-signup) — Register a customer (optional referral code) and send an OTP
- **Legacy app: catalogue**
  - [`POST /chakra/admin/auth/getBanners`](#post-chakra-admin-auth-getbanners) — Banners active today
  - [`POST /chakra/admin/auth/getDigitGames`](#post-chakra-admin-auth-getdigitgames) — Digit games with prices and the draws on sale
  - [`POST /chakra/admin/auth/get_digitgame_details`](#post-chakra-admin-auth-get-digitgame-details) — Draw times and prices of one digit game
  - [`POST /chakra/admin/auth/get_kubera_active_games`](#post-chakra-admin-auth-get-kubera-active-games) — The Kubera draw currently on sale with prices
  - [`POST /chakra/admin/auth/getStateLotteryGame`](#post-chakra-admin-auth-getstatelotterygame) — State lottery games (product hidden in the app)
  - [`POST /chakra/admin/auth/get_statelottery_details`](#post-chakra-admin-auth-get-statelottery-details) — Details of a state lottery game
  - [`POST /chakra/admin/auth/get_upi_details`](#post-chakra-admin-auth-get-upi-details) — UPI account to pay a deposit to (rotates by time slot)
  - [`GET /chakra/admin/auth/terms`](#get-chakra-admin-auth-terms) — Terms page (HTML)
  - [`GET /chakra/admin/auth/privacy_policy_url`](#get-chakra-admin-auth-privacy-policy-url) — Privacy page (HTML)
  - [`GET /chakra/admin/auth/legal_policy`](#get-chakra-admin-auth-legal-policy) — Legal policy page (HTML)
- **Legacy app: history**
  - [`POST /chakra/admin/auth/get_my_lotteries`](#post-chakra-admin-auth-get-my-lotteries) — Digit draws the customer played
  - [`POST /chakra/admin/auth/get_my_digits_lotteries_new`](#post-chakra-admin-auth-get-my-digits-lotteries-new) — Ticket detail of one draw (screen 1)
  - [`POST /chakra/admin/auth/get_my_digits_lotteries_last`](#post-chakra-admin-auth-get-my-digits-lotteries-last) — Ticket detail of one draw (screen 2)
  - [`POST /chakra/admin/auth/get_my_state_lotteries2`](#post-chakra-admin-auth-get-my-state-lotteries2) — State lottery tickets
  - [`POST /chakra/admin/auth/get_kubera_current_tickets`](#post-chakra-admin-auth-get-kubera-current-tickets) — Kubera tickets of the current draw
  - [`POST /chakra/admin/auth/get_kubera_all_tickets`](#post-chakra-admin-auth-get-kubera-all-tickets) — All Kubera tickets
  - [`POST /chakra/admin/auth/get_kubera_winning_tickets`](#post-chakra-admin-auth-get-kubera-winning-tickets) — Winning Kubera tickets of today
  - [`POST /chakra/admin/auth/get_kubera_today_tickets`](#post-chakra-admin-auth-get-kubera-today-tickets) — Kubera tickets of today
  - [`POST /chakra/admin/auth/get_draw_results_by_date`](#post-chakra-admin-auth-get-draw-results-by-date) — Digit and Kubera results of a date
  - [`POST /chakra/admin/auth/getResultHistory`](#post-chakra-admin-auth-getresulthistory) — Digit result history (PHP table, empty — 6.3)
  - [`POST /chakra/admin/auth/getStateLotteryResultHistory`](#post-chakra-admin-auth-getstatelotteryresulthistory) — State result history (PHP table, empty — 6.3)
  - [`POST /chakra/admin/auth/getNotification`](#post-chakra-admin-auth-getnotification) — Unread notifications
  - [`POST /chakra/admin/auth/get_notification_count`](#post-chakra-admin-auth-get-notification-count) — Number of unread notifications
  - [`GET /chakra/admin/auth/markNotificationsasread`](#get-chakra-admin-auth-marknotificationsasread) — Mark notifications read (the app sends GET ?user_id=)
  - [`POST /chakra/admin/auth/submit_support_request`](#post-chakra-admin-auth-submit-support-request) — Send a support message
- **Legacy app: purchases**
  - [`POST /chakra/admin/auth/submitdigitsPrizeSelection_new`](#post-chakra-admin-auth-submitdigitsprizeselection-new) — Buy 1D/2D/3D/4D tickets (charges the total sent by the app, PHP behaviour)
  - [`POST /chakra/admin/auth/add_kubera_tickets`](#post-chakra-admin-auth-add-kubera-tickets) — Buy Kubera tickets for one position
  - [`POST /chakra/admin/auth/submitstatePrizeSelection`](#post-chakra-admin-auth-submitstateprizeselection) — State lottery purchase — answers "not available" (D14)
- **Legacy app: wallet**
  - [`POST /chakra/admin/auth/get_profile`](#post-chakra-admin-auth-get-profile) — Profile, wallet, winnings and withdrawal totals
  - [`POST /chakra/admin/auth/edit_profile`](#post-chakra-admin-auth-edit-profile) — Change name and/or profile picture (multipart)
  - [`POST /chakra/admin/auth/get_transactions`](#post-chakra-admin-auth-get-transactions) — Wallet transactions of the customer
  - [`POST /chakra/admin/auth/add_bankaccount`](#post-chakra-admin-auth-add-bankaccount) — Add the bank account
  - [`POST /chakra/admin/auth/update_bankaccount`](#post-chakra-admin-auth-update-bankaccount) — Update the bank account
  - [`POST /chakra/admin/auth/get_bank_details`](#post-chakra-admin-auth-get-bank-details) — The bank account
  - [`POST /chakra/admin/auth/recharge_request`](#post-chakra-admin-auth-recharge-request) — Deposit request with payment proof (multipart)
  - [`POST /chakra/admin/auth/withdraw_request`](#post-chakra-admin-auth-withdraw-request) — Withdrawal request
- **System**
  - [`GET /health`](#get-health) — Liveness check (no database access)
  - [`GET /ready`](#get-ready) — Readiness check (database reachable)
  - [`GET /metrics`](#get-metrics) — Prometheus metrics (Bearer METRICS_TOKEN, or loopback only)

## Auth

<a id="post-api-v1-auth-customer-signup"></a>
### POST `/api/v1/auth/customer/signup`

Register a customer and send a signup OTP

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/auth/customer/signup` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 2; max length 100 |
| `mobile` | string | yes | pattern `^[6-9]\d{9}$` |
| `referralCode` | string | no | max length 50 |

Example:

```json
{
  "name": "Sample Name",
  "mobile": "9876543210"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "userId": 483,
    "otp": {
      "sentTo": "******0002",
      "expiresInSeconds": 300,
      "resendAfterSeconds": 0
    }
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "MOBILE_EXISTS",
    "message": "Mobile number already exists",
    "requestId": "00eb85cc-b7d4-419e-a73e-45ddac49eeca"
  }
}
```

---

<a id="post-api-v1-auth-customer-otp"></a>
### POST `/api/v1/auth/customer/otp`

Send a login OTP to an existing customer

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/auth/customer/otp` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `mobile` | string | yes | pattern `^[6-9]\d{9}$` |

Example:

```json
{
  "mobile": "9876543210"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "sentTo": "******8843",
    "expiresInSeconds": 300,
    "resendAfterSeconds": 60
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "mobile",
        "message": "Enter a valid 10-digit mobile number"
      }
    ],
    "requestId": "8fe39cba-b91a-450b-8661-6bd065e912e0"
  }
}
```

---

<a id="post-api-v1-auth-customer-otp-verify"></a>
### POST `/api/v1/auth/customer/otp/verify`

Verify the OTP and receive tokens

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/auth/customer/otp/verify` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `mobile` | string | yes | pattern `^[6-9]\d{9}$` |
| `otp` | string | yes | pattern `^\d{4,8}$` |
| `deviceId` | string | no | max length 100 |

Example:

```json
{
  "mobile": "9876543210",
  "otp": "123456"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "accessToken": "<token>",
    "refreshToken": "<token>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "refreshExpiresIn": 2592000,
    "user": {
      "id": 483,
      "name": "Sample Name",
      "mobile": "9876543210",
      "agentId": null
    }
  }
}
```

**Error example — HTTP 401**

```json
{
  "success": false,
  "error": {
    "code": "INVALID_OTP",
    "message": "Invalid OTP",
    "requestId": "a64bb4c3-4fa2-476f-9f6e-90f4762d7aae"
  }
}
```

---

<a id="post-api-v1-auth-staff-login"></a>
### POST `/api/v1/auth/staff/login`

Admin, staff (manager / finance) or agent login with username and password

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/auth/staff/login` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `username` | string | yes | min length 1; max length 255 |
| `password` | string | yes | min length 1; max length 255 |
| `deviceId` | string | no | max length 100 |

Example:

```json
{
  "username": "Sample Name",
  "password": "••••••"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "accessToken": "<token>",
    "refreshToken": "<token>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "refreshExpiresIn": 2592000,
    "staff": {
      "type": "agent",
      "id": 105,
      "name": "Sample Name",
      "role": "agent",
      "roles": [],
      "permissions": [],
      "mustChangePassword": "••••••"
    }
  }
}
```

**Error example — HTTP 401**

```json
{
  "success": false,
  "error": {
    "code": "INVALID_CREDENTIALS",
    "message": "Invalid username or password",
    "requestId": "3b3e8689-ab1f-46af-95b9-f3452191193e"
  }
}
```

---

<a id="post-api-v1-auth-staff-password"></a>
### POST `/api/v1/auth/staff/password`

Change my own password (admin, staff or agent); ends my other sessions and returns new tokens

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/auth/staff/password` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `currentPassword` | string | yes | min length 1; max length 255 |
| `newPassword` | string | yes | min length 10; max length 100; pattern `[A-Za-z]` |

Example:

```json
{
  "currentPassword": "••••••",
  "newPassword": "••••••"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "accessToken": "<token>",
    "refreshToken": "<token>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "refreshExpiresIn": 2592000
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "currentPassword",
        "message": "The current password is not correct"
      }
    ],
    "requestId": "0ba21536-63b8-4cc3-9041-d3fa3dad491a"
  }
}
```

---

<a id="post-api-v1-auth-refresh"></a>
### POST `/api/v1/auth/refresh`

Exchange a refresh token for a new token pair (rotation); web panel: header X-Session-Mode: cookie, token read from the HttpOnly cookie

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/auth/refresh` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `refreshToken` | string | yes | min length 20; max length 200 |

Example:

```json
{
  "refreshToken": "<token>"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "accessToken": "<token>",
    "refreshToken": "<token>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "refreshExpiresIn": 2592000
  }
}
```

**Error example — HTTP 401**

```json
{
  "success": false,
  "error": {
    "code": "TOKEN_REUSED",
    "message": "Session is no longer valid, please log in again",
    "requestId": "83419c98-804c-401f-8c19-38ec816aee4f"
  }
}
```

---

<a id="post-api-v1-auth-logout"></a>
### POST `/api/v1/auth/logout`

Revoke a refresh token

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/auth/logout` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `refreshToken` | string | yes | min length 20; max length 200 |

Example:

```json
{
  "refreshToken": "<token>"
}
```

**Response — HTTP 204**


---

<a id="get-api-v1-auth-session"></a>
### GET `/api/v1/auth/session`

Identity of the current access token (admin and staff: with roles and permissions)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/auth/session` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "type": "staff",
    "id": 166,
    "role": "staff",
    "name": "Sample Name",
    "roles": [
      {
        "id": 2,
        "key": "manager",
        "name": "Sample Name"
      },
      {
        "id": 3,
        "key": "finance",
        "name": "Sample Name"
      }
    ],
    "permissions": [
      "dashboard.operations",
      "dashboard.finance"
    ],
    "mustChangePassword": "••••••"
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 401**

```json
{
  "success": false,
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Authentication required",
    "requestId": "50845c16-47a0-44b7-8598-17c745cf1425"
  }
}
```

---

## Catalogue

<a id="get-api-v1-categories"></a>
### GET `/api/v1/categories`

Game sub-categories (e.g. Kerala / Dear / Shurabi lottery)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/categories` |
| Auth | None |
| Headers | — |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `category` | enum | no | one of `digits`, `state`, `kubera`; default `"digits"` |

**Response — HTTP 200**

Request: `GET /api/v1/categories?category=digits`

```json
{
  "success": true,
  "data": [
    {
      "id": 6,
      "name": "Sample Name"
    },
    {
      "id": 7,
      "name": "Sample Name"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-digit-games"></a>
### GET `/api/v1/digit-games`

Active digit game per sub-category, with prices for the caller

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/digit-games` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "drawId": 1722,
      "subCategoryId": 7,
      "name": "Sample Name",
      "drawDate": "2026-10-30",
      "drawTime": "13:05:00",
      "booking": {
        "opensAt": "2026-10-30 08:00:00",
        "closesAt": "2026-10-30 12:55:00",
        "open": true
      },
      "prices": {
        "oneD": {
          "ticketPrice": "15",
          "winAmount": "100"
        },
        "twoD": {
          "ticketPrice": "15",
          "winAmount": "100"
        },
        "threeD": [
          {
            "priceId": 13,
            "name": "Sample Name",
            "ticketPrice": "70",
            "winAmounts": {
              "C": "100",
              "BC": "1000",
              "ABC": "30000"
            }
          },
          {
            "priceId": 15,
            "name": "Sample Name",
            "ticketPrice": "35",
            "winAmounts": {
              "C": "50",
              "BC": "500",
              "ABC": "15000"
            }
          }
        ],
        "fourD": [
          {
            "priceId": 11,
            "name": "Sample Name",
            "ticketPrice": "25",
            "winAmounts": {
              "D": "100",
              "CD": "1000",
              "BCD": "10000",
              "ABCD": "100000"
            }
          }
        ]
      }
    },
    {
      "drawId": 1726,
      "subCategoryId": 8,
      "name": "Sample Name",
      "drawDate": "2026-10-30",
      "drawTime": "12:20:00",
      "booking": {
        "opensAt": "2026-10-30 10:25:00",
        "closesAt": "2026-10-30 12:10:00",
        "open": true
      },
      "prices": {
        "oneD": {
          "ticketPrice": "13",
          "winAmount": "100"
        },
        "twoD": {
          "ticketPrice": "13",
          "winAmount": "1000"
        },
        "threeD": [
          {
            "priceId": 11,
            "name": "Sample Name",
            "ticketPrice": "70",
            "winAmounts": {
              "C": "100",
              "BC": "1000",
              "ABC": "30000"
            }
          },
          {
            "priceId": 20,
            "name": "Sample Name",
            "ticketPrice": "35",
            "winAmounts": {
              "C": "50",
              "BC": "500",
              "ABC": "15000"
            }
          }
        ],
        "fourD": [
          {
            "priceId": 9,
            "name": "Sample Name",
            "ticketPrice": "25",
            "winAmounts": {
              "D": "0",
              "CD": "0",
              "BCD": "0",
              "ABCD": "100000"
            }
          }
        ]
      }
    }
  ]
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 401**

```json
{
  "success": false,
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Authentication required",
    "requestId": "ca3f43fd-6222-46b9-8d03-9788bbc51bd9"
  }
}
```

---

<a id="get-api-v1-digit-games-subcategoryid-draws"></a>
### GET `/api/v1/digit-games/:subCategoryId/draws`

Draw timings offered for booking in a sub-category

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/digit-games/:subCategoryId/draws` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `subCategoryId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "drawId": 1722,
      "drawDate": "2026-10-30",
      "drawTime": "13:05:00",
      "booking": {
        "opensAt": "2026-10-30 08:00:00",
        "closesAt": "2026-10-30 12:55:00",
        "open": true
      }
    },
    {
      "drawId": 1723,
      "drawDate": "2026-10-30",
      "drawTime": "18:05:00",
      "booking": {
        "opensAt": "2026-10-30 13:05:00",
        "closesAt": "2026-10-30 17:55:00",
        "open": false
      }
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-kubera-games-active"></a>
### GET `/api/v1/kubera-games/active`

Next Kubera draw open for booking (null when none)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/kubera-games/active` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 4518,
    "subCategoryId": 2,
    "drawDate": "2026-10-30",
    "drawTime": "10:20:00",
    "booking": {
      "opensAt": "2026-10-29 19:40:00",
      "closesAt": "2026-10-30 10:17:00",
      "open": true
    },
    "positions": [
      "A",
      "B"
    ],
    "ticketPrice": "14.00",
    "winAmount": "150.00"
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 401**

```json
{
  "success": false,
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Authentication required",
    "requestId": "781fd39d-9fdb-4f48-b6ed-3497e3fd4e37"
  }
}
```

---

<a id="get-api-v1-state-lotteries"></a>
### GET `/api/v1/state-lotteries`

State lotteries with upcoming draws (product currently dormant)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/state-lotteries` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": []
}
```

---

<a id="get-api-v1-state-lotteries-subcategoryid-draws"></a>
### GET `/api/v1/state-lotteries/:subCategoryId/draws`

Upcoming state lottery draws of a sub-category

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/state-lotteries/:subCategoryId/draws` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `subCategoryId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": []
}
```

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Unknown state lottery",
    "requestId": "dd241f6e-e8c0-4ca0-9c6f-a7635c148e63"
  }
}
```

---

## Content

<a id="get-api-v1-banners"></a>
### GET `/api/v1/banners`

Banners active today

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/banners` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 3,
      "title": "Just now ",
      "imageUrl": "https://chakrayudha.in/chakra/admin/uploads/banners/download1.jpeg",
      "description": "Waiting for your reply "
    },
    {
      "id": 4,
      "title": "Ticket ",
      "imageUrl": "https://chakrayudha.in/chakra/admin/uploads/banners/banner_one1.jpg",
      "description": "Money maker "
    }
  ]
}
```

---

<a id="get-api-v1-content-page"></a>
### GET `/api/v1/content/:page`

Policy page as HTML (terms, privacy, legal)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/content/:page` |
| Auth | None |
| Headers | — |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `page` | enum | one of `terms`, `privacy`, `legal` |

**Response — HTTP 200**

`text/html; charset=utf-8`

```
 <!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Legal Policy</title>

  <style>
    body {
      font-family: Arial, sans-serif;
      background-color: #f8f8f8;
      margin: 0;
      padding: 20px;
      color: #333;
    }

    .container {
      max-width: 700px;
      margin
…
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "page",
        "message": "Invalid option: expected one of \"terms\"|\"privacy\"|\"legal\""
      }
    ],
    "requestId": "6be15b5f-d516-4084-9c8c-f0d90e65e157"
  }
}
```

---

## Me

<a id="get-api-v1-me"></a>
### GET `/api/v1/me`

My profile and balances

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 485,
    "name": "Sample Name",
    "mobile": "9876543210",
    "agentId": null,
    "profileImageUrl": null,
    "balances": {
      "wallet": "50.00",
      "winnings": "0.00",
      "withdrawable": "50.00"
    },
    "withdrawals": {
      "total": "0.00",
      "today": "0.00"
    }
  }
}
```

---

<a id="patch-api-v1-me"></a>
### PATCH `/api/v1/me`

Update my name and profile picture (multipart: name, profileImage?)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/me` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: multipart/form-data` |

**Request body** (multipart form)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 2; max length 100 |
| `profileImage` | string | no | — |

Example fields:

```json
{
  "name": "Sample Name"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "name": "Sample Name"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "name",
        "message": "Too small: expected string to have >=2 characters"
      }
    ],
    "requestId": "5eb47f47-f1c8-466b-a360-356e26e02ecb"
  }
}
```

---

<a id="get-api-v1-me-transactions"></a>
### GET `/api/v1/me/transactions`

My transactions

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/transactions` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `type` | enum | no | one of `Ticket Purchase`, `Withdrawal`, `Recharge` |
| `status` | enum | no | one of `Completed`, `Pending`, `Failed` |

**Response — HTTP 200**

Request: `GET /api/v1/me/transactions?type=Withdrawal&limit=1`

```json
{
  "success": true,
  "data": [
    {
      "id": 856,
      "reference": "TXN1A1EEB869E40001B96CD5",
      "type": "Withdrawal",
      "amount": "500.00",
      "status": "Failed",
      "date": "2026-11-18 18:23:45"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 1,
    "total": 1,
    "totalPages": 1
  }
}
```

---

<a id="get-api-v1-me-bank-account"></a>
### GET `/api/v1/me/bank-account`

My payout bank account

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/bank-account` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "accountHolderName": "Sample Name",
    "accountNumberMasked": "****9012",
    "ifsc": "SBIN0001234",
    "upiId": "sample@okaxis",
    "email": "user@example.com"
  }
}
```

---

<a id="put-api-v1-me-bank-account"></a>
### PUT `/api/v1/me/bank-account`

Create or update my payout bank account

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/me/bank-account` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `accountHolderName` | string | yes | min length 2; max length 100 |
| `accountNumber` | string | yes | pattern `^\d{9,17}$` |
| `ifsc` | string | yes | — |
| `upiId` | string | yes | pattern `^[\w.-]{2,}@[a-zA-Z]{2,}$` |
| `email` | string | yes | email |

Example:

```json
{
  "accountHolderName": "Sample Name",
  "accountNumber": "000011112222",
  "ifsc": "SBIN0001234",
  "upiId": "sample@okaxis",
  "email": "user@example.com"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "saved": true,
    "created": true
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "accountNumber",
        "message": "Account number has 9-17 digits"
      },
      {
        "path": "ifsc",
        "message": "Invalid IFSC code"
      }
    ],
    "requestId": "798138f1-46ce-4745-83e0-fe33ff852d6d"
  }
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-me-tickets-digits"></a>
### GET `/api/v1/me/tickets/digits`

My digit tickets, one entry per draw

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/tickets/digits` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "drawId": 3,
      "subCategoryId": 7,
      "name": "Sample Name",
      "drawDate": "2025-11-17",
      "drawTime": "17:52:00",
      "lines": 5,
      "tickets": 7,
      "spent": "91.00",
      "winnings": "161200.00",
      "winningNumber": "2224",
      "status": "won"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

---

<a id="get-api-v1-me-tickets-digits-drawid"></a>
### GET `/api/v1/me/tickets/digits/:drawId`

My lines in one draw with result and winnings

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/tickets/digits/:drawId` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 3,
    "drawDate": "2025-11-17",
    "drawTime": "17:52:00",
    "drawNo": "3170112025000",
    "winningNumber": "2224",
    "totalWinnings": "161200.00",
    "lines": [
      {
        "id": 4761,
        "type": "1D",
        "position": "A",
        "number": "2",
        "count": 2,
        "unitPrice": "13.00",
        "priceId": null,
        "winningAmount": "200.00",
        "status": "won"
      },
      {
        "id": 4762,
        "type": "1D",
        "position": "B",
        "number": "9",
        "count": 1,
        "unitPrice": "13.00",
        "priceId": null,
        "winningAmount": "0.00",
        "status": "lost"
      }
    ]
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "No tickets for this draw",
    "requestId": "0ba34ec7-0b02-4e4f-b776-b54af05e359a"
  }
}
```

---

<a id="get-api-v1-me-tickets-kubera"></a>
### GET `/api/v1/me/tickets/kubera`

My Kubera lines with status (scope: all, today, winning)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/tickets/kubera` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `scope` | enum | no | one of `all`, `today`, `winning`; default `"all"` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 604,
      "drawId": 50,
      "drawDate": "2025-10-25",
      "drawTime": "13:17:00",
      "position": "B",
      "number": "9",
      "count": 1,
      "amount": "13.00",
      "winningAmount": "0.00",
      "status": "lost",
      "purchasedAt": "2025-10-25 12:40:00"
    },
    {
      "id": 603,
      "drawId": 50,
      "drawDate": "2025-10-25",
      "drawTime": "13:17:00",
      "position": "A",
      "number": "6",
      "count": 2,
      "amount": "26.00",
      "winningAmount": "200.00",
      "status": "won",
      "purchasedAt": "2025-10-25 12:40:00"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20
  }
}
```

---

<a id="get-api-v1-me-notifications"></a>
### GET `/api/v1/me/notifications`

My unread notifications

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/notifications` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 830,
      "title": "New",
      "message": "Third",
      "sentAt": "2026-11-03 10:00:00"
    }
  ]
}
```

---

<a id="get-api-v1-me-notifications-unread-count"></a>
### GET `/api/v1/me/notifications/unread-count`

Number of unread notifications

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/notifications/unread-count` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "count": 1
  }
}
```

---

<a id="post-api-v1-me-notifications-read-all"></a>
### POST `/api/v1/me/notifications/read-all`

Mark all my notifications as read

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/me/notifications/read-all` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "updated": 1
  }
}
```

---

<a id="post-api-v1-me-support-requests"></a>
### POST `/api/v1/me/support-requests`

Send a message to support

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/me/support-requests` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `message` | string | yes | min length 1; max length 1000 |

Example:

```json
{
  "message": "Hi"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 88
  }
}
```

---

## Orders

<a id="post-api-v1-orders-digits"></a>
### POST `/api/v1/orders/digits`

Buy digit tickets (1D/2D/3D/4D) for one draw

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/orders/digits` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json`<br>`Idempotency-Key: <uuid>` (required) |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `drawId` | integer | yes | — |
| `lines` | object[] | yes | min 1 items; max 1000 items |
| `lines[].type` | enum | yes | one of `1D`, `2D`, `3D`, `4D` |
| `lines[].position` | string | yes | — |
| `lines[].number` | string | yes | pattern `^\d+$` |
| `lines[].count` | integer | yes | min 1; max 9999 |
| `lines[].priceId` | integer | no | 3d_id / 4d_id of the chosen tier (3D/4D only) |
| `expectedTotal` | string | no | pattern `^\d+(\.\d{1,2})?$`; Total shown to the user; the order is refused with 409 PRICE_CHANGED if it differs |

Example:

```json
{
  "drawId": 1722,
  "lines": [
    {
      "type": "1D",
      "position": "A",
      "number": "5",
      "count": 2
    },
    {
      "type": "2D",
      "position": "BC",
      "number": "12",
      "count": 1
    },
    {
      "type": "3D",
      "position": "ABC",
      "number": "123",
      "count": 1,
      "priceId": 10
    },
    {
      "type": "4D",
      "position": "ABCD",
      "number": "4321",
      "count": 2,
      "priceId": 8
    }
  ],
  "expectedTotal": "124"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "transactionId": "TXN1A1EEB7466F00077067E8",
    "drawId": 1722,
    "drawNo": "1722301020260800",
    "total": "124.00",
    "ticketCount": 6,
    "wallet": {
      "before": "1000.00",
      "after": "876.00"
    },
    "lines": [
      {
        "type": "1D",
        "position": "A",
        "number": "5",
        "count": 2,
        "priceId": null,
        "unitPrice": "13.00",
        "lineTotal": "26.00"
      },
      {
        "type": "2D",
        "position": "BC",
        "number": "12",
        "count": 1,
        "priceId": null,
        "unitPrice": "13.00",
        "lineTotal": "13.00"
      }
    ]
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "IDEMPOTENCY_KEY_REUSED",
    "message": "This Idempotency-Key was already used for a different request",
    "requestId": "1de4a3a4-66af-4416-9dfc-8cedb328fd85"
  }
}
```

---

<a id="post-api-v1-orders-kubera"></a>
### POST `/api/v1/orders/kubera`

Buy Kubera tickets (one or more positions, atomic)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/orders/kubera` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json`<br>`Idempotency-Key: <uuid>` (required) |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `drawId` | integer | yes | — |
| `lines` | object[] | yes | min 1 items; max 1000 items |
| `lines[].position` | enum | yes | one of `A`, `B`, `C`, `D`, `E`, `F`, `G`, `H`, `I`, `J` |
| `lines[].number` | string | yes | pattern `^\d$` |
| `lines[].count` | integer | yes | min 1; max 9999 |
| `expectedTotal` | string | no | pattern `^\d+(\.\d{1,2})?$`; Total shown to the user; the order is refused with 409 PRICE_CHANGED if it differs |

Example:

```json
{
  "drawId": 4518,
  "lines": [
    {
      "position": "A",
      "number": "1",
      "count": 2
    },
    {
      "position": "B",
      "number": "2",
      "count": 1
    },
    {
      "position": "J",
      "number": "0",
      "count": 1
    }
  ],
  "expectedTotal": "52.00"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "transactionId": "TXN1A1EEB7522600096A6C64",
    "drawId": 4518,
    "total": "52.00",
    "ticketCount": 4,
    "wallet": {
      "before": "1000.00",
      "after": "948.00"
    },
    "lines": [
      {
        "position": "A",
        "number": "1",
        "count": 2,
        "unitPrice": "13.00",
        "lineTotal": "26.00"
      },
      {
        "position": "B",
        "number": "2",
        "count": 1,
        "unitPrice": "13.00",
        "lineTotal": "13.00"
      }
    ]
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "BOOKING_CLOSED",
    "message": "Booking is not open for this draw",
    "details": {
      "opensAt": "2026-10-29 19:40:00",
      "closesAt": "2026-10-30 10:17:00"
    },
    "requestId": "25c0d1b0-ea85-47f6-be32-dde18bbd088c"
  }
}
```

---

## Payback

<a id="get-api-v1-admin-payback-target"></a>
### GET `/api/v1/admin/payback/target`

Payback target per game (percent of sales)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/payback/target` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` or `dashboard.finance` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "targets": {
      "1D": 70,
      "2D": 70,
      "3D": 70,
      "4D": 70,
      "KUBERA": 70
    }
  }
}
```

---

<a id="get-api-v1-agent-payback-target"></a>
### GET `/api/v1/agent/payback/target`

Payback limit for my own prize tables, and the admin prizes my customers are paid for 1D, 2D and Kubera

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/payback/target` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "targets": {
      "1D": 70,
      "2D": 70,
      "3D": 70,
      "4D": 70,
      "KUBERA": 70
    },
    "adminPrizes": {
      "digits": {
        "6": {
          "win1d": "100",
          "win2d": "1000"
        },
        "7": {
          "win1d": "100",
          "win2d": "1000"
        },
        "8": {
          "win1d": "100",
          "win2d": "1000"
        }
      },
      "kubera": {
        "2": "100.00"
      }
    }
  }
}
```

**Error example — HTTP 403**

```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "You do not have access to this resource",
    "requestId": "7898facd-bffb-42e5-b2c4-460b9008a9f8"
  }
}
```

---

<a id="get-api-v1-admin-payback-review"></a>
### GET `/api/v1/admin/payback/review`

Every prize table (admin and agents) with its payback, status and prizes for the target

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/payback/review` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` or `dashboard.finance` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
"{\"success\":true,\"data\":{\"targets\":{\"1D\":70,\"2D\":70,\"3D\":70,\"4D\":70,\"KUBERA\":70},\"rows\":[{\"owner\":{\"agentId\":0,\"name\":\"Admin defaults\"},\"kind\":\"digits\",\"tableId\":6,\"subCategoryId\":6,\"lottery\":\"kerala lottery\",\"games\":[{\"path\":\"win1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"own\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":[\"91\"],\"suggestedPrice\":null},{\"path\":\"win2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"own\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":[\"910\"],\"suggestedPrice\":null},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"120\",\"prizes\":[\"500000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":64.2,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":0,\"name\":\"Admin defaults\"},\"kind\":\"digits\",\"tableId\":7,\"subCategoryId\":7,\"lottery\":\"Dear lottery\",\"games\":[{\"path\":\"win1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"own\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":[\"91\"],\"suggestedPrice\":null},{\"path\":\"win2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"own\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":[\"910\"],\"suggestedPrice\":null},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"100000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":148,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":[\"47000\",\"4700\",\"470\",\"47\"],\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":0,\"name\":\"Admin defaults\"},\"kind\":\"digits\",\"tableId\":8,\"subCategoryId\":8,\"lottery\":\"shurabi lottery\",\"games\":[{\"path\":\"win1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"own\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":[\"91\"],\"suggestedPrice\":null},{\"path\":\"win2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"own\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":[\"910\"],\"suggestedPrice\":null},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"100000\",\"0\",\"0\",\"0\"],\"prizeSource\":\"own\",\"payback\":40,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":5,\"name\":\"Agent 5 (deleted)\"},\"kind\":\"digits\",\"tableId\":11,\"subCategoryId\":6,\"lottery\":\"kerala lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"120\",\"prizes\":[\"500000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":64.2,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":8,\"name\":\"Mahesh Agent\"},\"kind\":\"digits\",\"tableId\":9,\"subCategoryId\":6,\"lottery\":\"kerala lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"14\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":71.4,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"14\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":71.4,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D tier 1\",\"price\":\"80\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":60,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D tier 1\",\"price\":\"120\",\"prizes\":[\"100000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":30.8,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":8,\"name\":\"Mahesh Agent\"},\"kind\":\"digits\",\"tableId\":10,\"subCategoryId\":7,\"lottery\":\"Dear lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"15\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":66.7,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"15\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":66.7,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"100000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":148,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":[\"47000\",\"4700\",\"470\",\"47\"],\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":9,\"name\":\"Great khali\"},\"kind\":\"digits\",\"tableId\":15,\"subCategoryId\":6,\"lottery\":\"kerala lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"120\",\"prizes\":[\"500000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":64.2,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":9,\"name\":\"Great khali\"},\"kind\":\"digits\",\"tableId\":16,\"subCategoryId\":7,\"lottery\":\"Dear lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"100000\",\"\",\"\",\"\"],\"prizeSource\":\"own\",\"payback\":40,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":9,\"name\":\"Great khali\"},\"kind\":\"digits\",\"tableId\":17,\"subCategoryId\":8,\"lottery\":\"shurabi lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"100000\",\"\",\"\",\"\"],\"prizeSource\":\"own\",\"payback\":40,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":10,\"name\":\"Agent 10 (deleted)\"},\"kind\":\"digits\",\"tableId\":12,\"subCategoryId\":6,\"lottery\":\"kerala lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"100\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":10,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"120\",\"prizes\":[\"500000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":64.2,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":10,\"name\":\"Agent 10 (deleted)\"},\"kind\":\"digits\",\"tableId\":14,\"subCategoryId\":7,\"lottery\":\"Dear lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"28000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":65.7,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"14000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":65.7,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"90000\",\"\",\"\",\"\"],\"prizeSource\":\"own\",\"payback\":36,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":10,\"name\":\"Agent 10 (deleted)\"},\"kind\":\"digits\",\"tableId\":13,\"subCategoryId\":8,\"lottery\":\"shurabi lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"28000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":65.7,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"14000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":65.7,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"90000\",\"\",\"\",\"\"],\"prizeSource\":\"own\",\"payback\":36,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":11,\"name\":\"Test Agent\"},\"kind\":\"digits\",\"tableId\":18,\"subCategoryId\":6,\"lottery\":\"kerala lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"120\",\"prizes\":[\"500000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":64.2,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":11,\"name\":\"Test Agent\"},\"kind\":\"digits\",\"tableId\":19,\"subCategoryId\":7,\"lottery\":\"Dear lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"100000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":148,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":[\"47000\",\"4700\",\"470\",\"47\"],\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":11,\"name\":\"Test Agent\"},\"kind\":\"digits\",\"tableId\":20,\"subCategoryId\":8,\"lottery\":\"shurabi lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"100000\",\"0\",\"0\",\"0\"],\"prizeSource\":\"own\",\"payback\":40,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":12,\"name\":\"chilambarasan\"},\"kind\":\"digits\",\"tableId\":21,\"subCategoryId\":6,\"lottery\":\"kerala lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"120\",\"prizes\":[\"500000\",\"10000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":64.2,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":12,\"name\":\"chilambarasan\"},\"kind\":\"digits\",\"tableId\":22,\"subCategoryId\":7,\"lottery\":\"Dear lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"price2d\",\"game\":\"2D\",\"label\":\"2D\",\"price\":\"13\",\"prizes\":[\"1000\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"suggestedPrizes\":null,\"suggestedPrice\":\"15\"},{\"path\":\"tiers3d.0.winAbc\",\"game\":\"3D\",\"label\":\"3D 3d diamond\",\"price\":\"70\",\"prizes\":[\"30000\",\"1000\",\"100\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers3d.1.winAbc\",\"game\":\"3D\",\"label\":\"3D platinum\",\"price\":\"35\",\"prizes\":[\"15000\",\"500\",\"50\"],\"prizeSource\":\"own\",\"payback\":68.6,\"target\":70,\"status\":\"on_target\",\"suggestedPrizes\":null,\"suggestedPrice\":null},{\"path\":\"tiers4d.0.winAbcd\",\"game\":\"4D\",\"label\":\"4D 4d diamond\",\"price\":\"25\",\"prizes\":[\"100000\",\"0\",\"0\",\"0\"],\"prizeSource\":\"own\",\"payback\":40,\"target\":70,\"status\":\"below\",\"suggestedPrizes\":null,\"suggestedPrice\":null}]},{\"owner\":{\"agentId\":12,\"name\":\"chilambarasan\"},\"kind\":\"digits\",\"tableId\":23,\"subCategoryId\":8,\"lottery\":\"shurabi lottery\",\"games\":[{\"path\":\"price1d\",\"game\":\"1D\",\"label\":\"1D\",\"price\":\"13\",\"prizes\":[\"100\"],\"prizeSource\":\"admin\",\"payback\":76.9,\"target\":70,\"status\":\"above\",\"su"
```

---

<a id="get-api-v1-admin-payback-actual"></a>
### GET `/api/v1/admin/payback/actual`

Actual payback of declared draws: sales, winnings, agent commission and profit by day, game, lottery or agent

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/payback/actual` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `dashboard.finance` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date; default 29 days before `to` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date; default today; at most 366 days after `from` |
| `group` | enum | no | one of `day`, `game`, `lottery`, `agent`; default `"day"` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/payback/actual?from=2025-11-18&to=2026-11-18&group=game`

```json
{
  "success": true,
  "data": {
    "from": "2025-11-18",
    "to": "2026-11-18",
    "group": "game",
    "target": 70,
    "totals": {
      "tickets": 10015,
      "sales": "9845777.00",
      "winnings": "4591900.00",
      "commission": "230145.00",
      "profit": "5023732.00",
      "paybackPercent": 46.6,
      "commissionPercent": 2.3,
      "marginPercent": 51,
      "target": 70,
      "aboveTarget": false
    },
    "pendingSales": "14015663.00",
    "rows": [
      {
        "key": "1D",
        "label": "1D",
        "tickets": 5390,
        "sales": "6461521.00",
        "winnings": "52900.00",
        "commission": "8716.00",
        "profit": "6399905.00",
        "paybackPercent": 0.8,
        "commissionPercent": 0.1,
        "marginPercent": 99,
        "target": 70,
        "aboveTarget": false
      },
      {
        "key": "3D",
        "label": "3D",
        "tickets": 1408,
        "sales": "2279314.00",
        "winnings": "1107600.00",
        "commission": "53014.00",
        "profit": "1118700.00",
        "paybackPercent": 48.6,
        "commissionPercent": 2.3,
        "marginPercent": 49.1,
        "target": 70,
        "aboveTarget": false
      }
    ]
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 422**

Request: `GET /api/v1/admin/payback/actual?from=2024-01-01&to=2026-01-01`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "to",
        "message": "At most 366 days per report"
      }
    ],
    "requestId": "68c156b4-bd9c-4795-95e0-404e037b4c41"
  }
}
```

---

## Results

<a id="get-api-v1-results-digits"></a>
### GET `/api/v1/results/digits`

Digit results of a day (null number = not declared yet)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/results/digits` |
| Auth | None |
| Headers | — |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `date` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$` |

**Response — HTTP 200**

Request: `GET /api/v1/results/digits?date=2025-11-17`

```json
{
  "success": true,
  "data": [
    {
      "name": "Sample Name",
      "drawDate": "2025-11-17",
      "drawTime": "10:07:00",
      "winningNumber": null
    },
    {
      "name": "Sample Name",
      "drawDate": "2025-11-17",
      "drawTime": "12:07:00",
      "winningNumber": null
    }
  ]
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 422**

Request: `GET /api/v1/results/digits?date=bad`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "date",
        "message": "Use YYYY-MM-DD"
      }
    ],
    "requestId": "dbcbb1af-5de7-419f-9219-4e28464d37a3"
  }
}
```

---

<a id="get-api-v1-results-kubera"></a>
### GET `/api/v1/results/kubera`

Kubera results of a day

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/results/kubera` |
| Auth | None |
| Headers | — |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `date` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$` |

**Response — HTTP 200**

Request: `GET /api/v1/results/kubera?date=2025-10-25`

```json
{
  "success": true,
  "data": [
    {
      "drawId": 43,
      "name": "Sample Name",
      "drawDate": "2025-10-25",
      "drawTime": "09:57:00",
      "numbers": null
    },
    {
      "drawId": 44,
      "name": "Sample Name",
      "drawDate": "2025-10-25",
      "drawTime": "10:17:00",
      "numbers": null
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-results-digits-history"></a>
### GET `/api/v1/results/digits/history`

Latest declared results of a lottery

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/results/digits/history` |
| Auth | None |
| Headers | — |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `subCategoryId` | integer | yes | — |
| `limit` | integer | no | min 1; max 100; default `10` |

**Response — HTTP 200**

Request: `GET /api/v1/results/digits/history?subCategoryId=6&limit=3`

```json
{
  "success": true,
  "data": [
    {
      "drawId": 1586,
      "drawDate": "2026-10-16",
      "drawTime": "15:10:00",
      "winningNumber": "9949"
    },
    {
      "drawId": 1532,
      "drawDate": "2026-10-10",
      "drawTime": "15:10:00",
      "winningNumber": "0567"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

## Shop app

<a id="post-api-v1-auth-shop-login"></a>
### POST `/api/v1/auth/shop/login`

Shop sign-in with mobile and device id (tokens)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/auth/shop/login` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `mobile` | string | yes | pattern `^\d{10}$` |
| `deviceId` | string | yes | min length 4; max length 64 |

Example:

```json
{
  "mobile": "9876543210",
  "deviceId": "p4dev1"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "accessToken": "<token>",
    "refreshToken": "<token>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "refreshExpiresIn": 2592000,
    "shop": {
      "id": 13,
      "shopName": "P4 Shop",
      "mobile": "9876543210",
      "uniqueName": "ZQ9",
      "regionId": 25,
      "regionName": "P4 Test Region",
      "areaId": 13,
      "areaName": "P4 Area",
      "active": true
    }
  }
}
```

---

<a id="get-api-v1-shop-me"></a>
### GET `/api/v1/shop/me`

My shop: name, code, region, area, status

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/shop/me` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 13,
    "shopName": "P4 Shop",
    "mobile": "9876543210",
    "uniqueName": "ZQ9",
    "regionId": 25,
    "regionName": "P4 Test Region",
    "areaId": 13,
    "areaName": "P4 Area",
    "active": true
  }
}
```

**Error example — HTTP 403**

```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "You do not have access to this resource",
    "requestId": "f89efa5b-e940-453b-afc5-cd29e5800771"
  }
}
```

---

<a id="get-api-v1-shop-games"></a>
### GET `/api/v1/shop/games`

Digit draws and the Kubera draw on sale now

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/shop/games` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="get-api-v1-shop-games-digits-drawid"></a>
### GET `/api/v1/shop/games/digits/:drawId`

Prices and prizes of a digit draw

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/shop/games/digits/:drawId` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="post-api-v1-shop-bills"></a>
### POST `/api/v1/shop/bills`

Take the next bill number (digits or Kubera)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/shop/bills` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `game` | enum | yes | one of `digits`, `kubera` |

Example:

```json
{
  "game": "digits"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "game": "digits",
    "billNo": "261118ZQ90001"
  }
}
```

**Error example — HTTP 403**

```json
{
  "success": false,
  "error": {
    "code": "SHOP_INACTIVE",
    "message": "Shop Not Activated Yet",
    "requestId": "6d46e3c0-364d-421b-a6f6-f49013c9e7df"
  }
}
```

---

<a id="post-api-v1-shop-sales-digits"></a>
### POST `/api/v1/shop/sales/digits`

Sell a digit bill (server prices, unique bill)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/shop/sales/digits` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `drawId` | integer | yes | — |
| `billNo` | string | yes | min length 5; max length 32 |
| `lines` | object[] | yes | min 1 items; max 1000 items |
| `lines[].game` | enum | yes | one of `1D`, `2D`, `3D`, `4D` |
| `lines[].position` | string | yes | max length 4 |
| `lines[].number` | string | yes | max length 4 |
| `lines[].count` | integer | yes | min 1; max 9999 |
| `lines[].priceId` | integer | no | — |
| `lines[].unitPrice` | string \| number | no | Price per ticket the app shows; refused if it differs from the server price |

Example:

```json
{
  "drawId": 1,
  "billNo": "string",
  "lines": [
    {
      "game": "1D",
      "position": "string",
      "number": "string",
      "count": 1,
      "priceId": 1,
      "unitPrice": "100"
    }
  ]
}
```

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="post-api-v1-shop-sales-kubera"></a>
### POST `/api/v1/shop/sales/kubera`

Sell a Kubera bill

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/shop/sales/kubera` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `drawId` | integer | yes | — |
| `billNo` | string | yes | min length 5; max length 32 |
| `lines` | object[] | yes | min 1 items; max 1000 items |
| `lines[].position` | string | yes | min length 1; max length 1 |
| `lines[].number` | string | yes | min length 1; max length 1 |
| `lines[].count` | integer | yes | min 1; max 9999 |
| `lines[].unitPrice` | string \| number | no | Price per ticket the app shows; refused if it differs from the server price |

Example:

```json
{
  "drawId": 1,
  "billNo": "string",
  "lines": [
    {
      "position": "string",
      "number": "string",
      "count": 1,
      "unitPrice": "100"
    }
  ]
}
```

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="get-api-v1-shop-tickets-today"></a>
### GET `/api/v1/shop/tickets/today`

Today's tickets of my shop

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/shop/tickets/today` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `game` | enum | no | one of `digits`, `kubera`; default `"digits"` |
| `subCategory` | integer | no | — |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="get-api-v1-shop-account-report"></a>
### GET `/api/v1/shop/account-report`

Sales, winnings and balance per day and draw (digits and Kubera)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/shop/account-report` |
| Auth | Bearer token (customer, agent or admin) |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |

**Response — HTTP 200**

Request: `GET /api/v1/shop/account-report?from=2001-01-05&to=2001-01-05`

```json
{
  "success": true,
  "data": {
    "from": "2001-01-05",
    "to": "2001-01-05",
    "days": [
      {
        "date": "2001-01-05",
        "games": [
          {
            "game": "digits",
            "categoryName": "Dear lottery",
            "subCategory": "7",
            "drawTime": "01:05 PM",
            "sales": "109.00",
            "winning": "1200.00",
            "balance": "-1091.00"
          },
          {
            "game": "kubera",
            "categoryName": "Kubera Win Win",
            "subCategory": "2",
            "drawTime": "10:20 AM",
            "sales": "65.00",
            "winning": "0.00",
            "balance": "65.00"
          }
        ],
        "totalSales": "174.00",
        "totalWinning": "1200.00",
        "balance": "-1026.00"
      }
    ],
    "total": {
      "sales": "174.00",
      "winning": "1200.00",
      "balance": "-1026.00"
    }
  }
}
```

---

## Shops

<a id="get-api-v1-admin-shop-regions"></a>
### GET `/api/v1/admin/shop-regions`

Shop regions with their number of areas and shops

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-regions` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.view` or `shops.manage` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="post-api-v1-admin-shop-regions"></a>
### POST `/api/v1/admin/shop-regions`

Add a region

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/shop-regions` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 2; max length 100 |
| `status` | integer | no | min 0; max 1 |

Example:

```json
{
  "name": "Sample Name"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 25
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "DUPLICATE_NAME",
    "message": "A region with this name already exists",
    "details": [
      {
        "path": "name",
        "message": "A region with this name already exists"
      }
    ],
    "requestId": "ee1c1569-d992-447d-a76b-01a93c44a091"
  }
}
```

---

<a id="put-api-v1-admin-shop-regions-id"></a>
### PUT `/api/v1/admin/shop-regions/:id`

Rename or (de)activate a region

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/shop-regions/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 2; max length 100 |
| `status` | integer | no | min 0; max 1 |

Example:

```json
{
  "name": "string",
  "status": 1
}
```

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="delete-api-v1-admin-shop-regions-id"></a>
### DELETE `/api/v1/admin/shop-regions/:id`

Delete an unused region

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/shop-regions/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "IN_USE",
    "message": "This region still has areas or shops; deactivate it instead",
    "requestId": "7bfd8c08-573d-47bf-bb92-7e71c2556b96"
  }
}
```

---

<a id="get-api-v1-admin-shop-areas"></a>
### GET `/api/v1/admin/shop-areas`

Areas (of one region)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-areas` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.view` or `shops.manage` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `regionId` | integer | no | — |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="post-api-v1-admin-shop-areas"></a>
### POST `/api/v1/admin/shop-areas`

Add an area

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/shop-areas` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 2; max length 100 |
| `regionId` | integer | yes | — |
| `status` | integer | no | min 0; max 1 |

Example:

```json
{
  "name": "Sample Name",
  "regionId": 25
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 13
  }
}
```

---

<a id="put-api-v1-admin-shop-areas-id"></a>
### PUT `/api/v1/admin/shop-areas/:id`

Edit an area

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/shop-areas/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 2; max length 100 |
| `regionId` | integer | yes | — |
| `status` | integer | no | min 0; max 1 |

Example:

```json
{
  "name": "string",
  "regionId": 1,
  "status": 1
}
```

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="delete-api-v1-admin-shop-areas-id"></a>
### DELETE `/api/v1/admin/shop-areas/:id`

Delete an unused area

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/shop-areas/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="get-api-v1-admin-shops"></a>
### GET `/api/v1/admin/shops`

Shops with region, area and status

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shops` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.view` or `shops.manage` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `q` | string | no | max length 50 |
| `regionId` | integer | no | — |
| `areaId` | integer | no | — |
| `status` | integer | no | min 0; max 1 |

**Response — HTTP 200**

Request: `GET /api/v1/admin/shops?q=9876543210`

```json
{
  "success": true,
  "data": [
    {
      "id": 13,
      "shopName": "P4 Shop",
      "mobile": "9876543210",
      "uniqueName": "ZQ9",
      "regionId": 25,
      "regionName": "P4 Test Region",
      "areaId": 13,
      "areaName": "P4 Area",
      "status": 1,
      "statusReason": null,
      "createdAt": "2026-11-18 18:23:04",
      "lastLoginAt": "2026-11-18 18:23:02",
      "legacyId": null
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

---

<a id="post-api-v1-admin-shops"></a>
### POST `/api/v1/admin/shops`

Register a shop (optionally active at once)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/shops` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 2; max length 50 |
| `mobile` | string | yes | pattern `^\d{10}$` |
| `deviceId` | string | yes | min length 4; max length 64 |
| `regionId` | integer | yes | — |
| `areaId` | integer | yes | — |
| `uniqueName` | string | yes | pattern `^[A-Za-z0-9]{3}$` |
| `activate` | boolean | no | default `false` |

Example:

```json
{
  "name": "string",
  "mobile": "9876543210",
  "deviceId": "string",
  "regionId": 1,
  "areaId": 1,
  "uniqueName": "string",
  "activate": false
}
```

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="patch-api-v1-admin-shops-id"></a>
### PATCH `/api/v1/admin/shops/:id`

Edit a shop: name, region and area, activate / deactivate, new device id

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/shops/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `shopName` | string | no | min length 2; max length 50 |
| `regionId` | integer | no | — |
| `areaId` | integer | no | — |
| `status` | enum \| enum | no | one of `0` |
| `statusReason` | string | no | max length 200 |
| `deviceId` | string | no | min length 4; max length 64; New device id after a phone change |

Example:

```json
{
  "status": 1
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 13,
    "action": "shop.activate"
  }
}
```

---

<a id="get-api-v1-admin-shop-reports-summary"></a>
### GET `/api/v1/admin/shop-reports/summary`

What shops sold: bills, tickets, sales, winnings and balance owed, per shop, draw or day (CSV)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-reports/summary` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.view` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date; default 6 days before `to` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date; default today |
| `shopId` | integer | no | — |
| `regionId` | integer | no | — |
| `areaId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `game` | enum | no | one of `all`, `digits`, `kubera`; default `"all"` |
| `group` | enum | no | one of `shop`, `draw`, `day`; default `"shop"` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/shop-reports/summary?from=2001-01-05&to=2001-01-05&shopId=13`

```json
{
  "success": true,
  "data": {
    "from": "2001-01-05",
    "to": "2001-01-05",
    "game": "all",
    "group": "shop",
    "rows": [
      {
        "sales": "174.00",
        "tickets": 9,
        "bills": 2,
        "winnings": "1200.00",
        "shopId": 13,
        "shopName": "P4 Shop",
        "uniqueName": "ZQ9",
        "regionName": "P4 Test Region",
        "areaName": "P4 Area",
        "game": "all",
        "balance": "-1026.00",
        "lines": 5
      }
    ],
    "totals": {
      "sales": "174.00",
      "winnings": "1200.00",
      "balance": "-1026.00",
      "tickets": 9,
      "bills": 2
    }
  }
}
```

---

<a id="get-api-v1-admin-shop-reports-tickets"></a>
### GET `/api/v1/admin/shop-reports/tickets`

Shop ticket lines with bill, draw, number, count, amount and result (CSV)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-reports/tickets` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.view` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date; default 6 days before `to` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date; default today |
| `shopId` | integer | no | — |
| `regionId` | integer | no | — |
| `areaId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `game` | enum | no | one of `digits`, `kubera`; default `"digits"` |
| `billNo` | string | no | max length 32 |
| `drawId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/shop-reports/tickets?from=2001-01-05&to=2001-01-05&shopId=13&game=digits`

```json
{
  "success": true,
  "data": [
    {
      "id": "39",
      "billNo": "010105ZQ90007",
      "shopId": 13,
      "shopName": "P4 Shop",
      "drawId": 2279,
      "drawDate": "2001-01-05",
      "drawTime": "13:05:00",
      "lottery": "Dear lottery",
      "gameType": "3D",
      "position": "ABC",
      "number": "312",
      "count": 1,
      "unitPrice": "70.00",
      "amount": "70.00",
      "winnings": "1000.00",
      "soldAt": "2001-01-05 09:40:00",
      "result": "won"
    },
    {
      "id": "38",
      "billNo": "010105ZQ90007",
      "shopId": 13,
      "shopName": "P4 Shop",
      "drawId": 2279,
      "drawDate": "2001-01-05",
      "drawTime": "13:05:00",
      "lottery": "Dear lottery",
      "gameType": "2D",
      "position": "AB",
      "number": "12",
      "count": 1,
      "unitPrice": "13.00",
      "amount": "13.00",
      "winnings": "0.00",
      "soldAt": "2001-01-05 09:40:00",
      "result": "not_won"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 3,
    "totalPages": 1,
    "from": "2001-01-05",
    "to": "2001-01-05"
  }
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-admin-shop-reports-bills"></a>
### GET `/api/v1/admin/shop-reports/bills`

Bill numbers handed out and sold, with totals (CSV)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-reports/bills` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.view` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date; default 6 days before `to` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date; default today |
| `shopId` | integer | no | — |
| `regionId` | integer | no | — |
| `areaId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `game` | enum | no | one of `digits`, `kubera` |
| `status` | enum | no | one of `reserved`, `sold` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/shop-reports/bills?from=2001-01-05&to=2001-01-05&shopId=13&status=sold`

```json
{
  "success": true,
  "data": [
    {
      "id": "162",
      "billNo": "010105ZQ90002",
      "game": "kubera",
      "status": "sold",
      "drawId": 5998,
      "total": "65.00",
      "lines": 2,
      "tickets": 5,
      "reservedAt": "2001-01-05 09:45:00",
      "soldAt": "2001-01-05 09:45:00",
      "deviceTime": "2001-01-05 09:45:00",
      "shopId": 13,
      "shopName": "P4 Shop"
    },
    {
      "id": "160",
      "billNo": "010105ZQ90007",
      "game": "digits",
      "status": "sold",
      "drawId": 2279,
      "total": "109.00",
      "lines": 3,
      "tickets": 4,
      "reservedAt": "2001-01-05 09:40:00",
      "soldAt": "2001-01-05 09:40:00",
      "deviceTime": "1999-01-01 00:00:00",
      "shopId": 13,
      "shopName": "P4 Shop"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 2,
    "totalPages": 1,
    "from": "2001-01-05",
    "to": "2001-01-05"
  }
}
```

---

## Wallet

<a id="get-api-v1-payment-accounts-current"></a>
### GET `/api/v1/payment-accounts/current`

UPI account to pay a deposit into (rotates by time slot)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/payment-accounts/current` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "accountId": 6,
    "name": "Sample Name",
    "upiId": "sample@okaxis",
    "qrCodeUrl": "http://localhost:4000/uploads/qr_image/adb00965214057f45fb2fae6a873b9ac.jpeg",
    "slot": "09:00 AM - 12:00 PM"
  }
}
```

**Error example — HTTP 401**

```json
{
  "success": false,
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Authentication required",
    "requestId": "7f346e9d-8be7-41fa-b69d-d896d03d3807"
  }
}
```

---

<a id="get-api-v1-me-deposits"></a>
### GET `/api/v1/me/deposits`

My deposit requests

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/deposits` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 119,
      "amount": "250.50",
      "upiTransactionId": "UPIfbd0c539-fee",
      "accountId": 6,
      "status": "pending",
      "createdAt": "2026-11-18 18:23:48"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

---

<a id="post-api-v1-me-deposits"></a>
### POST `/api/v1/me/deposits`

Submit a deposit (UPI payment proof, multipart)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/me/deposits` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: multipart/form-data` |

**Request body** (multipart form)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `amount` | string | yes | pattern `^\d+(\.\d{1,2})?$` |
| `payerName` | string | yes | min length 2; max length 100 |
| `upiTransactionId` | string | yes | pattern `^[A-Za-z0-9._-]{6,64}$` |
| `accountId` | integer | yes | — |
| `proof` | string | yes | — |

Example fields:

```json
{
  "amount": "250.50",
  "payerName": "Sample Name",
  "upiTransactionId": "UPIfbd0c539-fee",
  "accountId": "6"
}
```

Files: `proof` (image/webp)

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 119,
    "status": "pending",
    "amount": "250.50"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "proof",
        "message": "A payment screenshot is required"
      }
    ],
    "requestId": "1d9f12ad-425f-49ff-b503-808ca129dcb0"
  }
}
```

---

<a id="get-api-v1-me-withdrawals"></a>
### GET `/api/v1/me/withdrawals`

My withdrawal requests

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/withdrawals` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 0,
    "totalPages": 1
  }
}
```

---

<a id="post-api-v1-me-withdrawals"></a>
### POST `/api/v1/me/withdrawals`

Request a withdrawal (Idempotency-Key header required)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/me/withdrawals` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json`<br>`Idempotency-Key: <uuid>` (required) |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `amount` | string | yes | pattern `^\d+(\.\d{1,2})?$` |

Example:

```json
{
  "amount": "150"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 859,
    "reference": "TXN1A1EEB876A40003710496",
    "amount": "150.00",
    "status": "Pending"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "amount",
        "message": "Amount must be between 100 and 100000"
      }
    ],
    "requestId": "b6af909d-4f75-4306-a31c-cc895abebfde"
  }
}
```

---

## Admin: account reports

<a id="get-api-v1-admin-reports-digit-tickets"></a>
### GET `/api/v1/admin/reports/digit-tickets`

Digit tickets sold per draw, position, number and 3D/4D tier, with totals (PHP Accounts → Digits Tickets)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/reports/digit-tickets` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.accounts` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `from` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date (YYYY-MM-DD) |
| `to` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date (YYYY-MM-DD); at most 366 days after `from` |
| `agentId` | integer | no | min 0; 0 = customers without an agent ("Admin") |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `userId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/reports/digit-tickets?from=2001-02-01&to=2001-02-01`

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "drawId": 2301,
        "subCategoryId": 7,
        "category": "Dear lottery",
        "drawDate": "2001-02-01",
        "drawTime": "13:05:00",
        "startTime": "08:00:00",
        "endTime": "12:55:00",
        "position": "A",
        "number": "5",
        "gameType": "1D",
        "tierId": null,
        "tierName": null,
        "count": 3,
        "sales": "30.00",
        "winnings": "100.00",
        "balance": "-70.00"
      },
      {
        "drawId": 2301,
        "subCategoryId": 7,
        "category": "Dear lottery",
        "drawDate": "2001-02-01",
        "drawTime": "13:05:00",
        "startTime": "08:00:00",
        "endTime": "12:55:00",
        "position": "AB",
        "number": "12",
        "gameType": "2D",
        "tierId": null,
        "tierName": null,
        "count": 3,
        "sales": "30.00",
        "winnings": "0.00",
        "balance": "30.00"
      }
    ],
    "totals": {
      "count": 6,
      "sales": "60.00",
      "winnings": "100.00",
      "balance": "-40.00"
    }
  },
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 2,
    "totalPages": 1
  }
}
```

**Error example — HTTP 422**

Request: `GET /api/v1/admin/reports/digit-tickets?from=2001-02-02&to=2001-02-01`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "to",
        "message": "The end date is before the start date"
      }
    ],
    "requestId": "08e24cc7-7f10-42c8-b851-c5d4d7f69393"
  }
}
```

---

<a id="get-api-v1-admin-reports-kubera-tickets"></a>
### GET `/api/v1/admin/reports/kubera-tickets`

Kubera tickets sold per draw, position and number, with totals (PHP Accounts → Kubera Tickets)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/reports/kubera-tickets` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.accounts` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `from` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date (YYYY-MM-DD) |
| `to` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date (YYYY-MM-DD); at most 366 days after `from` |
| `agentId` | integer | no | min 0; 0 = customers without an agent ("Admin") |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `userId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/reports/kubera-tickets?from=2001-02-01&to=2001-02-01`

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "drawId": 6042,
        "subCategoryId": 2,
        "category": "Kubera Win Win",
        "drawDate": "2001-02-01",
        "drawTime": "10:20:00",
        "startTime": "10:00:00",
        "endTime": "10:17:00",
        "position": "B",
        "number": "7",
        "count": 4,
        "sales": "40.00",
        "winnings": "0.00",
        "balance": "40.00"
      }
    ],
    "totals": {
      "count": 4,
      "sales": "40.00",
      "winnings": "0.00",
      "balance": "40.00"
    }
  },
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

---

<a id="get-api-v1-admin-reports-digit-history"></a>
### GET `/api/v1/admin/reports/digit-history`

Digit sales and winnings per agent (PHP Accounts → Digits History)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/reports/digit-history` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.accounts` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date (YYYY-MM-DD) |
| `to` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date (YYYY-MM-DD); at most 366 days after `from` |
| `agentId` | integer | no | min 0; 0 = customers without an agent ("Admin") |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `userId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/reports/digit-history?from=2001-02-01&to=2001-02-01`

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "agentId": 0,
        "agentName": "Sample Name",
        "count": 3,
        "sales": "30.00",
        "winnings": "100.00",
        "balance": "-70.00"
      },
      {
        "agentId": 12,
        "agentName": "Sample Name",
        "count": 3,
        "sales": "30.00",
        "winnings": "0.00",
        "balance": "30.00"
      }
    ],
    "totals": {
      "count": 6,
      "sales": "60.00",
      "winnings": "100.00",
      "balance": "-40.00"
    }
  }
}
```

---

<a id="get-api-v1-admin-reports-kubera-history"></a>
### GET `/api/v1/admin/reports/kubera-history`

Kubera sales and winnings per agent (PHP Accounts → Kubera History)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/reports/kubera-history` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.accounts` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date (YYYY-MM-DD) |
| `to` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date (YYYY-MM-DD); at most 366 days after `from` |
| `agentId` | integer | no | min 0; 0 = customers without an agent ("Admin") |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `userId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="get-api-v1-admin-reports-payments"></a>
### GET `/api/v1/admin/reports/payments`

Sales, winnings and balance per agent or customer, with sales of all games (PHP Accounts → Payments)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/reports/payments` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date (YYYY-MM-DD) |
| `to` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date (YYYY-MM-DD); at most 366 days after `from` |
| `agentId` | integer | no | min 0; 0 = customers without an agent ("Admin") |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `userId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `game` | enum | yes | one of `digits`, `kubera` |
| `view` | enum | no | one of `agent`, `customer`; default `"agent"` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/reports/payments?from=2001-02-01&to=2001-02-01&game=digits&view=customer`

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "userId": 489,
        "customerName": "Sample Name",
        "customerMobile": "9876543210",
        "count": 2,
        "sales": "20.00",
        "winnings": "0.00",
        "balance": "20.00",
        "allGamesSales": "20.00"
      },
      {
        "userId": 490,
        "customerName": "Sample Name",
        "customerMobile": "9876543210",
        "count": 1,
        "sales": "10.00",
        "winnings": "100.00",
        "balance": "-90.00",
        "allGamesSales": "10.00"
      }
    ],
    "totals": {
      "count": 6,
      "sales": "60.00",
      "winnings": "100.00",
      "balance": "-40.00"
    }
  }
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-admin-reports-accounts"></a>
### GET `/api/v1/admin/reports/accounts`

Sales, winnings and balance per agent or customer, broken down by type/tier or position (PHP Accounts → Accounts)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/reports/accounts` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date (YYYY-MM-DD) |
| `to` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date (YYYY-MM-DD); at most 366 days after `from` |
| `agentId` | integer | no | min 0; 0 = customers without an agent ("Admin") |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `userId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `game` | enum | yes | one of `digits`, `kubera` |
| `view` | enum | no | one of `agent`, `customer`; default `"agent"` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/reports/accounts?from=2001-02-01&to=2001-02-01&game=digits&view=agent`

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "agentId": 0,
        "agentName": "Sample Name",
        "count": 3,
        "sales": "30.00",
        "winnings": "100.00",
        "balance": "-70.00",
        "breakdown": [
          {
            "gameType": "1D",
            "tierId": null,
            "tierName": "1D",
            "count": 3,
            "sales": "30.00",
            "winnings": "100.00",
            "balance": "-70.00"
          }
        ]
      },
      {
        "agentId": 12,
        "agentName": "Sample Name",
        "count": 3,
        "sales": "30.00",
        "winnings": "0.00",
        "balance": "30.00",
        "breakdown": [
          {
            "gameType": "2D",
            "tierId": null,
            "tierName": "2D",
            "count": 3,
            "sales": "30.00",
            "winnings": "0.00",
            "balance": "30.00"
          }
        ]
      }
    ],
    "totals": {
      "count": 6,
      "sales": "60.00",
      "winnings": "100.00",
      "balance": "-40.00"
    }
  }
}
```

---

<a id="get-api-v1-admin-reports-game-wise"></a>
### GET `/api/v1/admin/reports/game-wise`

Sales, winnings and balance per lottery and draw time; breakdown=true adds type/tier or position (PHP game-wise views)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/reports/game-wise` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date (YYYY-MM-DD) |
| `to` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date (YYYY-MM-DD); at most 366 days after `from` |
| `agentId` | integer | no | min 0; 0 = customers without an agent ("Admin") |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `userId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `game` | enum | yes | one of `digits`, `kubera` |
| `breakdown` | enum | no | one of `true`, `false`; default `"false"` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/reports/game-wise?from=2001-02-01&to=2001-02-01&game=digits&breakdown=true&subCategoryId=7`

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "subCategoryId": 7,
        "category": "Dear lottery",
        "drawTime": "13:05:00",
        "count": 6,
        "sales": "60.00",
        "winnings": "100.00",
        "balance": "-40.00",
        "breakdown": [
          {
            "gameType": "1D",
            "tierId": null,
            "tierName": "1D",
            "rate": "10.00",
            "count": 3,
            "sales": "30.00",
            "winnings": "100.00",
            "balance": "-70.00"
          },
          {
            "gameType": "2D",
            "tierId": null,
            "tierName": "2D",
            "rate": "10.00",
            "count": 3,
            "sales": "30.00",
            "winnings": "0.00",
            "balance": "30.00"
          }
        ]
      }
    ],
    "totals": {
      "count": 6,
      "sales": "60.00",
      "winnings": "100.00",
      "balance": "-40.00"
    }
  }
}
```

---

<a id="get-api-v1-admin-commission-earned"></a>
### GET `/api/v1/admin/commission-earned`

Commission balance and total sales per agent (commission_earned running totals; PHP Agent Management → Commission Earned)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/commission-earned` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.view` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `agentId` | integer | no | — |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 2,
      "agentId": 3,
      "agentName": null,
      "totalSales": "1684.00",
      "commissionEarned": "49.00",
      "commissionRate": "0.00"
    },
    {
      "id": 3,
      "agentId": 6,
      "agentName": null,
      "totalSales": "2025.00",
      "commissionEarned": "52.00",
      "commissionRate": "0.00"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

## Admin: agents

<a id="get-api-v1-admin-agents"></a>
### GET `/api/v1/admin/agents`

Agents with customers and commission totals

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/agents` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.view` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 8,
      "name": "Sample Name",
      "phone": "9876543210",
      "email": "user@example.com",
      "username": "Sample Name",
      "referralCode": "MAH123",
      "status": "active",
      "createdAt": "2026-07-03 17:23:45",
      "customers": 2,
      "totalSales": "2440.00",
      "commissionBalance": "511.00"
    },
    {
      "id": 9,
      "name": "Sample Name",
      "phone": "9876543210",
      "email": "user@example.com",
      "username": "Sample Name",
      "referralCode": "LUCKY",
      "status": "active",
      "createdAt": "2026-07-16 05:47:38",
      "customers": 1,
      "totalSales": "15413.00",
      "commissionBalance": "6230.00"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-agents"></a>
### POST `/api/v1/admin/agents`

Create an agent (copies the admin price tables)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/agents` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 2; max length 100 |
| `phone` | string | yes | pattern `^\d{6,15}$` |
| `email` | string | yes | max length 100; email |
| `username` | string | yes | min length 3; max length 100 |
| `password` | string | yes | min length 6; max length 72 |
| `status` | enum | no | one of `active`, `inactive`; default `"active"` |
| `referralCode` | string | no | pattern `^[A-Za-z0-9]{3,20}$` |

Example:

```json
{
  "name": "Sample Name",
  "phone": "9876543210",
  "email": "user@example.com",
  "username": "Sample Name",
  "password": "••••••"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 105,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "82C4370E",
    "status": "active",
    "createdAt": "2026-11-18 18:21:41",
    "customers": 0,
    "totalSales": "0.00",
    "commissionBalance": "0.00"
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "AGENT_EXISTS",
    "message": "Username already exists.",
    "details": [
      {
        "path": "username",
        "message": "Username already exists."
      }
    ],
    "requestId": "0bc8a1dc-dbb9-465e-9a43-413319f6189c"
  }
}
```

---

<a id="get-api-v1-admin-agents-id"></a>
### GET `/api/v1/admin/agents/:id`

One agent

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/agents/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.view` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 106,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "A3B6CECE",
    "status": "active",
    "createdAt": "2026-11-18 18:23:19",
    "customers": 0,
    "totalSales": "0.00",
    "commissionBalance": "0.00"
  }
}
```

---

<a id="patch-api-v1-admin-agents-id"></a>
### PATCH `/api/v1/admin/agents/:id`

Edit name, email, status or password

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/agents/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | no | min length 2; max length 100 |
| `email` | string | no | max length 100; email |
| `status` | enum | no | one of `active`, `inactive` |
| `password` | string | no | min length 6; max length 72 |

Example:

```json
{
  "name": "Sample Name"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 106,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "A3B6CECE",
    "status": "active",
    "createdAt": "2026-11-18 18:23:19",
    "customers": 0,
    "totalSales": "0.00",
    "commissionBalance": "0.00"
  }
}
```

---

<a id="delete-api-v1-admin-agents-id"></a>
### DELETE `/api/v1/admin/agents/:id`

Delete an agent without unpaid commission (customers move to no agent)

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/agents/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 105,
    "deleted": true,
    "customersMoved": 1
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "AGENT_HAS_BALANCE",
    "message": "Pay out the agent commission before deleting the agent",
    "details": {
      "commissionBalance": "10.00"
    },
    "requestId": "3cd39304-b010-420d-bb10-ff33d76a0185"
  }
}
```

---

<a id="get-api-v1-admin-agents-id-users"></a>
### GET `/api/v1/admin/agents/:id/users`

The agent's customers

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/agents/:id/users` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.view` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 473,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": 105,
      "agentName": "Sample Name",
      "agentReferralCode": "82C4370E",
      "referralCode": null,
      "profileImageUrl": null,
      "updatedAt": ""
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

---

<a id="get-api-v1-admin-agents-id-commissions"></a>
### GET `/api/v1/admin/agents/:id/commissions`

Digit and Kubera commission rules

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/agents/:id/commissions` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.view` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "digits": [
      {
        "subCategoryId": 7,
        "lotteryId": 7,
        "com1d": "1",
        "com2d": "2",
        "winCom1d": "0",
        "winCom2d": "0",
        "tiers3d": [
          {
            "ruleId": 160,
            "priceSelectionId": 476,
            "label": "3d diamond",
            "ticketCom": "3",
            "winAbcCom": 10,
            "winBcCom": 0,
            "winCCom": 0
          }
        ],
        "tiers4d": []
      }
    ],
    "kubera": [
      {
        "id": 50,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-11-18 18:23:25"
      }
    ]
  }
}
```

---

<a id="put-api-v1-admin-agents-id-commissions-digits-subcategoryid"></a>
### PUT `/api/v1/admin/agents/:id/commissions/digits/:subCategoryId`

Replace the digit commission rules of a sub-category

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/agents/:id/commissions/digits/:subCategoryId` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |
| `subCategoryId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `com1d` | string \| number | no | default `"0"` |
| `com2d` | string \| number | no | default `"0"` |
| `winCom1d` | string \| number | no | default `"0"` |
| `winCom2d` | string \| number | no | default `"0"` |
| `tiers3d` | object[] | no | max 20 items; default `[]` |
| `tiers3d[].priceSelectionId` | integer | yes | — |
| `tiers3d[].ticketCom` | string \| number | yes | — |
| `tiers3d[].winAbcCom` | integer | no | min 0; max 99999999; default `0` |
| `tiers3d[].winBcCom` | integer | no | min 0; max 99999999; default `0` |
| `tiers3d[].winCCom` | integer | no | min 0; max 99999999; default `0` |
| `tiers4d` | object[] | no | max 20 items; default `[]` |
| `tiers4d[].priceSelectionId` | integer | yes | — |
| `tiers4d[].ticketCom` | string \| number | yes | — |
| `tiers4d[].winAbcdCom` | integer | no | min 0; max 99999999; default `0` |
| `tiers4d[].winBcdCom` | integer | no | min 0; max 99999999; default `0` |
| `tiers4d[].winCdCom` | integer | no | min 0; max 99999999; default `0` |
| `tiers4d[].winDCom` | integer | no | min 0; max 99999999; default `0` |

Example:

```json
{
  "com1d": "1",
  "com2d": "2",
  "winCom1d": "3",
  "winCom2d": "4",
  "tiers3d": [
    {
      "priceSelectionId": 472,
      "ticketCom": "5",
      "winAbcCom": 50,
      "winBcCom": 10,
      "winCCom": 1
    }
  ],
  "tiers4d": [
    {
      "priceSelectionId": 229,
      "ticketCom": "6",
      "winAbcdCom": 100
    }
  ]
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "digits": [
      {
        "subCategoryId": 53,
        "lotteryId": 222,
        "com1d": "1",
        "com2d": "2",
        "winCom1d": "3",
        "winCom2d": "4",
        "tiers3d": [
          {
            "ruleId": 157,
            "priceSelectionId": 472,
            "label": "P9 Diamond",
            "ticketCom": "5",
            "winAbcCom": 50,
            "winBcCom": 10,
            "winCCom": 1
          }
        ],
        "tiers4d": [
          {
            "ruleId": 158,
            "priceSelectionId": 229,
            "label": "P9 4D Gold",
            "ticketCom": "6",
            "winAbcdCom": 100,
            "winBcdCom": 0,
            "winCdCom": 0,
            "winDCom": 0
          }
        ]
      }
    ],
    "kubera": []
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "tiers3d.0.priceSelectionId",
        "message": "Not one of the agent's 3D tiers"
      }
    ],
    "requestId": "95d4b07c-bd41-48d7-bd6e-543d02c92975"
  }
}
```

---

<a id="delete-api-v1-admin-agents-id-commissions-digits-subcategoryid"></a>
### DELETE `/api/v1/admin/agents/:id/commissions/digits/:subCategoryId`

Remove the digit commission rules of a sub-category

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/agents/:id/commissions/digits/:subCategoryId` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |
| `subCategoryId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "agentId": 106,
    "subCategoryId": 7,
    "deleted": 1
  }
}
```

---

<a id="put-api-v1-admin-agents-id-commissions-kubera-subcategoryid"></a>
### PUT `/api/v1/admin/agents/:id/commissions/kubera/:subCategoryId`

Set the Kubera commission of a sub-category

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/agents/:id/commissions/kubera/:subCategoryId` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |
| `subCategoryId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ticketCommission` | string \| number | yes | — |
| `winCommission` | string \| number | yes | — |

Example:

```json
{
  "ticketCommission": "2",
  "winCommission": "5"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "digits": [
      {
        "subCategoryId": 53,
        "lotteryId": 222,
        "com1d": "9",
        "com2d": "0",
        "winCom1d": "0",
        "winCom2d": "0",
        "tiers3d": [],
        "tiers4d": []
      }
    ],
    "kubera": [
      {
        "id": 49,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-11-18 18:21:48"
      }
    ]
  }
}
```

---

<a id="delete-api-v1-admin-agents-id-commissions-kubera-subcategoryid"></a>
### DELETE `/api/v1/admin/agents/:id/commissions/kubera/:subCategoryId`

Remove the Kubera commission of a sub-category

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/agents/:id/commissions/kubera/:subCategoryId` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |
| `subCategoryId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "agentId": 106,
    "subCategoryId": 2,
    "deleted": 1
  }
}
```

---

<a id="post-api-v1-admin-agents-id-payouts"></a>
### POST `/api/v1/admin/agents/:id/payouts`

Pay out commission (needs Idempotency-Key; amount ≤ balance)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/agents/:id/payouts` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.payout` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json`<br>`Idempotency-Key: <uuid>` (required) |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `amount` | string \| number | yes | — |

Example:

```json
{
  "amount": "30"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 111,
    "agent_id": 105,
    "date": "2026-11-18",
    "time": "18:21:45",
    "payout_amount": "30.00",
    "balanceAfter": "70.00"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "amount",
        "message": "Amount must be a non-negative number with at most 2 decimals"
      },
      {
        "path": "amount",
        "message": "Amount must be greater than 0"
      }
    ],
    "requestId": "bcf14c1e-ceb7-4e3d-8e65-0d6bf3901cb3"
  }
}
```

---

<a id="get-api-v1-admin-agent-payouts"></a>
### GET `/api/v1/admin/agent-payouts`

Payout history

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/agent-payouts` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.view` or `agents.payout` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `agentId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/agent-payouts?agentId=105`

```json
{
  "success": true,
  "data": {
    "payouts": [
      {
        "id": 114,
        "agentId": 105,
        "agentName": "Sample Name",
        "date": "2026-11-18",
        "time": "18:21:46",
        "amount": "20.00"
      },
      {
        "id": 113,
        "agentId": 105,
        "agentName": "Sample Name",
        "date": "2026-11-18",
        "time": "18:21:46",
        "amount": "20.00"
      }
    ],
    "total": "90.00"
  }
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-admin-agent-commission-report"></a>
### GET `/api/v1/admin/agent-commission-report`

Commission earned per draw/position/tier for a date range

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/agent-commission-report` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `agents.view` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `kind` | enum | no | one of `digits`, `kubera`; default `"digits"` |
| `agentId` | integer | no | — |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/agent-commission-report?kind=digits&agentId=12&from=2000-01-01&to=2099-12-31`

```json
"{\"success\":true,\"data\":{\"filter\":{\"kind\":\"digits\",\"agentId\":12,\"from\":\"2000-01-01\",\"to\":\"2099-12-31\"},\"lines\":[{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":154,\"ticketCommission\":\"308.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":51,\"ticketCommission\":\"102.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":22,\"ticketCommission\":\"220.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":30,\"ticketCommission\":\"600.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":30,\"ticketCommission\":\"60.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":5,\"ticketCommission\":\"50.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":33,\"ticketCommission\":\"165.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":27,\"ticketCommission\":\"540.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":6,\"ticketCommission\":\"30.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"180.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"360.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":125,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":130,\"ticketCommission\":\"390.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":350,\"ticketCommission\":\"700.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":470,\"ticketCommission\":\"940.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":450,\"ticketCommission\":\"900.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":2,\"ticketCommission\":\"10.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":87,\"ticketCommission\":\"870.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":2,\"ticketCommission\":\"6.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":58,\"ticketCommission\":\"116.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"125.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":5,\"ticketCommission\":\"15.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":28,\"ticketCommission\":\"56.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"250.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":75,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":250,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":185,\"ticketCommission\":\"370.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":160,\"ticketCommission\":\"320.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":135,\"ticketCommission\":\"270.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":15,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":50,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\""
```

---

## Admin: approvals

<a id="get-api-v1-admin-approvals"></a>
### GET `/api/v1/admin/approvals`

Approval requests (approvers: all; others: their own)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/approvals` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) — any admin-panel user (own data; approvers see all) |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `status` | enum | no | one of `pending`, `approved`, `rejected`, `cancelled` |
| `type` | enum | no | one of `result.declare.digits`, `result.declare.kubera`, `customer.wallet_adjust` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/approvals?status=pending`

```json
{
  "success": true,
  "data": [
    {
      "id": 108,
      "type": "result.declare.digits",
      "status": "pending",
      "entity": {
        "type": "lotterygames",
        "id": "2276"
      },
      "payload": {
        "drawId": 2276,
        "winningNumber": "1234",
        "officialReference": "Dear lottery official draw (test)"
      },
      "reason": null,
      "requestedBy": {
        "type": "staff",
        "id": 164
      },
      "requestedAt": "2026-11-18 18:22:07",
      "decidedBy": null,
      "decidedAt": null,
      "decisionNote": null,
      "result": null
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

---

<a id="get-api-v1-admin-approvals-id"></a>
### GET `/api/v1/admin/approvals/:id`

One approval request

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/approvals/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) — any admin-panel user (own data; approvers see all) |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Request not found",
    "requestId": "c959db2e-4205-4e1f-a264-df0d76e0e55d"
  }
}
```

---

<a id="post-api-v1-admin-approvals-id-approve"></a>
### POST `/api/v1/admin/approvals/:id/approve`

Approve and run the request (declares the result / changes the wallet)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/approvals/:id/approve` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `approvals.decide` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `note` | string | no | max length 255 |

Example:

```json
{
  "note": "checked"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 108,
    "type": "result.declare.digits",
    "status": "approved",
    "entity": {
      "type": "lotterygames",
      "id": "2276"
    },
    "payload": {
      "drawId": 2276,
      "winningNumber": "1234",
      "officialReference": "Dear lottery official draw (test)"
    },
    "reason": null,
    "requestedBy": {
      "type": "staff",
      "id": 164
    },
    "requestedAt": "2026-11-18 18:22:07",
    "decidedBy": {
      "type": "admin",
      "id": 1
    },
    "decidedAt": "2026-11-18 18:22:07",
    "decisionNote": "checked",
    "result": {
      "settlementId": 240,
      "totalWinnings": "0.00",
      "totalAgentCommission": "0.00",
      "winningLines": 0,
      "winningUsers": 0,
      "shop": {
        "shopWinnings": "0.00",
        "shopWinningLines": 0
      }
    }
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "ALREADY_DECIDED",
    "message": "This request is no longer pending",
    "requestId": "1f43fb94-00b9-40b9-84f7-ffa59d1cf6cf"
  }
}
```

---

<a id="post-api-v1-admin-approvals-id-reject"></a>
### POST `/api/v1/admin/approvals/:id/reject`

Reject the request with a reason

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/approvals/:id/reject` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `approvals.decide` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `note` | string | yes | min length 3; max length 255 |

Example:

```json
{
  "note": "declared already"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 110,
    "type": "result.declare.kubera",
    "status": "rejected",
    "entity": {
      "type": "kubera_lotterygames",
      "id": "5996"
    },
    "payload": {
      "drawId": 5996,
      "numbers": {
        "A": "3",
        "B": "6",
        "C": "4",
        "D": "2",
        "E": "1",
        "F": "5",
        "G": "4",
        "H": "9",
        "I": "5",
        "J": "0"
      }
    },
    "reason": null,
    "requestedBy": {
      "type": "staff",
      "id": 164
    },
    "requestedAt": "2026-11-18 18:22:08",
    "decidedBy": {
      "type": "admin",
      "id": 1
    },
    "decidedAt": "2026-11-18 18:22:09",
    "decisionNote": "declared already",
    "result": null
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "note",
        "message": "Invalid input: expected string, received undefined"
      }
    ],
    "requestId": "bebce8af-5b61-4dbd-94aa-c54490babd00"
  }
}
```

---

<a id="post-api-v1-admin-approvals-id-cancel"></a>
### POST `/api/v1/admin/approvals/:id/cancel`

Withdraw my own pending request

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/approvals/:id/cancel` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) — any admin-panel user (own data; approvers see all) |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 112,
    "type": "customer.wallet_adjust",
    "status": "cancelled",
    "entity": {
      "type": "users",
      "id": "474"
    },
    "payload": {
      "userId": 474,
      "fromWallet": "120.00",
      "toWallet": "0",
      "reason": "cleanup"
    },
    "reason": "cleanup",
    "requestedBy": {
      "type": "staff",
      "id": 165
    },
    "requestedAt": "2026-11-18 18:22:10",
    "decidedBy": {
      "type": "staff",
      "id": 165
    },
    "decidedAt": "2026-11-18 18:22:10",
    "decisionNote": null,
    "result": null
  }
}
```

**Error example — HTTP 403**

```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "Only the person who asked can cancel this request",
    "requestId": "50cf8688-1a82-4654-89ff-f53e810172d9"
  }
}
```

---

## Admin: catalogue

<a id="get-api-v1-admin-categories"></a>
### GET `/api/v1/admin/categories`

Game sub-categories

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/categories` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` or `schedule.manage` or `results.view` or `reports.bidding` or `reports.accounts` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `kind` | enum | no | one of `digits`, `state`, `kubera` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 2,
      "kind": "kubera",
      "name": "Sample Name"
    },
    {
      "id": 6,
      "kind": "digits",
      "name": "Sample Name"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-categories"></a>
### POST `/api/v1/admin/categories`

Create a sub-category

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/categories` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `kind` | enum | yes | one of `digits`, `state`, `kubera` |
| `name` | string | yes | min length 1; max length 100 |

Example:

```json
{
  "kind": "digits",
  "name": "Sample Name"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 53,
    "kind": "digits",
    "name": "Sample Name"
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "CATEGORY_EXISTS",
    "message": "This category already exists",
    "details": [
      {
        "path": "name",
        "message": "This category already exists"
      }
    ],
    "requestId": "0e15d9a2-cea7-4162-af3d-cdfd3afd6949"
  }
}
```

---

<a id="patch-api-v1-admin-categories-id"></a>
### PATCH `/api/v1/admin/categories/:id`

Rename a sub-category

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/categories/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 1; max length 100 |

Example:

```json
{
  "name": "Sample Name"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 54,
    "kind": "digits",
    "name": "Sample Name"
  }
}
```

---

<a id="delete-api-v1-admin-categories-id"></a>
### DELETE `/api/v1/admin/categories/:id`

Delete an unused sub-category

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/categories/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 53,
    "deleted": true
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "CATEGORY_IN_USE",
    "message": "The category is still used; remove its draws, templates and prices first",
    "details": {
      "draws": 0,
      "kuberaDraws": 0,
      "templates": 0,
      "priceTables": 0,
      "kuberaPrices": 0,
      "gameTypes": 3,
      "stateLimits": 0
    },
    "requestId": "2be4e6ae-360c-4b57-94f0-18d2c7d643a5"
  }
}
```

---

<a id="get-api-v1-admin-game-types"></a>
### GET `/api/v1/admin/game-types`

3D/4D game types (tiers)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/game-types` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` or `schedule.manage` or `results.view` or `reports.bidding` or `reports.accounts` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `subCategoryId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/game-types?subCategoryId=7`

```json
{
  "success": true,
  "data": [
    {
      "id": 7,
      "subCategoryId": 7,
      "gameType": "4D",
      "name": "Sample Name",
      "createdAt": "2026-08-17 21:21:04"
    },
    {
      "id": 8,
      "subCategoryId": 7,
      "gameType": "3D",
      "name": "Sample Name",
      "createdAt": "2026-08-17 21:21:16"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-game-types"></a>
### POST `/api/v1/admin/game-types`

Create a 3D/4D game type

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/game-types` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `subCategoryId` | integer | yes | — |
| `gameType` | enum | yes | one of `3D`, `4D` |
| `name` | string | yes | min length 1; max length 100 |

Example:

```json
{
  "subCategoryId": 53,
  "gameType": "3D",
  "name": "Sample Name"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 101,
    "subCategoryId": 53,
    "gameType": "3D",
    "name": "Sample Name",
    "createdAt": "2026-11-18 18:21:37"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "subCategoryId",
        "message": "Unknown digits sub-category"
      }
    ],
    "requestId": "fa269eb2-1d38-4aa8-9536-7a73bb11fc55"
  }
}
```

---

<a id="patch-api-v1-admin-game-types-id"></a>
### PATCH `/api/v1/admin/game-types/:id`

Update a game type

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/game-types/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `subCategoryId` | integer | no | — |
| `gameType` | enum | no | one of `3D`, `4D` |
| `name` | string | no | min length 1; max length 100 |

Example:

```json
{
  "name": "Sample Name"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 104,
    "subCategoryId": 54,
    "gameType": "3D",
    "name": "Sample Name",
    "createdAt": "2026-11-18 18:23:18"
  }
}
```

---

<a id="delete-api-v1-admin-game-types-id"></a>
### DELETE `/api/v1/admin/game-types/:id`

Delete an unused game type

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/game-types/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 101,
    "deleted": true
  }
}
```

---

<a id="get-api-v1-admin-price-tables"></a>
### GET `/api/v1/admin/price-tables`

Digit price tables of an owner (agentId 0 = admin defaults)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/price-tables` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `agentId` | integer | no | min 0 |
| `subCategoryId` | integer | no | — |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 6,
      "subCategoryId": 6,
      "subCategoryName": "kerala lottery",
      "agentId": 0,
      "price1d": "13",
      "win1d": "100",
      "price2d": "13",
      "win2d": "1000",
      "tiers3d": [
        {
          "id": 7,
          "typeId": 4,
          "typeName": "3D Diamond",
          "label": "3d diamond",
          "ticketPrice": "70",
          "winAbc": "30000",
          "winBc": "1000",
          "winC": "100"
        },
        {
          "id": 8,
          "typeId": 5,
          "typeName": "3D Platinum",
          "label": "platinum",
          "ticketPrice": "35",
          "winAbc": "15000",
          "winBc": "500",
          "winC": "50"
        }
      ],
      "tiers4d": [
        {
          "id": 7,
          "typeId": 1,
          "typeName": "4d diamond",
          "label": "4d diamond",
          "ticketPrice": "120",
          "winAbcd": "500000",
          "winBcd": "10000",
          "winCd": "1000",
          "winD": "100"
        }
      ],
      "createdAt": "2025-11-15 13:10:36"
    },
    {
      "id": 7,
      "subCategoryId": 7,
      "subCategoryName": "Dear lottery",
      "agentId": 0,
      "price1d": "13",
      "win1d": "100",
      "price2d": "13",
      "win2d": "1000",
      "tiers3d": [
        {
          "id": 9,
          "typeId": 8,
          "typeName": "3D Diamond",
          "label": "3d diamond",
          "ticketPrice": "70",
          "winAbc": "30000",
          "winBc": "1000",
          "winC": "100"
        },
        {
          "id": 10,
          "typeId": 9,
          "typeName": "3D Platinum",
          "label": "platinum",
          "ticketPrice": "35",
          "winAbc": "15000",
          "winBc": "500",
          "winC": "50"
        }
      ],
      "tiers4d": [
        {
          "id": 8,
          "typeId": 7,
          "typeName": "4d Diamond",
          "label": "4d diamond",
          "ticketPrice": "25",
          "winAbcd": "100000",
          "winBcd": "10000",
          "winCd": "1000",
          "winD": "100"
        }
      ],
      "createdAt": "2025-11-15 13:20:32"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-price-tables"></a>
### POST `/api/v1/admin/price-tables`

Create a digit price table (1D/2D prices and 3D/4D tiers)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/price-tables` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `price1d` | string \| number | yes | — |
| `win1d` | string \| number | yes | — |
| `price2d` | string \| number | yes | — |
| `win2d` | string \| number | yes | — |
| `tiers3d` | object[] | no | max 20 items; default `[]` |
| `tiers3d[].id` | integer | no | — |
| `tiers3d[].typeId` | integer | yes | — |
| `tiers3d[].ticketPrice` | string \| number | yes | — |
| `tiers3d[].winAbc` | string \| number | no | default `"0"` |
| `tiers3d[].winBc` | string \| number | no | default `"0"` |
| `tiers3d[].winC` | string \| number | no | default `"0"` |
| `tiers4d` | object[] | no | max 20 items; default `[]` |
| `tiers4d[].id` | integer | no | — |
| `tiers4d[].typeId` | integer | yes | — |
| `tiers4d[].ticketPrice` | string \| number | yes | — |
| `tiers4d[].winAbcd` | string \| number | no | default `"0"` |
| `tiers4d[].winBcd` | string \| number | no | default `"0"` |
| `tiers4d[].winCd` | string \| number | no | default `"0"` |
| `tiers4d[].winD` | string \| number | no | default `"0"` |
| `subCategoryId` | integer | yes | — |
| `agentId` | integer | no | min 0; default `0` |

Example:

```json
{
  "subCategoryId": 53,
  "agentId": 0,
  "price1d": "10",
  "win1d": "100",
  "price2d": 20,
  "win2d": "1000",
  "tiers3d": [
    {
      "typeId": 101,
      "ticketPrice": "70",
      "winAbc": "25000",
      "winBc": "1000",
      "winC": "100"
    },
    {
      "typeId": 102,
      "ticketPrice": "35",
      "winAbc": "10000",
      "winBc": "500",
      "winC": "50"
    }
  ],
  "tiers4d": [
    {
      "typeId": 103,
      "ticketPrice": "100",
      "winAbcd": "500000",
      "winBcd": "5000",
      "winCd": "500",
      "winD": "50"
    }
  ]
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 222,
    "subCategoryId": 53,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 463,
        "typeId": 101,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "70",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 464,
        "typeId": 102,
        "typeName": "P9 Silver",
        "label": "P9 Silver",
        "ticketPrice": "35",
        "winAbc": "10000",
        "winBc": "500",
        "winC": "50"
      }
    ],
    "tiers4d": [
      {
        "id": 225,
        "typeId": 103,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-18 18:21:38"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "tiers3d.0.typeId",
        "message": "Not a 3D game type of this sub-category"
      }
    ],
    "requestId": "c701aab5-e946-49f8-bcc1-cc4a74a5cc07"
  }
}
```

---

<a id="get-api-v1-admin-price-tables-id"></a>
### GET `/api/v1/admin/price-tables/:id`

One digit price table with its tiers

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/price-tables/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 222,
    "subCategoryId": 53,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 463,
        "typeId": 101,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "70",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 464,
        "typeId": 102,
        "typeName": "P9 Silver",
        "label": "P9 Silver",
        "ticketPrice": "35",
        "winAbc": "10000",
        "winBc": "500",
        "winC": "50"
      }
    ],
    "tiers4d": [
      {
        "id": 225,
        "typeId": 103,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-18 18:21:38"
  }
}
```

---

<a id="put-api-v1-admin-price-tables-id"></a>
### PUT `/api/v1/admin/price-tables/:id`

Replace prices and tiers (tiers not sent are removed unless unsettled tickets use them)

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/price-tables/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `price1d` | string \| number | yes | — |
| `win1d` | string \| number | yes | — |
| `price2d` | string \| number | yes | — |
| `win2d` | string \| number | yes | — |
| `tiers3d` | object[] | no | max 20 items; default `[]` |
| `tiers3d[].id` | integer | no | — |
| `tiers3d[].typeId` | integer | yes | — |
| `tiers3d[].ticketPrice` | string \| number | yes | — |
| `tiers3d[].winAbc` | string \| number | no | default `"0"` |
| `tiers3d[].winBc` | string \| number | no | default `"0"` |
| `tiers3d[].winC` | string \| number | no | default `"0"` |
| `tiers4d` | object[] | no | max 20 items; default `[]` |
| `tiers4d[].id` | integer | no | — |
| `tiers4d[].typeId` | integer | yes | — |
| `tiers4d[].ticketPrice` | string \| number | yes | — |
| `tiers4d[].winAbcd` | string \| number | no | default `"0"` |
| `tiers4d[].winBcd` | string \| number | no | default `"0"` |
| `tiers4d[].winCd` | string \| number | no | default `"0"` |
| `tiers4d[].winD` | string \| number | no | default `"0"` |

Example:

```json
{
  "price1d": "10",
  "win1d": "100",
  "price2d": "20",
  "win2d": "1000",
  "tiers3d": [
    {
      "id": 463,
      "typeId": 101,
      "ticketPrice": "75",
      "winAbc": "25000",
      "winBc": "1000",
      "winC": "100"
    },
    {
      "typeId": 102,
      "ticketPrice": "40"
    }
  ],
  "tiers4d": [
    {
      "id": 225,
      "typeId": 103,
      "ticketPrice": "100",
      "winAbcd": "500000",
      "winBcd": "5000",
      "winCd": "500",
      "winD": "50"
    }
  ]
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 222,
    "subCategoryId": 53,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 463,
        "typeId": 101,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "75",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 465,
        "typeId": 102,
        "typeName": "P9 Silver",
        "label": "P9 Silver",
        "ticketPrice": "40",
        "winAbc": "0",
        "winBc": "0",
        "winC": "0"
      }
    ],
    "tiers4d": [
      {
        "id": 225,
        "typeId": 103,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-18 18:21:38"
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "TIER_IN_USE",
    "message": "A removed tier has tickets in draws without a result; keep it until the draw is settled",
    "details": {
      "tiers3d": [
        464
      ],
      "tiers4d": [],
      "openTickets": 1
    },
    "requestId": "e680a027-0659-4897-bc8b-2e1cb5d8a4ce"
  }
}
```

---

<a id="delete-api-v1-admin-price-tables-id"></a>
### DELETE `/api/v1/admin/price-tables/:id`

Delete a digit price table

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/price-tables/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 222,
    "deleted": true
  }
}
```

---

<a id="get-api-v1-admin-kubera-prices"></a>
### GET `/api/v1/admin/kubera-prices`

Kubera prices of an owner

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/kubera-prices` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `agentId` | integer | no | min 0 |
| `subCategoryId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/kubera-prices?agentId=0`

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "subCategoryId": 2,
      "agentId": 0,
      "ticketName": "A-J",
      "price": "13.00",
      "winAmount": "100.00",
      "createdAt": "2025-10-24 14:52:02",
      "updatedAt": "2025-10-24 14:55:29"
    }
  ]
}
```

---

<a id="post-api-v1-admin-kubera-prices"></a>
### POST `/api/v1/admin/kubera-prices`

Create a Kubera price

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/kubera-prices` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `subCategoryId` | integer | yes | — |
| `agentId` | integer | no | min 0; default `0` |
| `ticketName` | string | no | min length 1; max length 5; default `"A-J"` |
| `price` | string \| number | yes | — |
| `winAmount` | string \| number | yes | — |

Example:

```json
{
  "subCategoryId": 2,
  "agentId": 106,
  "ticketName": "A-J",
  "price": "14",
  "winAmount": "150"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 26,
    "subCategoryId": 2,
    "agentId": 106,
    "ticketName": "A-J",
    "price": "14.00",
    "winAmount": "150.00",
    "createdAt": "2026-11-18 18:23:23",
    "updatedAt": "2026-11-18 18:23:23"
  }
}
```

---

<a id="patch-api-v1-admin-kubera-prices-id"></a>
### PATCH `/api/v1/admin/kubera-prices/:id`

Update a Kubera price

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/kubera-prices/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ticketName` | string | no | min length 1; max length 5 |
| `price` | string \| number | no | — |
| `winAmount` | string \| number | no | — |

Example:

```json
{
  "price": "15"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 26,
    "subCategoryId": 2,
    "agentId": 106,
    "ticketName": "A-J",
    "price": "15.00",
    "winAmount": "150.00",
    "createdAt": "2026-11-18 18:23:23",
    "updatedAt": "2026-11-18 18:23:24"
  }
}
```

---

<a id="delete-api-v1-admin-kubera-prices-id"></a>
### DELETE `/api/v1/admin/kubera-prices/:id`

Delete a Kubera price

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/kubera-prices/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 26,
    "deleted": true
  }
}
```

---

## Admin: customers

<a id="get-api-v1-admin-users"></a>
### GET `/api/v1/admin/users`

Customers (filter by agent; agentId=0 = no agent)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/users` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `customers.view` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `agentId` | integer | no | min 0 |
| `search` | string | no | min length 1; max length 50 |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 473,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": null,
      "agentName": null,
      "agentReferralCode": null,
      "referralCode": null,
      "profileImageUrl": null,
      "updatedAt": ""
    },
    {
      "id": 472,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": null,
      "agentName": null,
      "agentReferralCode": null,
      "referralCode": null,
      "profileImageUrl": null,
      "updatedAt": ""
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 28,
    "totalPages": 2
  }
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-admin-users-csv"></a>
### GET `/api/v1/admin/users.csv`

Customers as CSV

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/users.csv` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `customers.view` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `agentId` | integer | no | min 0 |
| `search` | string | no | min length 1; max length 50 |

**Response — HTTP 200**

Request: `GET /api/v1/admin/users.csv?search=Phase9`

`text/csv; charset=utf-8`

```
S. No,User,MobileNo,Wallet,Winnings,Referral Code,Agent
1,Phase9 Customer 1,9876543210,0.00,0.00,,Phase9 Agent
2,Phase9 Customer 0,9876543210,500.00,0.00,,

```

---

<a id="get-api-v1-admin-users-id"></a>
### GET `/api/v1/admin/users/:id`

Customer with bank account and totals

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/users/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `customers.view` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 481,
    "name": "Sample Name",
    "mobile": "9876543210",
    "wallet": "0.00",
    "winnings": "0.00",
    "agentId": null,
    "agentName": null,
    "agentReferralCode": null,
    "referralCode": null,
    "profileImageUrl": null,
    "updatedAt": "",
    "bankAccount": null,
    "totalWithdrawn": "0.00",
    "pendingWithdrawals": 0,
    "pendingDeposits": 0
  }
}
```

---

<a id="patch-api-v1-admin-users-id"></a>
### PATCH `/api/v1/admin/users/:id`

Edit name, mobile, agent (customers.edit) or wallet (customers.wallet, needs a reason; without approvals.decide it waits for super admin approval — HTTP 202)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/users/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `customers.edit` or `customers.wallet` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | no | min length 2; max length 100 |
| `mobile` | string | no | pattern `^[6-9]\d{9}$` |
| `agentId` | integer | no | min 0 |
| `wallet` | string \| number | no | — |
| `reason` | string | no | min length 3; max length 200 |

Example:

```json
{
  "wallet": "500",
  "reason": "manual correction test"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 472,
    "name": "Sample Name",
    "mobile": "9876543210",
    "wallet": "500.00",
    "winnings": "0.00",
    "agentId": null,
    "agentName": null,
    "agentReferralCode": null,
    "referralCode": null,
    "profileImageUrl": null,
    "updatedAt": "2026-11-18 18:21:47",
    "bankAccount": null,
    "totalWithdrawn": "0.00",
    "pendingWithdrawals": 0,
    "pendingDeposits": 0
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "reason",
        "message": "A reason is required to change the wallet"
      }
    ],
    "requestId": "e283852d-40e7-4908-9439-b9791204acfa"
  }
}
```

---

<a id="delete-api-v1-admin-users-id"></a>
### DELETE `/api/v1/admin/users/:id`

Delete a customer without balance or pending requests

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/users/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `customers.delete` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 472,
    "deleted": true
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "USER_HAS_BALANCE",
    "message": "The customer still has a balance or pending requests",
    "details": {
      "wallet": "500.00",
      "winnings": "0.00",
      "pendingWithdrawals": 0,
      "pendingDeposits": 0
    },
    "requestId": "584bc332-e4d2-45a4-8ce1-141ac43d7b40"
  }
}
```

---

<a id="get-api-v1-admin-transactions"></a>
### GET `/api/v1/admin/transactions`

All wallet transactions

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/transactions` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `transactions.view` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `userId` | integer | no | — |
| `type` | string | no | max length 50 |
| `status` | enum | no | one of `Completed`, `Pending`, `Failed` |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 366,
      "transactionId": "TXN6ADA15905C0ED",
      "userId": 28,
      "customerName": "Sample Name",
      "customerMobile": "9876543210",
      "type": "Ticket Purchase",
      "amount": "156.00",
      "status": "Completed",
      "date": "2026-10-22 19:24:24"
    },
    {
      "id": 365,
      "transactionId": "TXN6ADA1576D9BB6",
      "userId": 28,
      "customerName": "Sample Name",
      "customerMobile": "9876543210",
      "type": "Ticket Purchase",
      "amount": "420.00",
      "status": "Completed",
      "date": "2026-10-22 19:23:58"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 366,
    "totalPages": 19
  }
}
```

_Lists shortened to 2 entries._

---

## Admin: engagement

<a id="get-api-v1-admin-banners"></a>
### GET `/api/v1/admin/banners`

All banners

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/banners` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 6,
      "title": "Banner Three",
      "description": "Test Banner Three Description",
      "imageUrl": "https://chakrayudha.in/chakra/admin/uploads/banners/1762242879_banner_three.jpeg",
      "startDate": "2025-11-04",
      "endDate": "2026-11-04",
      "status": "active"
    },
    {
      "id": 5,
      "title": "Banner Two",
      "description": "Test Banner two Description",
      "imageUrl": "https://chakrayudha.in/chakra/admin/uploads/banners/1762242800_banner_two.jpeg",
      "startDate": "2025-11-04",
      "endDate": "2026-11-04",
      "status": "active"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-banners"></a>
### POST `/api/v1/admin/banners`

Create a banner (multipart, image required)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/banners` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: multipart/form-data` |

**Request body** (multipart form)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `title` | string | yes | min length 1; max length 255 |
| `description` | string | no | max length 1000; default `""` |
| `startDate` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$` |
| `endDate` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$` |
| `status` | enum | no | one of `active`, `inactive`; default `"active"` |
| `image` | string | no | — |

Example fields:

```json
{
  "title": "Phase9 test banner",
  "startDate": "2099-01-01",
  "endDate": "2099-12-31"
}
```

Files: `image` (image/png)

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 28,
    "title": "Phase9 test banner",
    "description": "",
    "imageUrl": "http://localhost:4000/uploads/banners/1795006310_promoone.png",
    "startDate": "2099-01-01",
    "endDate": "2099-12-31",
    "status": "active"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "INVALID_FILE",
    "message": "File type not allowed. Accepted: jpg, jpeg, png, gif, webp",
    "requestId": "1868e95d-cbba-4816-8fe5-34dd0718f0b7"
  }
}
```

---

<a id="patch-api-v1-admin-banners-id"></a>
### PATCH `/api/v1/admin/banners/:id`

Update a banner (multipart, image optional)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/banners/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: multipart/form-data` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (multipart form)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `title` | string | no | min length 1; max length 255 |
| `description` | string | no | max length 1000; default `""` |
| `startDate` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `endDate` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `status` | enum | no | one of `active`, `inactive`; default `"active"` |
| `image` | string | no | — |

Example fields:

```json
{
  "status": "inactive"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 28,
    "title": "Phase9 test banner",
    "description": "",
    "imageUrl": "http://localhost:4000/uploads/banners/1795006310_promoone.png",
    "startDate": "2099-01-01",
    "endDate": "2099-12-31",
    "status": "inactive"
  }
}
```

---

<a id="delete-api-v1-admin-banners-id"></a>
### DELETE `/api/v1/admin/banners/:id`

Delete a banner

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/banners/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 28,
    "deleted": true
  }
}
```

---

<a id="get-api-v1-admin-payment-accounts"></a>
### GET `/api/v1/admin/payment-accounts`

UPI accounts used for deposits

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/payment-accounts` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `payment_accounts.manage` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 6,
      "name": "Sample Name",
      "upiId": "sample@okaxis",
      "timeSlot": "06:00 PM - 08:00 PM",
      "qrCodeUrl": "http://localhost:4000/uploads/qr_image/adb00965214057f45fb2fae6a873b9ac.jpeg"
    }
  ]
}
```

---

<a id="post-api-v1-admin-payment-accounts"></a>
### POST `/api/v1/admin/payment-accounts`

Add a UPI account (multipart, QR code required)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/payment-accounts` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `payment_accounts.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: multipart/form-data` |

**Request body** (multipart form)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | yes | min length 1; max length 100 |
| `upiId` | string | yes | pattern `^[\w.-]{2,}@[a-zA-Z]{2,}$` |
| `timeSlot` | enum | yes | one of `06:00 AM - 09:00 AM`, `09:00 AM - 12:00 PM`, `12:00 PM - 03:00 PM`, `03:00 PM - 06:00 PM`, `06:00 PM - 08:00 PM`, `08:00 PM - 10:00 PM`, `10:00 PM - 02:00 AM`, `02:00 AM - 06:00 AM` |
| `qrCode` | string | no | — |

Example fields:

```json
{
  "name": "Sample Name",
  "upiId": "sample@okaxis",
  "timeSlot": "06:00 AM - 09:00 AM"
}
```

Files: `qrCode` (image/png)

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 51,
    "name": "Sample Name",
    "upiId": "sample@okaxis",
    "timeSlot": "06:00 AM - 09:00 AM",
    "qrCodeUrl": "http://localhost:4000/uploads/qr_image/bf771525ce2cd99ccec227da68460114.png"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "timeSlot",
        "message": "Invalid option: expected one of \"06:00 AM - 09:00 AM\"|\"09:00 AM - 12:00 PM\"|\"12:00 PM - 03:00 PM\"|\"03:00 PM - 06:00 PM\"|\"06:00 PM - 08:00 PM\"|\"08:00 PM - 10:00 PM\"|\"10:00 PM - 02:00 AM\"|\"02:00 AM - 06:00 AM\""
      }
    ],
    "requestId": "383f4fdd-1fae-44d6-8a7a-94ffc4d6d506"
  }
}
```

---

<a id="patch-api-v1-admin-payment-accounts-id"></a>
### PATCH `/api/v1/admin/payment-accounts/:id`

Update a UPI account (multipart, QR code optional)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/payment-accounts/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `payment_accounts.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: multipart/form-data` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (multipart form)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | no | min length 1; max length 100 |
| `upiId` | string | no | pattern `^[\w.-]{2,}@[a-zA-Z]{2,}$` |
| `timeSlot` | enum | no | one of `06:00 AM - 09:00 AM`, `09:00 AM - 12:00 PM`, `12:00 PM - 03:00 PM`, `03:00 PM - 06:00 PM`, `06:00 PM - 08:00 PM`, `08:00 PM - 10:00 PM`, `10:00 PM - 02:00 AM`, `02:00 AM - 06:00 AM` |
| `qrCode` | string | no | — |

Example fields:

```json
{
  "timeSlot": "09:00 AM - 12:00 PM"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 52,
    "name": "Sample Name",
    "upiId": "sample@okaxis",
    "timeSlot": "09:00 AM - 12:00 PM",
    "qrCodeUrl": "http://localhost:4000/uploads/qr_image/263cae8edc3a3aefe731309189ac5094.png"
  }
}
```

---

<a id="delete-api-v1-admin-payment-accounts-id"></a>
### DELETE `/api/v1/admin/payment-accounts/:id`

Delete a UPI account

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/payment-accounts/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `payment_accounts.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 51,
    "deleted": true
  }
}
```

---

<a id="get-api-v1-admin-notifications"></a>
### GET `/api/v1/admin/notifications`

Sent notifications (one entry per broadcast)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/notifications` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/notifications?limit=100`

```json
{
  "success": true,
  "data": [
    {
      "id": 796,
      "title": "phase9-test-c46277a5",
      "message": "hello all",
      "sentDate": "2026-11-18 18:21:51",
      "recipients": 27,
      "read": 0
    },
    {
      "id": 795,
      "title": "phase9-test-c46277a5",
      "message": "hello one",
      "sentDate": "2026-11-18 18:21:51",
      "recipients": 1,
      "read": 0
    }
  ],
  "meta": {
    "page": 1,
    "limit": 100,
    "total": 5,
    "totalPages": 1
  }
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-notifications"></a>
### POST `/api/v1/admin/notifications`

Send to every customer, or to one customer with userId

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/notifications` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `title` | string | yes | min length 1; max length 255 |
| `message` | string | yes | min length 1; max length 2000 |
| `userId` | integer | no | — |

Example:

```json
{
  "title": "phase9-test-c46277a5",
  "message": "hello one",
  "userId": 473
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "title": "phase9-test-c46277a5",
    "message": "hello one",
    "sentDate": "2026-11-18 18:21:51",
    "recipients": 1
  }
}
```

---

<a id="patch-api-v1-admin-notifications-id"></a>
### PATCH `/api/v1/admin/notifications/:id`

Edit a notification (all copies of its broadcast)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/notifications/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `title` | string | no | min length 1; max length 255 |
| `message` | string | no | min length 1; max length 2000 |

Example:

```json
{
  "message": "Hello again"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 827,
    "updated": 1
  }
}
```

---

<a id="delete-api-v1-admin-notifications-id"></a>
### DELETE `/api/v1/admin/notifications/:id`

Delete a broadcast (broadcast=false: only this copy)

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/notifications/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `broadcast` | enum | no | one of `true`, `false`; default `"true"` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 796,
    "deleted": 27
  }
}
```

---

<a id="get-api-v1-admin-support-requests"></a>
### GET `/api/v1/admin/support-requests`

Customer support requests

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/support-requests` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `support.manage` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `unread` | enum | no | one of `true`, `false` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/support-requests?limit=5`

```json
{
  "success": true,
  "data": [
    {
      "id": 5,
      "userId": 4,
      "customerName": null,
      "customerMobile": null,
      "message": "I can't withdraw my money",
      "createdAt": "2025-10-26 03:03:23",
      "read": true
    },
    {
      "id": 4,
      "userId": 2,
      "customerName": null,
      "customerMobile": null,
      "message": "issue",
      "createdAt": "2025-10-26 02:57:43",
      "read": true
    }
  ],
  "meta": {
    "page": 1,
    "limit": 5,
    "total": 5,
    "totalPages": 1
  }
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-support-requests-mark-read"></a>
### POST `/api/v1/admin/support-requests/mark-read`

Mark support requests read (all, or the given ids)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/support-requests/mark-read` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `support.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ids` | integer[] | no | max 500 items |

Example:

```json
{
  "ids": [
    86
  ]
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "updated": 1
  }
}
```

---

## Admin: exposure

<a id="get-api-v1-admin-draws-drawid-exposure"></a>
### GET `/api/v1/admin/draws/:drawId/exposure`

Digit draw: cap per number and the numbers that would cost most (EXPOSURE_LIMIT_MODE)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/exposure` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `results.declare` or `reports.bidding` or `holds.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "kind": "digits",
    "drawId": 2279,
    "mode": "report",
    "cap": "235393.27",
    "capPercent": 70,
    "capMinimum": "10000.00",
    "expectedSales": "336276.10",
    "historyDraws": 10,
    "salesSoFar": "109.00",
    "ticketsSoFar": 4,
    "shopSalesSoFar": "109.00",
    "numbersOverCap": 0,
    "rows": [
      {
        "game": "3D",
        "position": "ABC",
        "number": "312",
        "tickets": 1,
        "topPrize": "30000.00",
        "liability": "30000.00",
        "percentOfCap": 12.7,
        "overCap": false
      },
      {
        "game": "2D",
        "position": "AB",
        "number": "12",
        "tickets": 1,
        "topPrize": "1000.00",
        "liability": "1000.00",
        "percentOfCap": 0.4,
        "overCap": false
      }
    ]
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Draw not found",
    "requestId": "3728ff87-46f2-437d-a46c-aef385629915"
  }
}
```

---

<a id="get-api-v1-admin-kubera-draws-drawid-exposure"></a>
### GET `/api/v1/admin/kubera-draws/:drawId/exposure`

Kubera draw: cap per number and the numbers that would cost most

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/kubera-draws/:drawId/exposure` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `results.declare` or `reports.bidding` or `holds.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

## Admin: jobs

<a id="get-api-v1-admin-jobs"></a>
### GET `/api/v1/admin/jobs`

Job schedule, mode and recent runs

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/jobs` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `jobs.manage` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `job` | enum | no | one of `digit-draws`, `kubera-draws`, `earnings-reset`, `cleanup` |
| `limit` | integer | no | min 1; max 200; default `50` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/jobs?job=digit-draws`

```json
{
  "success": true,
  "data": {
    "mode": "shadow",
    "jobs": [
      {
        "name": "Sample Name",
        "description": "Create the digit draws of the day from the draw templates",
        "time": "00:05",
        "graceMinutes": 1434
      },
      {
        "name": "Sample Name",
        "description": "Create the 21 Kubera draws of the next day",
        "time": "19:40",
        "graceMinutes": 259
      }
    ],
    "runs": [
      {
        "id": "6076",
        "job": "digit-draws",
        "runKey": "manual-20990203002200-becdf3",
        "status": "succeeded",
        "startedAt": "2099-02-03 00:22:00",
        "finishedAt": "2099-02-03 00:22:00",
        "error": null,
        "details": {
          "mode": "live",
          "expected": 9,
          "created": 9,
          "createdDraws": [
            {
              "templateId": 1,
              "category": "1",
              "sub_category": "6",
              "draw_date": "2099-02-04",
              "start_time": "15:15:00",
              "end_time": "15:00:00",
              "draw_time": "15:10:00"
            },
            {
              "templateId": 2,
              "category": "1",
              "sub_category": "7",
              "draw_date": "2099-02-03",
              "start_time": "08:00:00",
              "end_time": "12:55:00",
              "draw_time": "13:05:00"
            }
          ]
        }
      },
      {
        "id": "6070",
        "job": "digit-draws",
        "runKey": "2099-02-03",
        "status": "succeeded",
        "startedAt": "2099-02-03 00:53:00",
        "finishedAt": "2099-02-03 00:53:00",
        "error": null,
        "details": {
          "mode": "shadow",
          "expected": 9,
          "missing": [],
          "duplicated": []
        }
      }
    ]
  }
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-jobs-name-run"></a>
### POST `/api/v1/admin/jobs/:name/run`

Run a job now (shadow = check only, live = do the work)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/jobs/:name/run` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `jobs.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `name` | enum | one of `digit-draws`, `kubera-draws`, `earnings-reset`, `cleanup` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `date` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `mode` | enum | no | one of `shadow`, `live` |

Example:

```json
{
  "date": "2099-02-01",
  "mode": "shadow"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "job": "kubera-draws",
    "runKey": "manual-20261118182430-1c7184",
    "mode": "shadow",
    "status": "succeeded",
    "runId": 6083,
    "details": {
      "drawDate": "2099-02-02",
      "subCategories": 1,
      "draws": 21,
      "problems": []
    },
    "durationMs": 83
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "name",
        "message": "Invalid option: expected one of \"digit-draws\"|\"kubera-draws\"|\"earnings-reset\"|\"cleanup\""
      }
    ],
    "requestId": "882f051d-35e3-429c-8ddc-693a9c01d78b"
  }
}
```

---

## Admin: reports

<a id="get-api-v1-admin-dashboard"></a>
### GET `/api/v1/admin/dashboard`

Dashboard of my role: operations / finance / approvals sections by permission, today’s draws and the daily trend (super admin also gets the original flat fields)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/dashboard` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `dashboard.operations` or `dashboard.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `days` | integer | no | min 7; max 90; default `14` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "operations": {
      "customers": 27,
      "digitDraws": {
        "today": 0,
        "awaitingResult": 0
      },
      "kuberaDraws": {
        "today": 0,
        "awaitingResult": 0
      },
      "unreadSupportRequests": 0,
      "today": {
        "tickets": {
          "digits": 0,
          "kubera": 0
        }
      },
      "drawsToday": []
    },
    "trend": {
      "from": "2026-11-05",
      "to": "2026-11-18",
      "points": [
        {
          "date": "2026-11-05",
          "digitsTickets": 0,
          "kuberaTickets": 0
        },
        {
          "date": "2026-11-06",
          "digitsTickets": 0,
          "kuberaTickets": 0
        }
      ]
    }
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 422**

Request: `GET /api/v1/admin/dashboard?days=3`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "days",
        "message": "Too small: expected number to be >=7"
      }
    ],
    "requestId": "12ddaefc-eb0d-4162-9627-e920d9389ad0"
  }
}
```

---

<a id="get-api-v1-agent-dashboard"></a>
### GET `/api/v1/agent/dashboard`

Agent dashboard: own customers, commission balance, payouts and daily trend

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/dashboard` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `days` | integer | no | min 7; max 90; default `14` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "customers": 2,
    "draws": 1699,
    "results": 35,
    "commissionEarned": "511.00",
    "totalSales": "2440.00",
    "commissionBalance": "511.00",
    "paidOut": "210.00",
    "trend": {
      "from": "2026-11-05",
      "to": "2026-11-18",
      "points": [
        {
          "date": "2026-11-05",
          "digitsTickets": 0,
          "kuberaTickets": 0,
          "digitsSales": "0.00",
          "kuberaSales": "0.00",
          "winnings": "0.00"
        },
        {
          "date": "2026-11-06",
          "digitsTickets": 0,
          "kuberaTickets": 0,
          "digitsSales": "0.00",
          "kuberaSales": "0.00",
          "winnings": "0.00"
        }
      ]
    }
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 403**

```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "You do not have access to this resource",
    "requestId": "6eb93ad9-7bc1-4129-a2de-2c698a19d9ab"
  }
}
```

---

<a id="get-api-v1-admin-draws-drawid-bidding"></a>
### GET `/api/v1/admin/draws/:drawId/bidding`

Tickets sold per number/position/tier, with holds

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/bidding` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.bidding` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `agentId` | integer | no | — |
| `userId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/draws/3/bidding?userId=487`

```json
{
  "success": true,
  "data": {
    "draw": {
      "id": 3,
      "subCategoryId": 7,
      "drawDate": "2025-11-17",
      "drawTime": "17:52:00"
    },
    "lines": [
      {
        "number": "2",
        "position": "A",
        "typeId": null,
        "typeName": null,
        "count": 2
      },
      {
        "number": "2224",
        "position": "ABCD",
        "typeId": 7,
        "typeName": "4d Diamond",
        "count": 1
      }
    ],
    "holds": [],
    "totalTickets": 7
  }
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-admin-draws-drawid-bidding-csv"></a>
### GET `/api/v1/admin/draws/:drawId/bidding.csv`

Bidding report as CSV

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/bidding.csv` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.bidding` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `agentId` | integer | no | — |
| `userId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/draws/3/bidding.csv?userId=487`

`text/csv; charset=utf-8`

```
number,position,type_id,type_name,count
2,A,,,2
2224,ABCD,7,4d Diamond,1
224,ABC,8,3D Diamond,2
24,BC,,,1
9,B,,,1

```

---

<a id="put-api-v1-admin-draws-drawid-holds"></a>
### PUT `/api/v1/admin/draws/:drawId/holds`

Hold tickets of a position/tier (0 removes; max = tickets sold)

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/draws/:drawId/holds` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `holds.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `position` | enum | yes | one of `A`, `B`, `C`, `AB`, `BC`, `AC`, `ABC`, `ABCD` |
| `typeId` | integer | no | default `null` |
| `count` | integer | yes | min 0 |

Example:

```json
{
  "position": "A",
  "count": 1
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "action": "created",
    "count": 1,
    "allowed": 2
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "typeId",
        "message": "Unknown 3D/4D type"
      }
    ],
    "requestId": "b3501491-cd70-476f-91a9-df106dbf074d"
  }
}
```

---

<a id="get-api-v1-admin-kubera-draws-drawid-bidding"></a>
### GET `/api/v1/admin/kubera-draws/:drawId/bidding`

Kubera tickets sold per position and number

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/kubera-draws/:drawId/bidding` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.bidding` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `agentId` | integer | no | — |
| `userId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/kubera-draws/50/bidding?userId=487`

```json
{
  "success": true,
  "data": {
    "draw": {
      "id": 50,
      "drawDate": "2025-10-25",
      "drawTime": "13:17:00"
    },
    "lines": [
      {
        "position": "A",
        "number": "6",
        "count": 2,
        "amount": "26.00"
      },
      {
        "position": "B",
        "number": "9",
        "count": 1,
        "amount": "13.00"
      }
    ],
    "totalTickets": 3
  }
}
```

---

## Admin: result sources

<a id="get-api-v1-admin-result-sources"></a>
### GET `/api/v1/admin/result-sources`

Every lottery with its result source (official / random)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/result-sources` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `results.declare` or `catalogue.manage` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "kind": "kubera",
      "subCategoryId": 2,
      "lottery": "Kubera Win Win",
      "source": "random",
      "officialName": null,
      "officialUrl": null,
      "isDefault": true,
      "updatedAt": null
    },
    {
      "kind": "digits",
      "subCategoryId": 6,
      "lottery": "kerala lottery",
      "source": "official",
      "officialName": null,
      "officialUrl": null,
      "isDefault": true,
      "updatedAt": null
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="put-api-v1-admin-result-sources-kind-subcategoryid"></a>
### PUT `/api/v1/admin/result-sources/:kind/:subCategoryId`

Set where a lottery’s result comes from (super admin)

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/result-sources/:kind/:subCategoryId` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `kind` | enum | one of `digits`, `kubera` |
| `subCategoryId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `source` | enum | yes | one of `official`, `random` |
| `officialName` | string | no | min length 2; max length 100 |
| `officialUrl` | string | no | max length 255; uri |

Example:

```json
{
  "source": "official",
  "officialName": "Dear lottery (Nagaland)",
  "officialUrl": "https://example.org/results"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "kind": "digits",
    "subCategoryId": 7,
    "source": "official",
    "officialName": "Dear lottery (Nagaland)",
    "officialUrl": "https://example.org/results",
    "isDefault": false
  }
}
```

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Lottery not found",
    "requestId": "65f38ff5-f979-48db-a589-8c9ccf669889"
  }
}
```

---

<a id="get-api-v1-admin-draws-drawid-result-source"></a>
### GET `/api/v1/admin/draws/:drawId/result/source`

Result source of a digit draw and its recorded draw

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/result/source` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `results.declare` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "kind": "digits",
    "subCategoryId": 7,
    "source": "official",
    "officialName": null,
    "officialUrl": null,
    "isDefault": false,
    "recorded": {
      "method": "official",
      "value": "5679",
      "officialReference": "Dear 1 PM draw, 02-01-2001 (corrected: misread last digit)",
      "rng": null,
      "recordedBy": {
        "type": "admin",
        "id": 1
      },
      "recordedAt": "2026-11-18 18:23:56",
      "updatedAt": "2026-11-18 18:23:59"
    }
  }
}
```

---

<a id="get-api-v1-admin-kubera-draws-drawid-result-source"></a>
### GET `/api/v1/admin/kubera-draws/:drawId/result/source`

Result source of a Kubera draw and its recorded draw

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/kubera-draws/:drawId/result/source` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `results.declare` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "kind": "kubera",
    "subCategoryId": 2,
    "source": "random",
    "officialName": null,
    "officialUrl": null,
    "isDefault": true,
    "recorded": null
  }
}
```

---

<a id="post-api-v1-admin-draws-drawid-result-random-draw"></a>
### POST `/api/v1/admin/draws/:drawId/result/random-draw`

Draw the random number of a house-game digit draw (once; recorded)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/draws/:drawId/result/random-draw` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.declare` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "method": "random",
    "value": "6055",
    "officialReference": null,
    "rng": "node:crypto.randomInt",
    "recordedBy": {
      "type": "admin",
      "id": 1
    },
    "recordedAt": "2026-11-18 18:23:56",
    "updatedAt": null,
    "alreadyDrawn": false
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "RESULT_SOURCE_OFFICIAL",
    "message": "This lottery takes its result from the official draw",
    "requestId": "fd6d9457-7999-4341-a314-0e48bc097dcc"
  }
}
```

---

<a id="post-api-v1-admin-kubera-draws-drawid-result-random-draw"></a>
### POST `/api/v1/admin/kubera-draws/:drawId/result/random-draw`

Draw the random Kubera numbers of a draw (once; recorded)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/kubera-draws/:drawId/result/random-draw` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.declare` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "method": "random",
    "value": "A=3,B=6,C=4,D=2,E=1,F=5,G=4,H=9,I=5,J=0",
    "officialReference": null,
    "rng": "node:crypto.randomInt",
    "recordedBy": {
      "type": "staff",
      "id": 164
    },
    "recordedAt": "2026-11-18 18:22:08",
    "updatedAt": null,
    "alreadyDrawn": false
  }
}
```

---

## Admin: results

<a id="get-api-v1-admin-draws-drawid-result-preview"></a>
### GET `/api/v1/admin/draws/:drawId/result/preview`

What declaring this digit result would pay (read-only; nothing is changed)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/result/preview` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `results.declare` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `winningNumber` | string | yes | pattern `^\d{4}$` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/draws/2303/result/preview?winningNumber=1123`

```json
{
  "success": true,
  "data": {
    "drawId": 2303,
    "drawAt": "2001-03-01 13:05:00",
    "drawFinished": true,
    "resultDeclared": false,
    "totalWinnings": "200.00",
    "totalAgentCommission": "0.00",
    "netToCustomers": "200.00",
    "winningLines": 1,
    "winningUsers": 1
  }
}
```

**Error example — HTTP 422**

Request: `GET /api/v1/admin/draws/2303/result/preview?winningNumber=12a4`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "winningNumber",
        "message": "The winning number has 4 digits"
      }
    ],
    "requestId": "f3295c44-90dc-43ce-ab76-b3fc5c5fb54d"
  }
}
```

---

<a id="get-api-v1-admin-kubera-draws-drawid-result-preview"></a>
### GET `/api/v1/admin/kubera-draws/:drawId/result/preview`

What declaring this Kubera result would pay (read-only; nothing is changed)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/kubera-draws/:drawId/result/preview` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `results.declare` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `numbers` | string | yes | pattern `^\d{10}$`; The 10 winning digits for positions A–J, e.g. 1234567890 |

**Response — HTTP 200**

Request: `GET /api/v1/admin/kubera-draws/6044/result/preview?numbers=1000000000`

```json
{
  "success": true,
  "data": {
    "drawId": 6044,
    "drawAt": "2001-03-01 10:20:00",
    "drawFinished": true,
    "resultDeclared": false,
    "totalWinnings": "100.00",
    "totalAgentCommission": "0.00",
    "netToCustomers": "100.00",
    "winningLines": 1,
    "winningUsers": 1
  }
}
```

**Error example — HTTP 422**

Request: `GET /api/v1/admin/kubera-draws/6044/result/preview?numbers=123456789`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "numbers",
        "message": "Ten digits, one per position A to J"
      }
    ],
    "requestId": "320eb92c-5299-4203-9843-71ca1e037a02"
  }
}
```

---

<a id="get-api-v1-admin-draws-drawid-result"></a>
### GET `/api/v1/admin/draws/:drawId/result`

Result, payout summary and winners of a digit draw

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/result` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/draws/2277/result?limit=3`

```json
{
  "success": true,
  "data": {
    "drawId": 2277,
    "result": {
      "winningNumber": "4123"
    },
    "settlement": {
      "id": 242,
      "status": "settled",
      "totalWinnings": "232400.00",
      "totalAgentCommission": "250.00",
      "winningLines": 7,
      "winningUsers": 2,
      "settledAt": "2099-12-31 13:10:00"
    },
    "winners": [
      {
        "id": 4759,
        "user_id": 480,
        "user_name": "Sample Name",
        "game_type": "4D",
        "selected_position": "ABCD",
        "number": "4123",
        "count": 2,
        "amount": "13.00",
        "winning_amount": "200000.00"
      },
      {
        "id": 4757,
        "user_id": 480,
        "user_name": "Sample Name",
        "game_type": "3D",
        "selected_position": "ABC",
        "number": "123",
        "count": 1,
        "amount": "13.00",
        "winning_amount": "30000.00"
      }
    ]
  },
  "meta": {
    "page": 1,
    "limit": 3,
    "total": 7,
    "totalPages": 3
  }
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-draws-drawid-result"></a>
### POST `/api/v1/admin/draws/:drawId/result`

Declare a digit result and pay the winners (without approvals.decide: queued for super admin approval, HTTP 202)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/draws/:drawId/result` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.declare` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `winningNumber` | string | yes | pattern `^\d{4}$` |
| `officialReference` | string | no | min length 3; max length 200; Official draw this result comes from (required for official-source lotteries) |

Example:

```json
{
  "winningNumber": "1234",
  "officialReference": "Dear lottery official draw (test)"
}
```

**Response — HTTP 202**

```json
{
  "success": true,
  "data": {
    "approvalRequired": true,
    "approval": {
      "id": 108,
      "type": "result.declare.digits",
      "status": "pending",
      "entity": {
        "type": "lotterygames",
        "id": "2276"
      },
      "payload": {
        "drawId": 2276,
        "winningNumber": "1234",
        "officialReference": "Dear lottery official draw (test)"
      },
      "reason": null,
      "requestedBy": {
        "type": "staff",
        "id": 164
      },
      "requestedAt": "2026-11-18 18:22:07",
      "decidedBy": null,
      "decidedAt": null,
      "decisionNote": null,
      "result": null
    }
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "officialReference",
        "message": "Give the official draw this result comes from"
      }
    ],
    "requestId": "e6ac9592-ce18-4a1e-b6b2-1dd07ae59a10"
  }
}
```

---

<a id="put-api-v1-admin-draws-drawid-result"></a>
### PUT `/api/v1/admin/draws/:drawId/result`

Correct a digit result: reverses the previous payout and pays the new winners

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/draws/:drawId/result` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.correct` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `winningNumber` | string | yes | pattern `^\d{4}$` |
| `officialReference` | string | no | min length 3; max length 200; Official draw this result comes from (required for official-source lotteries) |

Example:

```json
{
  "winningNumber": "9993",
  "officialReference": "Test official draw (results.test)"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 2277,
    "winningNumber": "9993",
    "previousNumber": "4123",
    "reversal": {
      "reversed": true,
      "totalWinnings": "232400.00",
      "usersAffected": 2,
      "negativeBalances": []
    },
    "settlement": {
      "settlementId": 243,
      "totalWinnings": "103500.00",
      "totalAgentCommission": "60.00",
      "winningLines": 6,
      "winningUsers": 2,
      "shop": {
        "shopWinnings": "0.00",
        "shopWinningLines": 0
      }
    }
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "LEGACY_SETTLEMENT",
    "message": "This result was paid by the PHP system and cannot be corrected exactly",
    "requestId": "d9b48a67-478c-46f3-8614-ba9978f5fc54"
  }
}
```

---

<a id="delete-api-v1-admin-draws-drawid-result"></a>
### DELETE `/api/v1/admin/draws/:drawId/result`

Delete a digit result and reverse its payout

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/draws/:drawId/result` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.correct` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 2277,
    "deletedNumber": "9993",
    "reversal": {
      "reversed": true,
      "totalWinnings": "103500.00",
      "usersAffected": 2,
      "negativeBalances": [
        {
          "userId": 480,
          "amount": "-290.00"
        }
      ]
    }
  }
}
```

---

<a id="get-api-v1-admin-kubera-draws-drawid-result"></a>
### GET `/api/v1/admin/kubera-draws/:drawId/result`

Result, payout summary and winners of a Kubera draw

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/kubera-draws/:drawId/result` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 5997,
    "result": {
      "numbers": {
        "A": "3",
        "B": "6",
        "C": "5",
        "D": "6",
        "E": "3",
        "F": "3",
        "G": "7",
        "H": "1",
        "I": "1",
        "J": "2"
      }
    },
    "settlement": {
      "id": 246,
      "status": "settled",
      "totalWinnings": "300.00",
      "totalAgentCommission": "10.00",
      "winningLines": 2,
      "winningUsers": 2,
      "settledAt": "2099-12-31 10:25:00"
    },
    "winners": [
      {
        "id": 600,
        "user_id": 479,
        "user_name": "Sample Name",
        "game_type": "kubera",
        "selected_position": "A",
        "number": "3",
        "count": 2,
        "amount": "26.00",
        "winning_amount": "200.00"
      },
      {
        "id": 601,
        "user_id": 480,
        "user_name": "Sample Name",
        "game_type": "kubera",
        "selected_position": "C",
        "number": "5",
        "count": 1,
        "amount": "13.00",
        "winning_amount": "100.00"
      }
    ]
  },
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 2,
    "totalPages": 1
  }
}
```

---

<a id="post-api-v1-admin-kubera-draws-drawid-result"></a>
### POST `/api/v1/admin/kubera-draws/:drawId/result`

Declare a Kubera result and pay the winners (without approvals.decide: queued for super admin approval, HTTP 202)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/kubera-draws/:drawId/result` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.declare` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `numbers` | object | yes | — |
| `numbers.A` | string | yes | pattern `^\d$` |
| `numbers.B` | string | yes | pattern `^\d$` |
| `numbers.C` | string | yes | pattern `^\d$` |
| `numbers.D` | string | yes | pattern `^\d$` |
| `numbers.E` | string | yes | pattern `^\d$` |
| `numbers.F` | string | yes | pattern `^\d$` |
| `numbers.G` | string | yes | pattern `^\d$` |
| `numbers.H` | string | yes | pattern `^\d$` |
| `numbers.I` | string | yes | pattern `^\d$` |
| `numbers.J` | string | yes | pattern `^\d$` |
| `officialReference` | string | no | min length 3; max length 200; Official draw this result comes from (required for official-source lotteries) |

Example:

```json
{
  "numbers": {
    "A": "3",
    "B": "6",
    "C": "4",
    "D": "2",
    "E": "1",
    "F": "5",
    "G": "4",
    "H": "9",
    "I": "5",
    "J": "0"
  }
}
```

**Response — HTTP 202**

```json
{
  "success": true,
  "data": {
    "approvalRequired": true,
    "approval": {
      "id": 110,
      "type": "result.declare.kubera",
      "status": "pending",
      "entity": {
        "type": "kubera_lotterygames",
        "id": "5996"
      },
      "payload": {
        "drawId": 5996,
        "numbers": {
          "A": "3",
          "B": "6",
          "C": "4",
          "D": "2",
          "E": "1",
          "F": "5",
          "G": "4",
          "H": "9",
          "I": "5",
          "J": "0"
        }
      },
      "reason": null,
      "requestedBy": {
        "type": "staff",
        "id": 164
      },
      "requestedAt": "2026-11-18 18:22:08",
      "decidedBy": null,
      "decidedAt": null,
      "decisionNote": null,
      "result": null
    }
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "RESULT_NOT_DRAWN",
    "message": "Draw the random number for this draw first; only it can be declared",
    "requestId": "490a9be6-1bed-4680-ba87-01ec384d9beb"
  }
}
```

---

<a id="put-api-v1-admin-kubera-draws-drawid-result"></a>
### PUT `/api/v1/admin/kubera-draws/:drawId/result`

Correct a Kubera result: reverses the previous payout and pays the new winners

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/kubera-draws/:drawId/result` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.correct` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `numbers` | object | yes | — |
| `numbers.A` | string | yes | pattern `^\d$` |
| `numbers.B` | string | yes | pattern `^\d$` |
| `numbers.C` | string | yes | pattern `^\d$` |
| `numbers.D` | string | yes | pattern `^\d$` |
| `numbers.E` | string | yes | pattern `^\d$` |
| `numbers.F` | string | yes | pattern `^\d$` |
| `numbers.G` | string | yes | pattern `^\d$` |
| `numbers.H` | string | yes | pattern `^\d$` |
| `numbers.I` | string | yes | pattern `^\d$` |
| `numbers.J` | string | yes | pattern `^\d$` |
| `officialReference` | string | no | min length 3; max length 200; Official draw this result comes from (required for official-source lotteries) |

Example:

```json
{
  "numbers": {
    "A": "3",
    "B": "6",
    "C": "5",
    "D": "0",
    "E": "3",
    "F": "3",
    "G": "7",
    "H": "1",
    "I": "1",
    "J": "2"
  },
  "officialReference": "Test official draw (results.test)"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 5997,
    "numbers": {
      "A": "3",
      "B": "6",
      "C": "5",
      "D": "0",
      "E": "3",
      "F": "3",
      "G": "7",
      "H": "1",
      "I": "1",
      "J": "2"
    },
    "reversal": {
      "reversed": true,
      "totalWinnings": "300.00",
      "usersAffected": 2,
      "negativeBalances": []
    },
    "settlement": {
      "settlementId": 247,
      "totalWinnings": "700.00",
      "totalAgentCommission": "50.00",
      "winningLines": 3,
      "winningUsers": 2,
      "shop": {
        "shopWinnings": "0.00",
        "shopWinningLines": 0
      }
    }
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "RESULT_NOT_FROM_DRAW",
    "message": "Only the number drawn by the server can be declared for this draw",
    "details": {
      "drawn": "A=0,B=9,C=3,D=8,E=5,F=2,G=2,H=0,I=1,J=6"
    },
    "requestId": "c6b7981b-176c-412b-9f9a-1298970bf1ee"
  }
}
```

---

<a id="delete-api-v1-admin-kubera-draws-drawid-result"></a>
### DELETE `/api/v1/admin/kubera-draws/:drawId/result`

Delete a Kubera result and reverse its payout

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/kubera-draws/:drawId/result` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.correct` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 5997,
    "reversal": {
      "reversed": true,
      "totalWinnings": "700.00",
      "usersAffected": 2,
      "negativeBalances": []
    }
  }
}
```

---

## Admin: schedule

<a id="get-api-v1-admin-draw-templates"></a>
### GET `/api/v1/admin/draw-templates`

Daily digit draw templates

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draw-templates` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `subCategoryId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/draw-templates?subCategoryId=7`

```json
{
  "success": true,
  "data": [
    {
      "id": 2,
      "subCategoryId": 7,
      "subCategoryName": "Dear lottery",
      "startDate": "2025-11-16",
      "startTime": "08:00:00",
      "endTime": "12:55:00",
      "drawTime": "13:05:00",
      "createdAt": "2025-11-17 12:22:26"
    },
    {
      "id": 3,
      "subCategoryId": 7,
      "subCategoryName": "Dear lottery",
      "startDate": "2025-11-16",
      "startTime": "13:05:00",
      "endTime": "17:55:00",
      "drawTime": "18:05:00",
      "createdAt": "2025-11-17 12:23:34"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-draw-templates"></a>
### POST `/api/v1/admin/draw-templates`

Create a draw template

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/draw-templates` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `subCategoryId` | integer | yes | — |
| `startDate` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$` |
| `startTime` | string | yes | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `endTime` | string | yes | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `drawTime` | string | yes | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |

Example:

```json
{
  "subCategoryId": 53,
  "startDate": "2099-01-01",
  "startTime": "08:00",
  "endTime": "12:55",
  "drawTime": "13:00"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 54,
    "subCategoryId": 53,
    "startDate": "2099-01-01",
    "startTime": "08:00:00",
    "endTime": "12:55:00",
    "drawTime": "13:00:00"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "endTime",
        "message": "Booking must close at or before the draw time"
      }
    ],
    "requestId": "7992a4f9-fb61-4c13-b8f7-1a21f3d21813"
  }
}
```

---

<a id="patch-api-v1-admin-draw-templates-id"></a>
### PATCH `/api/v1/admin/draw-templates/:id`

Update a draw template

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/draw-templates/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `startDate` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `startTime` | string | no | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `endTime` | string | no | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `drawTime` | string | no | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |

Example:

```json
{
  "endTime": "12:50"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 54,
    "subCategoryId": 53,
    "startDate": "2099-01-01",
    "startTime": "08:00:00",
    "endTime": "12:50:00",
    "drawTime": "13:00:00"
  }
}
```

---

<a id="delete-api-v1-admin-draw-templates-id"></a>
### DELETE `/api/v1/admin/draw-templates/:id`

Delete a draw template

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/draw-templates/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 55,
    "deleted": true
  }
}
```

---

<a id="get-api-v1-admin-draws"></a>
### GET `/api/v1/admin/draws`

Digit draws with result status and tickets sold

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` or `schedule.manage` or `results.view` or `reports.bidding` or `reports.accounts` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `subCategoryId` | integer | no | — |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 1721,
      "subCategoryId": 6,
      "subCategoryName": "kerala lottery",
      "drawDate": "2026-10-31",
      "startTime": "15:15:00",
      "endTime": "15:00:00",
      "drawTime": "15:10:00",
      "resultDeclared": false,
      "ticketsSold": 0
    },
    {
      "id": 1725,
      "subCategoryId": 8,
      "subCategoryName": "shurabi lottery ",
      "drawDate": "2026-10-30",
      "startTime": "06:00:00",
      "endTime": "10:10:00",
      "drawTime": "10:20:00",
      "resultDeclared": false,
      "ticketsSold": 0
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1699,
    "totalPages": 85
  }
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-draws"></a>
### POST `/api/v1/admin/draws`

Create one digit draw

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/draws` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `subCategoryId` | integer | yes | — |
| `drawDate` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$` |
| `startTime` | string | yes | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `endTime` | string | yes | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `drawTime` | string | yes | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |

Example:

```json
{
  "subCategoryId": 53,
  "drawDate": "2099-01-03",
  "startTime": "08:00",
  "endTime": "12:55",
  "drawTime": "13:00"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 2275,
    "subCategoryId": 53,
    "drawDate": "2099-01-03",
    "startTime": "08:00:00",
    "endTime": "12:55:00",
    "drawTime": "13:00:00"
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "DRAW_EXISTS",
    "message": "Game Alredy created.",
    "requestId": "1dc429bc-cc6f-4ea1-8683-565722fe6787"
  }
}
```

---

<a id="patch-api-v1-admin-draws-id"></a>
### PATCH `/api/v1/admin/draws/:id`

Change date/times of a draw without a result

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/draws/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `drawDate` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `startTime` | string | no | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `endTime` | string | no | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `drawTime` | string | no | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |

Example:

```json
{
  "drawTime": "13:05"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 2275,
    "subCategoryId": 53,
    "drawDate": "2099-01-03",
    "startTime": "08:00:00",
    "endTime": "12:55:00",
    "drawTime": "13:05:00"
  }
}
```

---

<a id="delete-api-v1-admin-draws-id"></a>
### DELETE `/api/v1/admin/draws/:id`

Delete a draw without tickets or result

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/draws/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 2274,
    "deleted": true
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "DRAW_IN_USE",
    "message": "The draw has tickets or a result and cannot be deleted",
    "details": {
      "tickets": 1,
      "hasResult": false
    },
    "requestId": "1726f0cc-7bb8-4c88-814b-e088f43bf36d"
  }
}
```

---

<a id="get-api-v1-admin-kubera-draws"></a>
### GET `/api/v1/admin/kubera-draws`

Kubera draws with result status and tickets sold

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/kubera-draws` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` or `schedule.manage` or `results.view` or `reports.bidding` or `reports.accounts` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `subCategoryId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/kubera-draws?from=2099-01-01&to=2099-01-01&limit=100`

```json
{
  "success": true,
  "data": [
    {
      "id": 5975,
      "subCategoryId": 2,
      "subCategoryName": "Kubera Win Win",
      "drawDate": "2099-01-01",
      "startTime": "09:00:00",
      "endTime": "09:57:00",
      "drawTime": "10:00:00",
      "resultDeclared": false,
      "ticketsSold": 0
    },
    {
      "id": 5976,
      "subCategoryId": 2,
      "subCategoryName": "Kubera Win Win",
      "drawDate": "2099-01-01",
      "startTime": "10:00:00",
      "endTime": "10:17:00",
      "drawTime": "10:20:00",
      "resultDeclared": false,
      "ticketsSold": 0
    }
  ],
  "meta": {
    "page": 1,
    "limit": 100,
    "total": 21,
    "totalPages": 1
  }
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-kubera-draws-generate"></a>
### POST `/api/v1/admin/kubera-draws/generate`

Create the 21 Kubera draws of a date

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/kubera-draws/generate` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `date` | string | yes | pattern `^\d{4}-\d{2}-\d{2}$` |
| `subCategoryId` | integer | no | — |

Example:

```json
{
  "date": "2099-01-01"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "date": "2099-01-01",
    "results": [
      {
        "subCategoryId": 2,
        "created": 21,
        "skipped": false
      }
    ]
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "DRAWS_EXIST",
    "message": "Games Alredy created for the date.",
    "requestId": "3d5729e4-067b-4a16-8ee0-8b9a41a5e512"
  }
}
```

---

<a id="patch-api-v1-admin-kubera-draws-id"></a>
### PATCH `/api/v1/admin/kubera-draws/:id`

Change date/times of a Kubera draw without a result

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/kubera-draws/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `drawDate` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `startTime` | string | no | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `endTime` | string | no | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |
| `drawTime` | string | no | pattern `^([01]?\d\|2[0-3]):[0-5]\d(:[0-5]\d)?$` |

Example:

```json
{
  "endTime": "09:55"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 5999,
    "subCategoryId": 2,
    "drawDate": "2099-03-01",
    "startTime": "09:00:00",
    "endTime": "09:55:00",
    "drawTime": "10:00:00"
  }
}
```

---

<a id="delete-api-v1-admin-kubera-draws-id"></a>
### DELETE `/api/v1/admin/kubera-draws/:id`

Delete a Kubera draw without tickets or result

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/kubera-draws/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `schedule.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 6000,
    "deleted": true
  }
}
```

---

## Admin: staff and roles

<a id="get-api-v1-admin-permissions"></a>
### GET `/api/v1/admin/permissions`

Every permission, grouped for the role editor

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/permissions` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "key": "dashboard.operations",
      "group": "Dashboard",
      "description": "Operations figures: customers, draws, results due, support"
    },
    {
      "key": "dashboard.finance",
      "group": "Dashboard",
      "description": "Money figures: sales, earnings, pending deposits and withdrawals"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-admin-roles"></a>
### GET `/api/v1/admin/roles`

Roles with their permissions and number of holders

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/roles` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "key": "super_admin",
      "name": "Sample Name",
      "description": "Everything, including approvals and staff",
      "system": true,
      "permissions": [
        "dashboard.operations",
        "dashboard.finance"
      ],
      "allPermissions": true,
      "holders": 0
    },
    {
      "id": 2,
      "key": "manager",
      "name": "Sample Name",
      "description": "Runs the games: draws, results, customers, content",
      "system": true,
      "permissions": [
        "agents.view",
        "customers.edit"
      ],
      "allPermissions": false,
      "holders": 3
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-roles"></a>
### POST `/api/v1/admin/roles`

Create a role

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/roles` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `key` | string | yes | pattern `^[a-z][a-z0-9_]{2,49}$` |
| `name` | string | yes | min length 2; max length 100 |
| `description` | string | no | max length 255 |
| `permissions` | string[] | yes | max 100 items |

Example:

```json
{
  "key": "a1test_support",
  "name": "Sample Name",
  "permissions": [
    "support.manage",
    "customers.view"
  ]
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 26,
    "key": "a1test_support",
    "name": "Sample Name",
    "description": null,
    "system": false,
    "permissions": [
      "customers.view",
      "support.manage"
    ],
    "allPermissions": false,
    "holders": 0
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "permissions",
        "message": "Unknown permission: nope"
      }
    ],
    "requestId": "8465f1e0-0f01-4849-a360-dea64997a483"
  }
}
```

---

<a id="patch-api-v1-admin-roles-id"></a>
### PATCH `/api/v1/admin/roles/:id`

Rename a role or replace its permissions (super admin role: name only)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/roles/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | no | min length 2; max length 100 |
| `description` | string | no | max length 255 |
| `permissions` | string[] | no | max 100 items |

Example:

```json
{
  "permissions": [
    "deposits.review"
  ]
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 26,
    "key": "a1test_support",
    "name": "Sample Name",
    "description": null,
    "system": false,
    "permissions": [
      "deposits.review"
    ],
    "allPermissions": false,
    "holders": 1
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "ROLE_LOCKED",
    "message": "The super admin role always has every permission",
    "requestId": "16f7760c-77e6-45d2-a0da-75926f15773d"
  }
}
```

---

<a id="delete-api-v1-admin-roles-id"></a>
### DELETE `/api/v1/admin/roles/:id`

Delete a role nobody holds (system roles cannot be deleted)

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/roles/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 26,
    "deleted": true
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "ROLE_IN_USE",
    "message": "Remove this role from every account first",
    "details": {
      "holders": 1
    },
    "requestId": "1ac78dee-1412-42b4-88f0-1eb59d0a6d46"
  }
}
```

---

<a id="get-api-v1-admin-staff"></a>
### GET `/api/v1/admin/staff`

All admin-panel accounts: admin rows (type admin) and staff accounts (type staff), with roles

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/staff` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "type": "admin",
      "id": 1,
      "username": "Sample Name",
      "name": "Sample Name",
      "mobile": null,
      "email": null,
      "status": "active",
      "roles": [],
      "legacyRole": 1,
      "rolesFromLegacy": true,
      "mustChangePassword": "••••••",
      "lastLoginAt": null,
      "createdAt": null
    },
    {
      "type": "admin",
      "id": 2,
      "username": "Sample Name",
      "name": "Sample Name",
      "mobile": null,
      "email": null,
      "status": "active",
      "roles": [
        {
          "id": 2,
          "key": "manager",
          "name": "Sample Name"
        },
        {
          "id": 3,
          "key": "finance",
          "name": "Sample Name"
        }
      ],
      "legacyRole": 2,
      "rolesFromLegacy": false,
      "mustChangePassword": "••••••",
      "lastLoginAt": null,
      "createdAt": null
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-staff"></a>
### POST `/api/v1/admin/staff`

Create a staff account (manager, finance …); a generated password is returned once

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/staff` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `username` | string | yes | pattern `^[A-Za-z0-9._-]{3,50}$` |
| `name` | string | yes | min length 2; max length 100 |
| `mobile` | string | no | pattern `^[6-9]\d{9}$` |
| `email` | string | no | max length 150; email |
| `password` | string | no | min length 10; max length 100; pattern `[A-Za-z]`; Leave out to generate one (returned once) |
| `roleIds` | integer[] | yes | min 1 items; max 20 items |

Example:

```json
{
  "username": "Sample Name",
  "name": "Sample Name",
  "password": "••••••",
  "roleIds": [
    2
  ]
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "staff": {
      "type": "staff",
      "id": 164,
      "username": "Sample Name",
      "name": "Sample Name",
      "mobile": null,
      "email": null,
      "status": "active",
      "roles": [
        {
          "id": 2,
          "key": "manager",
          "name": "Sample Name"
        }
      ],
      "legacyRole": null,
      "rolesFromLegacy": false,
      "mustChangePassword": "••••••",
      "lastLoginAt": null,
      "createdAt": "2026-11-18 18:22:04"
    }
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "password",
        "message": "At least 10 characters"
      },
      {
        "path": "password",
        "message": "Use at least one digit"
      }
    ],
    "requestId": "427677fb-8418-46e0-9940-af9f2b04872a"
  }
}
```

---

<a id="get-api-v1-admin-staff-id"></a>
### GET `/api/v1/admin/staff/:id`

One staff account

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/staff/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="patch-api-v1-admin-staff-id"></a>
### PATCH `/api/v1/admin/staff/:id`

Edit name, contact, status or roles (disabling ends the sessions)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/staff/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `name` | string | no | min length 2; max length 100 |
| `mobile` | string | no | pattern `^[6-9]\d{9}$` |
| `email` | string | no | max length 150; email |
| `status` | enum | no | one of `active`, `disabled` |
| `roleIds` | integer[] | no | min 1 items; max 20 items |

Example:

```json
{
  "roleIds": [
    3
  ]
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "type": "staff",
    "id": 164,
    "username": "Sample Name",
    "name": "Sample Name",
    "mobile": null,
    "email": null,
    "status": "active",
    "roles": [
      {
        "id": 3,
        "key": "finance",
        "name": "Sample Name"
      }
    ],
    "legacyRole": null,
    "rolesFromLegacy": false,
    "mustChangePassword": "••••••",
    "lastLoginAt": "2026-11-18 18:22:04",
    "createdAt": "2026-11-18 18:22:04"
  }
}
```

---

<a id="post-api-v1-admin-staff-id-reset-password"></a>
### POST `/api/v1/admin/staff/:id/reset-password`

Set a new password (or generate one, returned once); ends the sessions

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/staff/:id/reset-password` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `password` | string | no | min length 10; max length 100; pattern `[A-Za-z]`; Leave out to generate one (returned once) |

Example:

```json
{
  "password": "string"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "staff": {
      "type": "staff",
      "id": 166,
      "username": "Sample Name",
      "name": "Sample Name",
      "mobile": null,
      "email": null,
      "status": "active",
      "roles": [
        {
          "id": 2,
          "key": "manager",
          "name": "Sample Name"
        },
        {
          "id": 3,
          "key": "finance",
          "name": "Sample Name"
        }
      ],
      "legacyRole": null,
      "rolesFromLegacy": false,
      "mustChangePassword": "••••••",
      "lastLoginAt": "2026-11-18 18:22:16",
      "createdAt": "2026-11-18 18:22:05"
    },
    "generatedPassword": "••••••"
  }
}
```

---

<a id="put-api-v1-admin-admins-id-roles"></a>
### PUT `/api/v1/admin/admins/:id/roles`

Roles of an admin-table account (the admin table itself is not changed)

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/admins/:id/roles` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `staff.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `roleIds` | integer[] | yes | max 20 items; Empty list = back to admin.role (1 super admin, else dashboard only) |

Example:

```json
{
  "roleIds": [
    2
  ]
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "type": "admin",
    "id": 67,
    "username": "Sample Name",
    "name": "Sample Name",
    "mobile": null,
    "email": null,
    "status": "active",
    "roles": [
      {
        "id": 2,
        "key": "manager",
        "name": "Sample Name"
      }
    ],
    "legacyRole": 2,
    "rolesFromLegacy": false,
    "mustChangePassword": "••••••",
    "lastLoginAt": null,
    "createdAt": null
  }
}
```

---

<a id="get-api-v1-admin-audit-log"></a>
### GET `/api/v1/admin/audit-log`

Audit log of admin changes (finance: money actions only)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/audit-log` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `audit.view` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `actorType` | enum | no | one of `admin`, `staff`, `agent`, `customer`, `system` |
| `actorId` | string | no | max length 20 |
| `action` | string | no | max length 100; Exact action, or a prefix ending with "." (e.g. "wallet.") |
| `entityType` | string | no | max length 50 |
| `entityId` | string | no | max length 50 |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/audit-log?entityType=a2test`

```json
{
  "success": true,
  "data": [
    {
      "id": 2782,
      "actor": {
        "type": "system",
        "id": "a2"
      },
      "action": "wallet.deposit.decide",
      "entity": {
        "type": "a2test",
        "id": "2"
      },
      "before": null,
      "after": null,
      "requestId": null,
      "ip": "10.0.0.1",
      "createdAt": "2026-11-18 18:24:47"
    },
    {
      "id": 2781,
      "actor": {
        "type": "system",
        "id": "a2"
      },
      "action": "admin.banner.create",
      "entity": {
        "type": "a2test",
        "id": "1"
      },
      "before": null,
      "after": null,
      "requestId": null,
      "ip": "10.0.0.1",
      "createdAt": "2026-11-18 18:24:47"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 2,
    "totalPages": 1
  }
}
```

---

## Admin: wallet

<a id="get-api-v1-admin-deposits"></a>
### GET `/api/v1/admin/deposits`

Deposit requests

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/deposits` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `deposits.review` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `status` | enum | no | one of `pending`, `accepted`, `rejected` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 40,
      "userId": 24,
      "customerName": "Sample Name",
      "payerName": "Sample Name",
      "amount": "300.00",
      "upiTransactionId": "3423432424234234",
      "accountId": 6,
      "hasProof": true,
      "status": "pending",
      "createdAt": "2026-10-28 23:30:18"
    },
    {
      "id": 39,
      "userId": 24,
      "customerName": "Sample Name",
      "payerName": "Sample Name",
      "amount": "300.00",
      "upiTransactionId": "875435345345353",
      "accountId": 6,
      "hasProof": true,
      "status": "pending",
      "createdAt": "2026-10-28 23:22:41"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 40,
    "totalPages": 2
  }
}
```

_Lists shortened to 2 entries._

---

<a id="put-api-v1-admin-deposits-id"></a>
### PUT `/api/v1/admin/deposits/:id`

Accept (credits the stored amount) or reject a pending deposit

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/deposits/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `deposits.review` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `decision` | enum | yes | one of `accept`, `reject` |

Example:

```json
{
  "decision": "accept"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 117,
    "userId": 484,
    "status": 1,
    "credited": "500.00"
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "ALREADY_PROCESSED",
    "message": "This recharge request has already been processed.",
    "requestId": "8d523f99-27ad-4af4-859c-d8886a590e19"
  }
}
```

---

<a id="get-api-v1-admin-deposits-id-proof"></a>
### GET `/api/v1/admin/deposits/:id/proof`

Download the payment proof of a deposit

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/deposits/:id/proof` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `deposits.review` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

`image/png`

```

```

---

<a id="get-api-v1-admin-withdrawals"></a>
### GET `/api/v1/admin/withdrawals`

Withdrawal requests

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/withdrawals` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `withdrawals.review` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `status` | enum | no | one of `Pending`, `Completed`, `Failed` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 364,
      "reference": "TXN549665739",
      "userId": 13,
      "customerName": "Sample Name",
      "amount": "1930479.00",
      "status": "Completed",
      "date": "2026-10-22 13:44:20"
    },
    {
      "id": 184,
      "reference": "TXN205882001",
      "userId": 26,
      "customerName": "Sample Name",
      "amount": "2000.00",
      "status": "Completed",
      "date": "2026-07-28 15:46:04"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 8,
    "totalPages": 1
  }
}
```

_Lists shortened to 2 entries._

---

<a id="put-api-v1-admin-withdrawals-id"></a>
### PUT `/api/v1/admin/withdrawals/:id`

Complete (deducts winnings first, then wallet) or fail a pending withdrawal

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/withdrawals/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `withdrawals.review` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `decision` | enum | yes | one of `complete`, `fail` |

Example:

```json
{
  "decision": "complete"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 857,
    "userId": 484,
    "status": "Completed",
    "amount": "300.00",
    "balances": {
      "winnings": "0.00",
      "wallet": "1400.00"
    }
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "ALREADY_PROCESSED",
    "message": "This withdrawal is already Completed",
    "requestId": "797b8c53-37b1-443a-9fb8-43738b1ff567"
  }
}
```

---

## Agent

<a id="get-api-v1-agent-tickets"></a>
### GET `/api/v1/agent/tickets`

Tickets bought by my customers, one row per ticket line (format=csv for a file)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/tickets` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date; default 29 days before `to` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date; default today; at most 366 days after `from` |
| `subCategoryId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `game` | enum | no | one of `digits`, `kubera`; default `"digits"` |
| `userId` | integer | no | — |
| `drawId` | integer | no | — |
| `status` | enum | no | one of `won`, `lost`, `waiting` |

**Response — HTTP 200**

Request: `GET /api/v1/agent/tickets?game=digits&from=2025-11-18&to=2026-11-18&limit=100`

```json
"{\"success\":true,\"data\":{\"rows\":[{\"id\":3915,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"C\",\"number\":\"7\",\"gameType\":\"1D\",\"tierName\":null,\"count\":3,\"amount\":\"39.00\",\"winnings\":\"300.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-22 13:54:24\"},{\"id\":3914,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"C\",\"number\":\"5\",\"gameType\":\"1D\",\"tierName\":null,\"count\":1,\"amount\":\"13.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-22 13:54:24\"},{\"id\":3913,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"B\",\"number\":\"5\",\"gameType\":\"1D\",\"tierName\":null,\"count\":1,\"amount\":\"13.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-22 13:54:24\"},{\"id\":3912,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"B\",\"number\":\"6\",\"gameType\":\"1D\",\"tierName\":null,\"count\":3,\"amount\":\"39.00\",\"winnings\":\"300.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-22 13:54:24\"},{\"id\":3911,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"A\",\"number\":\"5\",\"gameType\":\"1D\",\"tierName\":null,\"count\":4,\"amount\":\"52.00\",\"winnings\":\"400.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-22 13:54:24\"},{\"id\":3910,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"ABC\",\"number\":\"758\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-22 13:53:58\"},{\"id\":3909,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"ABC\",\"number\":\"857\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"100.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-22 13:53:58\"},{\"id\":3908,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"ABC\",\"number\":\"875\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-22 13:53:58\"},{\"id\":3907,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"ABC\",\"number\":\"578\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-22 13:53:58\"},{\"id\":3906,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"ABC\",\"number\":\"785\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-22 13:53:58\"},{\"id\":3905,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1652,\"drawDate\":\"2026-10-22\",\"drawTime\":\"20:05:00\",\"subCategoryId\":7,\"category\":\"Dear lottery\",\"position\":\"ABC\",\"number\":\"587\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"100.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-22 13:53:58\"},{\"id\":3904,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"4944\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":2,\"amount\":\"240.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3903,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"4449\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":2,\"amount\":\"240.00\",\"winnings\":\"2000.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3902,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"4494\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":2,\"amount\":\"240.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3901,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"9444\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":4,\"amount\":\"480.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3900,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"3429\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"100.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3899,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"2934\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3898,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"2439\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"100.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3897,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"4329\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"100.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3896,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"4923\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3895,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"3942\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3894,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"4239\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"100.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3893,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"4932\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3892,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"3249\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"1000.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3891,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"2349\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"1000.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3890,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"3924\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3889,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"3294\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3888,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"3492\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3887,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"2394\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3886,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"2493\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3885,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"9324\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3884,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"9423\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3883,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"9342\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3882,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"9243\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3881,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"4392\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3880,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"4293\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3879,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"9234\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3878,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"9432\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":1,\"amount\":\"120.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3877,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABCD\",\"number\":\"2943\",\"gameType\":\"4D\",\"tierName\":\"4d diamond\",\"count\":2,\"amount\":\"240.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3876,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"944\",\"gameType\":\"3D\",\"tierName\":\"platinum\",\"count\":1,\"amount\":\"35.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3875,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"449\",\"gameType\":\"3D\",\"tierName\":\"platinum\",\"count\":1,\"amount\":\"35.00\",\"winnings\":\"500.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3874,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"494\",\"gameType\":\"3D\",\"tierName\":\"platinum\",\"count\":2,\"amount\":\"70.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3873,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"949\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":2,\"amount\":\"140.00\",\"winnings\":\"60000.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3872,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"499\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":2,\"amount\":\"140.00\",\"winnings\":\"200.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3871,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"994\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":2,\"amount\":\"140.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3870,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"449\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":3,\"amount\":\"210.00\",\"winnings\":\"3000.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3869,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"394\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3868,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"493\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3867,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"934\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3866,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"439\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"100.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3865,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"349\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":1,\"amount\":\"70.00\",\"winnings\":\"1000.00\",\"status\":\"won\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3864,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"ABC\",\"number\":\"943\",\"gameType\":\"3D\",\"tierName\":\"3d diamond\",\"count\":2,\"amount\":\"140.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3863,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"AC\",\"number\":\"29\",\"gameType\":\"2D\",\"tierName\":null,\"count\":10,\"amount\":\"130.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3862,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"AC\",\"number\":\"43\",\"gameType\":\"2D\",\"tierName\":null,\"count\":10,\"amount\":\"130.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3861,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"AC\",\"number\":\"23\",\"gameType\":\"2D\",\"tierName\":null,\"count\":10,\"amount\":\"130.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3860,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"AB\",\"number\":\"43\",\"gameType\":\"2D\",\"tierName\":null,\"count\":10,\"amount\":\"130.00\",\"winnings\":\"0.00\",\"status\":\"lost\",\"boughtAt\":\"2026-10-16 09:05:22\"},{\"id\":3859,\"userId\":28,\"customerName\":\"Priyanka\",\"customerMobile\":\"9876543210\",\"drawId\":1586,\"drawDate\":\"2026-10-16\",\"drawTime\":\"15:10:00\",\"subCategoryId\":6,\"category\":\"kerala lottery\",\"position\":\"AB\",\"number\":\"29\",\"gameType\":\"2D\",\"tierName\":null,\"count\":20,\"amo"
```

**Error example — HTTP 422**

Request: `GET /api/v1/agent/tickets?from=2024-01-01&to=2026-01-01`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "to",
        "message": "At most 366 days per report"
      }
    ],
    "requestId": "4f118730-f53c-4ddc-92bc-09dd9c2cb207"
  }
}
```

---

<a id="get-api-v1-agent-buyers"></a>
### GET `/api/v1/agent/buyers`

Who bought: one row per customer of mine with tickets, sales, winnings, last purchase

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/buyers` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date; default 29 days before `to` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date; default today; at most 366 days after `from` |
| `subCategoryId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `game` | enum | no | one of `all`, `digits`, `kubera`; default `"all"` |

**Response — HTTP 200**

Request: `GET /api/v1/agent/buyers?game=kubera&from=2025-11-18&to=2026-11-18`

```json
{
  "success": true,
  "data": {
    "rows": [],
    "totals": {
      "buyers": 0,
      "tickets": 0,
      "sales": "0.00",
      "winnings": "0.00",
      "balance": "0.00"
    }
  }
}
```

**Error example — HTTP 422**

Request: `GET /api/v1/agent/buyers?from=2026-02-01&to=2026-01-01`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "to",
        "message": "The end date is before the start date"
      }
    ],
    "requestId": "f3e0a0b1-e87d-4958-ac78-9ccfc5bdcf0f"
  }
}
```

---

<a id="get-api-v1-agent-users"></a>
### GET `/api/v1/agent/users`

My customers

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/users` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `search` | string | no | min length 1; max length 50 |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 473,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": 105,
      "agentName": "Sample Name",
      "agentReferralCode": "82C4370E",
      "referralCode": null,
      "profileImageUrl": null,
      "updatedAt": ""
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

---

<a id="get-api-v1-agent-price-tables"></a>
### GET `/api/v1/agent/price-tables`

My digit price tables

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/price-tables` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 21,
      "subCategoryId": 6,
      "subCategoryName": "kerala lottery",
      "agentId": 12,
      "price1d": "13",
      "win1d": "100",
      "price2d": "13",
      "win2d": "1000",
      "tiers3d": [
        {
          "id": 37,
          "typeId": 4,
          "typeName": "3D Diamond",
          "label": "3d diamond",
          "ticketPrice": "70",
          "winAbc": "30000",
          "winBc": "1000",
          "winC": "100"
        },
        {
          "id": 38,
          "typeId": 5,
          "typeName": "3D Platinum",
          "label": "platinum",
          "ticketPrice": "35",
          "winAbc": "15000",
          "winBc": "500",
          "winC": "50"
        }
      ],
      "tiers4d": [
        {
          "id": 22,
          "typeId": 1,
          "typeName": "4d diamond",
          "label": "4d diamond",
          "ticketPrice": "120",
          "winAbcd": "500000",
          "winBcd": "10000",
          "winCd": "1000",
          "winD": "100"
        }
      ],
      "createdAt": "2026-07-21 15:26:26"
    },
    {
      "id": 22,
      "subCategoryId": 7,
      "subCategoryName": "Dear lottery",
      "agentId": 12,
      "price1d": "13",
      "win1d": "100",
      "price2d": "13",
      "win2d": "1000",
      "tiers3d": [
        {
          "id": 39,
          "typeId": 8,
          "typeName": "3D Diamond",
          "label": "3d diamond",
          "ticketPrice": "70",
          "winAbc": "30000",
          "winBc": "1000",
          "winC": "100"
        },
        {
          "id": 40,
          "typeId": 9,
          "typeName": "3D Platinum",
          "label": "platinum",
          "ticketPrice": "35",
          "winAbc": "15000",
          "winBc": "500",
          "winC": "50"
        }
      ],
      "tiers4d": [
        {
          "id": 23,
          "typeId": 7,
          "typeName": "4d Diamond",
          "label": "4d diamond",
          "ticketPrice": "25",
          "winAbcd": "100000",
          "winBcd": "0",
          "winCd": "0",
          "winD": "0"
        }
      ],
      "createdAt": "2026-07-21 15:26:26"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-agent-price-tables-id"></a>
### GET `/api/v1/agent/price-tables/:id`

One of my digit price tables

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/price-tables/:id` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 228,
    "subCategoryId": 7,
    "subCategoryName": "Dear lottery",
    "agentId": 106,
    "price1d": "13",
    "win1d": "100",
    "price2d": "13",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 476,
        "typeId": 8,
        "typeName": "3D Diamond",
        "label": "3d diamond",
        "ticketPrice": "70",
        "winAbc": "30000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 477,
        "typeId": 9,
        "typeName": "3D Platinum",
        "label": "platinum",
        "ticketPrice": "35",
        "winAbc": "15000",
        "winBc": "500",
        "winC": "50"
      }
    ],
    "tiers4d": [
      {
        "id": 231,
        "typeId": 7,
        "typeName": "4d Diamond",
        "label": "4d diamond",
        "ticketPrice": "25",
        "winAbcd": "100000",
        "winBcd": "10000",
        "winCd": "1000",
        "winD": "100"
      }
    ],
    "createdAt": "2026-11-18 18:23:20"
  }
}
```

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Price table not found",
    "requestId": "5d28cb6d-e30f-4ed2-8aa3-3e54f04b4ff1"
  }
}
```

---

<a id="put-api-v1-agent-price-tables-id"></a>
### PUT `/api/v1/agent/price-tables/:id`

Edit my prices and tiers

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/agent/price-tables/:id` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `price1d` | string \| number | yes | — |
| `win1d` | string \| number | yes | — |
| `price2d` | string \| number | yes | — |
| `win2d` | string \| number | yes | — |
| `tiers3d` | object[] | no | max 20 items; default `[]` |
| `tiers3d[].id` | integer | no | — |
| `tiers3d[].typeId` | integer | yes | — |
| `tiers3d[].ticketPrice` | string \| number | yes | — |
| `tiers3d[].winAbc` | string \| number | no | default `"0"` |
| `tiers3d[].winBc` | string \| number | no | default `"0"` |
| `tiers3d[].winC` | string \| number | no | default `"0"` |
| `tiers4d` | object[] | no | max 20 items; default `[]` |
| `tiers4d[].id` | integer | no | — |
| `tiers4d[].typeId` | integer | yes | — |
| `tiers4d[].ticketPrice` | string \| number | yes | — |
| `tiers4d[].winAbcd` | string \| number | no | default `"0"` |
| `tiers4d[].winBcd` | string \| number | no | default `"0"` |
| `tiers4d[].winCd` | string \| number | no | default `"0"` |
| `tiers4d[].winD` | string \| number | no | default `"0"` |

Example:

```json
{
  "price1d": "20",
  "win1d": "100",
  "price2d": "20",
  "win2d": "1000",
  "tiers3d": [
    {
      "id": 472,
      "typeId": 101,
      "ticketPrice": "75",
      "winAbc": "10000",
      "winBc": "400",
      "winC": "40"
    },
    {
      "id": 473,
      "typeId": 102,
      "ticketPrice": "40",
      "winAbc": "0",
      "winBc": "0",
      "winC": "0"
    }
  ],
  "tiers4d": [
    {
      "id": 229,
      "typeId": 103,
      "ticketPrice": "100",
      "winAbcd": "200000",
      "winBcd": "2000",
      "winCd": "200",
      "winD": "20"
    }
  ]
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 226,
    "subCategoryId": 53,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 105,
    "price1d": "20",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 472,
        "typeId": 101,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "75",
        "winAbc": "10000",
        "winBc": "400",
        "winC": "40"
      },
      {
        "id": 473,
        "typeId": 102,
        "typeName": "P9 Silver",
        "label": "P9 Silver",
        "ticketPrice": "40",
        "winAbc": "0",
        "winBc": "0",
        "winC": "0"
      }
    ],
    "tiers4d": [
      {
        "id": 229,
        "typeId": 103,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "200000",
        "winBcd": "2000",
        "winCd": "200",
        "winD": "20"
      }
    ],
    "createdAt": "2026-11-18 18:21:41"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "PAYBACK_ABOVE_TARGET",
    "message": "Tickets would pay back more than the allowed share of sales: 1D 83.3% (limit 70%), 2D 83.3% (limit 70%)",
    "details": [
      {
        "path": "price1d",
        "message": "1D pays back 83.3% of sales; the limit is 70%. Your customers are paid the admin prize (₹100); lowest ticket price for the limit: ₹15",
        "payback": 83.3,
        "target": 70,
        "suggestedPrizes": null,
        "suggestedPrice": "15"
      },
      {
        "path": "price2d",
        "message": "2D pays back 83.3% of sales; the limit is 70%. Your customers are paid the admin prize (₹1000); lowest ticket price for the limit: ₹15",
        "payback": 83.3,
        "target": 70,
        "suggestedPrizes": null,
        "suggestedPrice": "15"
      }
    ],
    "requestId": "9303a68e-5df9-4ff2-82c7-1d257cd886a5"
  }
}
```

---

<a id="get-api-v1-agent-kubera-prices"></a>
### GET `/api/v1/agent/kubera-prices`

My Kubera prices

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/kubera-prices` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 26,
      "subCategoryId": 2,
      "agentId": 106,
      "ticketName": "A-J",
      "price": "15.00",
      "winAmount": "150.00",
      "createdAt": "2026-11-18 18:23:23",
      "updatedAt": "2026-11-18 18:23:24"
    }
  ]
}
```

---

<a id="patch-api-v1-agent-kubera-prices-id"></a>
### PATCH `/api/v1/agent/kubera-prices/:id`

Edit my Kubera price

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/agent/kubera-prices/:id` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ticketName` | string | no | min length 1; max length 5 |
| `price` | string \| number | no | — |
| `winAmount` | string \| number | no | — |

Example:

```json
{
  "winAmount": "160"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 26,
    "subCategoryId": 2,
    "agentId": 106,
    "ticketName": "A-J",
    "price": "15.00",
    "winAmount": "160.00",
    "createdAt": "2026-11-18 18:23:23",
    "updatedAt": "2026-11-18 18:23:24"
  }
}
```

**Error example — HTTP 422**

```json
{
  "success": false,
  "error": {
    "code": "PAYBACK_ABOVE_TARGET",
    "message": "Tickets would pay back more than the allowed share of sales: Kubera 76.9% (limit 70%)",
    "details": [
      {
        "path": "price",
        "message": "Kubera pays back 76.9% of sales; the limit is 70%. Your customers are paid the admin prize (₹100.00); lowest ticket price for the limit: ₹15",
        "payback": 76.9,
        "target": 70,
        "suggestedPrizes": null,
        "suggestedPrice": "15"
      }
    ],
    "requestId": "dd6c73f4-0cdb-44b0-a856-3d8e6fef90ec"
  }
}
```

---

<a id="get-api-v1-agent-commissions"></a>
### GET `/api/v1/agent/commissions`

My commission rules (set by the admin)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/commissions` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "digits": [
      {
        "subCategoryId": 7,
        "lotteryId": 7,
        "com1d": "1",
        "com2d": "2",
        "winCom1d": "0",
        "winCom2d": "0",
        "tiers3d": [
          {
            "ruleId": 160,
            "priceSelectionId": 476,
            "label": "3d diamond",
            "ticketCom": "3",
            "winAbcCom": 10,
            "winBcCom": 0,
            "winCCom": 0
          }
        ],
        "tiers4d": []
      }
    ],
    "kubera": [
      {
        "id": 50,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-11-18 18:23:25"
      }
    ]
  }
}
```

---

<a id="get-api-v1-agent-commission-report"></a>
### GET `/api/v1/agent/commission-report`

My commission per draw/position/tier

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/commission-report` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `kind` | enum | no | one of `digits`, `kubera`; default `"digits"` |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |

**Response — HTTP 200**

Request: `GET /api/v1/agent/commission-report?from=2000-01-01`

```json
"{\"success\":true,\"data\":{\"filter\":{\"kind\":\"digits\",\"from\":\"2000-01-01\",\"agentId\":12,\"to\":\"2026-11-18\"},\"lines\":[{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":154,\"ticketCommission\":\"308.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":51,\"ticketCommission\":\"102.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":22,\"ticketCommission\":\"220.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":30,\"ticketCommission\":\"600.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":30,\"ticketCommission\":\"60.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":5,\"ticketCommission\":\"50.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":33,\"ticketCommission\":\"165.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":27,\"ticketCommission\":\"540.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":6,\"ticketCommission\":\"30.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"180.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"360.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":125,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":130,\"ticketCommission\":\"390.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":350,\"ticketCommission\":\"700.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":470,\"ticketCommission\":\"940.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":450,\"ticketCommission\":\"900.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":2,\"ticketCommission\":\"10.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":87,\"ticketCommission\":\"870.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":2,\"ticketCommission\":\"6.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":58,\"ticketCommission\":\"116.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"125.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":5,\"ticketCommission\":\"15.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":28,\"ticketCommission\":\"56.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"250.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":75,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":250,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":185,\"ticketCommission\":\"370.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":160,\"ticketCommission\":\"320.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":135,\"ticketCommission\":\"270.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":15,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":50,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\""
```

---

<a id="get-api-v1-agent-payouts"></a>
### GET `/api/v1/agent/payouts`

My payouts

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/payouts` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "payouts": [
      {
        "id": 114,
        "agentId": 105,
        "agentName": "Sample Name",
        "date": "2026-11-18",
        "time": "18:21:46",
        "amount": "20.00"
      },
      {
        "id": 113,
        "agentId": 105,
        "agentName": "Sample Name",
        "date": "2026-11-18",
        "time": "18:21:46",
        "amount": "20.00"
      }
    ],
    "total": "90.00"
  }
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-agent-transactions"></a>
### GET `/api/v1/agent/transactions`

Wallet transactions of my customers (PHP Agent → User Management → Transactions)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/transactions` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `userId` | integer | no | — |
| `type` | string | no | max length 50 |
| `status` | enum | no | one of `Completed`, `Pending`, `Failed` |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |

**Response — HTTP 200**

Request: `GET /api/v1/agent/transactions?from=2001-02-01&to=2001-02-01`

```json
{
  "success": true,
  "data": [
    {
      "id": 863,
      "transactionId": "A2TX491",
      "userId": 491,
      "customerName": "Sample Name",
      "customerMobile": "9876543210",
      "type": "Ticket Purchase",
      "amount": "30.00",
      "status": "Completed",
      "date": "2001-02-01 09:00:00"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

---

## Legacy app: auth

<a id="post-chakra-admin-auth-login"></a>
### POST `/chakra/admin/auth/login`

Send a login OTP to an existing customer (the current app compares the returned OTP)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/login` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "mobile_number": "9876543210"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "User does not exist"
}
```

---

<a id="post-chakra-admin-auth-signup"></a>
### POST `/chakra/admin/auth/signup`

Register a customer (optional referral code) and send an OTP

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/signup` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "name": "Sample Name"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "Missing required fields"
}
```

---

## Legacy app: catalogue

<a id="post-chakra-admin-auth-getbanners"></a>
### POST `/chakra/admin/auth/getBanners`

Banners active today

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/getBanners` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully fetched banners",
  "banner_list": [
    {
      "id": "3",
      "bannerImage": "https://chakrayudha.in/chakra/admin/uploads/banners/download1.jpeg"
    },
    {
      "id": "4",
      "bannerImage": "https://chakrayudha.in/chakra/admin/uploads/banners/banner_one1.jpg"
    }
  ]
}
```

---

<a id="post-chakra-admin-auth-getdigitgames"></a>
### POST `/chakra/admin/auth/getDigitGames`

Digit games with prices and the draws on sale

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/getDigitGames` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "12"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Digit Games Found",
  "digitgame_list": [
    {
      "game_id": "1722",
      "id": "7",
      "sub_category_id": "7",
      "name": "Sample Name",
      "1D": {
        "ticket_price": "13",
        "win_amount": "100"
      },
      "2D": {
        "ticket_price": "13",
        "win_amount": "1000"
      },
      "3D": [
        {
          "3d_id": "9",
          "name": "Sample Name",
          "ticket_price": "70",
          "winning_amounts": {
            "C": "100",
            "BC": "1000",
            "ABC": "30000"
          }
        },
        {
          "3d_id": "10",
          "name": "Sample Name",
          "ticket_price": "35",
          "winning_amounts": {
            "C": "50",
            "BC": "500",
            "ABC": "15000"
          }
        }
      ],
      "4D": [
        {
          "4d_id": "8",
          "name": "Sample Name",
          "ticket_price": "25",
          "winning_amounts": {
            "D": "100",
            "CD": "1000",
            "BCD": "10000",
            "ABCD": "100000"
          }
        }
      ]
    },
    {
      "game_id": "1726",
      "id": "8",
      "sub_category_id": "8",
      "name": "Sample Name",
      "1D": {
        "ticket_price": "13",
        "win_amount": "100"
      },
      "2D": {
        "ticket_price": "13",
        "win_amount": "1000"
      },
      "3D": [
        {
          "3d_id": "11",
          "name": "Sample Name",
          "ticket_price": "70",
          "winning_amounts": {
            "C": "100",
            "BC": "1000",
            "ABC": "30000"
          }
        },
        {
          "3d_id": "20",
          "name": "Sample Name",
          "ticket_price": "35",
          "winning_amounts": {
            "C": "50",
            "BC": "500",
            "ABC": "15000"
          }
        }
      ],
      "4D": [
        {
          "4d_id": "9",
          "name": "Sample Name",
          "ticket_price": "25",
          "winning_amounts": {
            "D": "0",
            "CD": "0",
            "BCD": "0",
            "ABCD": "100000"
          }
        }
      ]
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-chakra-admin-auth-get-digitgame-details"></a>
### POST `/chakra/admin/auth/get_digitgame_details`

Draw times and prices of one digit game

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_digitgame_details` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "id": "7"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Retrieved",
  "id": "1722",
  "category": "3D and 4D",
  "Digits timings list": [
    {
      "ticket_id": "1722",
      "timeId": "1722",
      "time": "12:55",
      "start_time": "08:00",
      "end_time": "13:05",
      "date": "30-10-2026",
      "drawnNo": "1722301020260800"
    },
    {
      "ticket_id": "1723",
      "timeId": "1723",
      "time": "17:55",
      "start_time": "13:05",
      "end_time": "18:05",
      "date": "30-10-2026",
      "drawnNo": "1723301020261305"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-chakra-admin-auth-get-kubera-active-games"></a>
### POST `/chakra/admin/auth/get_kubera_active_games`

The Kubera draw currently on sale with prices

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_kubera_active_games` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "12"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Kubera games fetched successfully!",
  "data": [
    {
      "id": "4518",
      "category": "3",
      "sub_category": "2",
      "draw_date": "2026-10-30",
      "draw_time": "10:20:00",
      "start_time": "10:00:00",
      "end_time": "10:17:00",
      "created_at": "2026-10-29 19:40:01",
      "agent_id": "0",
      "price_amount": "13",
      "win_amount": "100"
    }
  ]
}
```

---

<a id="post-chakra-admin-auth-getstatelotterygame"></a>
### POST `/chakra/admin/auth/getStateLotteryGame`

State lottery games (product hidden in the app)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/getStateLotteryGame` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "No State Lottery Game found"
}
```

---

<a id="post-chakra-admin-auth-get-statelottery-details"></a>
### POST `/chakra/admin/auth/get_statelottery_details`

Details of a state lottery game

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_statelottery_details` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "id": "999"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "Invalid Game ID"
}
```

---

<a id="post-chakra-admin-auth-get-upi-details"></a>
### POST `/chakra/admin/auth/get_upi_details`

UPI account to pay a deposit to (rotates by time slot)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_upi_details` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

**Response — HTTP 200** (recorded with GET)

```json
{
  "status": "success",
  "message": "UPI details fetched successfully",
  "current_slot": "06:00 PM - 08:00 PM",
  "account_id": "6",
  "name": "Sample Name",
  "upiId": "sample@okaxis",
  "upi_qr_code": "http://localhost:4000/uploads/qr_image/adb00965214057f45fb2fae6a873b9ac.jpeg"
}
```

---

<a id="get-chakra-admin-auth-terms"></a>
### GET `/chakra/admin/auth/terms`

Terms page (HTML)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/chakra/admin/auth/terms` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

`text/html; charset=utf-8`

```
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Terms and Conditions</title>
  <style>
    body {
      font-family: Arial, sans-serif;
      margin: 0;
      padding: 20px;
      line-height: 1.6;
      background-color: #f9f9f9;
      color: #333;
    }

    .container {
      max-
…
```

---

<a id="get-chakra-admin-auth-privacy-policy-url"></a>
### GET `/chakra/admin/auth/privacy_policy_url`

Privacy page (HTML)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/chakra/admin/auth/privacy_policy_url` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

`text/html; charset=utf-8`

```
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Privacy Policy</title>
  <style>
    body {
      font-family: Arial, sans-serif;
      background-color: #f8f8f8;
      margin: 0;
      padding: 20px;
      color: #333;
    }

    .container {
      max-width: 700px;
      margin:
…
```

---

<a id="get-chakra-admin-auth-legal-policy"></a>
### GET `/chakra/admin/auth/legal_policy`

Legal policy page (HTML)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/chakra/admin/auth/legal_policy` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

`text/html; charset=utf-8`

```
 <!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Legal Policy</title>

  <style>
    body {
      font-family: Arial, sans-serif;
      background-color: #f8f8f8;
      margin: 0;
      padding: 20px;
      color: #333;
    }

    .container {
      max-width: 700px;
      margin
…
```

---

## Legacy app: history

<a id="post-chakra-admin-auth-get-my-lotteries"></a>
### POST `/chakra/admin/auth/get_my_lotteries`

Digit draws the customer played

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_my_lotteries` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "99999999"
}
```

**Response — HTTP 200**

```json
[]
```

---

<a id="post-chakra-admin-auth-get-my-digits-lotteries-new"></a>
### POST `/chakra/admin/auth/get_my_digits_lotteries_new`

Ticket detail of one draw (screen 1)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_my_digits_lotteries_new` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487",
  "ticket_id": "99999"
}
```

**Response — HTTP 200**

```json
{
  "status": false,
  "message": "No selections found"
}
```

---

<a id="post-chakra-admin-auth-get-my-digits-lotteries-last"></a>
### POST `/chakra/admin/auth/get_my_digits_lotteries_last`

Ticket detail of one draw (screen 2)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_my_digits_lotteries_last` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487",
  "ticket_id": "3"
}
```

**Response — HTTP 200**

```json
{
  "userId": "487",
  "drawnNo": "2224",
  "prizeSelections": {
    "Numbers": {
      "1D": {
        "A": [
          {
            "number": "2",
            "count": 2,
            "price": 6.5,
            "winning_amount": 200
          }
        ],
        "B": [
          {
            "number": "9",
            "count": 1,
            "price": 13,
            "winning_amount": 0
          }
        ]
      },
      "2D": {
        "BC": [
          {
            "number": "24",
            "count": 1,
            "price": 13,
            "winning_amount": 1000
          }
        ]
      },
      "3D": [
        {
          "number": "224",
          "count": 2,
          "price": 6.5,
          "winning_amount": 60000
        }
      ],
      "4D": [
        {
          "number": "2224",
          "count": 1,
          "price": 13,
          "winning_amount": 100000
        }
      ]
    }
  },
  "result": {
    "1D": {
      "matchedNumbers": [
        "2"
      ],
      "prizeCalculation": [
        {
          "number": "2",
          "count": 2,
          "price": 6.5,
          "winning1D": 200,
          "matched": true,
          "total": 200
        },
        {
          "number": "9",
          "count": 1,
          "price": 13,
          "winning1D": 0,
          "matched": false,
          "total": 0
        }
      ],
      "totalAmountWon": 200,
      "position": "A"
    },
    "2D": {
      "matchedNumbers": [
        "24"
      ],
      "prizeCalculation": [
        {
          "number": "24",
          "count": 1,
          "price": 13,
          "winning2D": 1000,
          "matched": true,
          "matchedPosition": "BC",
          "total": 1000
        }
      ],
      "totalAmountWon": 1000,
      "position": "BC"
    },
    "3D": {
      "matchedNumbers": [
        "224"
      ],
      "prizeCalculation": [
        {
          "number": "224",
          "count": 2,
          "price": 6.5,
          "winningAmount": 60000,
          "matchedPosition": "ABC",
          "total": 120000
        }
      ],
      "totalAmountWon": 120000
    },
    "4D": {
      "matchedNumbers": [
        "2224"
      ],
      "prizeCalculation": [
        {
          "number": "2224",
          "count": 1,
          "price": 13,
          "winningAmount": 100000,
          "matchedPosition": "ABCD",
          "total": 100000
        }
      ],
      "totalAmountWon": 100000
    },
    "grandTotal": 221200
  }
}
```

---

<a id="post-chakra-admin-auth-get-my-state-lotteries2"></a>
### POST `/chakra/admin/auth/get_my_state_lotteries2`

State lottery tickets

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_my_state_lotteries2` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487",
  "ticket_id": "3"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "userId": "487",
  "ticketId": "3",
  "drawnNo": "2224",
  "prizeSelections": {
    "Numbers": {
      "1D": [],
      "2D": [],
      "3D": [],
      "4D": []
    }
  },
  "result": {
    "1D": {
      "matchedNumbers": [],
      "prizeCalculation": [],
      "totalAmountWon": 0
    },
    "2D": {
      "matchedNumbers": [],
      "prizeCalculation": [],
      "totalAmountWon": 0
    },
    "3D": {
      "matchedNumbers": [],
      "prizeCalculation": [],
      "totalAmountWon": 0
    },
    "4D": {
      "matchedNumbers": [],
      "prizeCalculation": [],
      "totalAmountWon": 0
    },
    "grandTotal": 0
  }
}
```

---

<a id="post-chakra-admin-auth-get-kubera-current-tickets"></a>
### POST `/chakra/admin/auth/get_kubera_current_tickets`

Kubera tickets of the current draw

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_kubera_current_tickets` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Kubera tickets fetched successfully!",
  "results": [
    {
      "date": "25-10-2025",
      "data": [
        {
          "id": "603",
          "user_id": "487",
          "game_id": "50",
          "selected_position": "A",
          "number": "6",
          "count": "2",
          "date": "25-10-2025",
          "time": "12:40 PM",
          "total_amount": "26.00",
          "game_start_time": "12:40 PM",
          "game_end_time": "01:20 PM",
          "status": "Pending"
        },
        {
          "id": "604",
          "user_id": "487",
          "game_id": "50",
          "selected_position": "B",
          "number": "9",
          "count": "1",
          "date": "25-10-2025",
          "time": "12:40 PM",
          "total_amount": "13.00",
          "game_start_time": "12:40 PM",
          "game_end_time": "01:20 PM",
          "status": "Pending"
        }
      ]
    }
  ]
}
```

---

<a id="post-chakra-admin-auth-get-kubera-all-tickets"></a>
### POST `/chakra/admin/auth/get_kubera_all_tickets`

All Kubera tickets

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_kubera_all_tickets` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Kubera tickets fetched successfully!",
  "results": [
    {
      "date": "25-10-2025",
      "data": [
        {
          "id": "604",
          "user_id": "487",
          "game_id": "50",
          "selected_position": "B",
          "number": "9",
          "count": "1",
          "date": "25-10-2025",
          "time": "12:40 PM",
          "game_start_time": "12:40 PM",
          "game_end_time": "01:20 PM",
          "total_amount": "13.00",
          "status": "Lost"
        },
        {
          "id": "603",
          "user_id": "487",
          "game_id": "50",
          "selected_position": "A",
          "number": "6",
          "count": "2",
          "date": "25-10-2025",
          "time": "12:40 PM",
          "game_start_time": "12:40 PM",
          "game_end_time": "01:20 PM",
          "total_amount": "26.00",
          "status": "Won"
        }
      ]
    }
  ]
}
```

---

<a id="post-chakra-admin-auth-get-kubera-winning-tickets"></a>
### POST `/chakra/admin/auth/get_kubera_winning_tickets`

Winning Kubera tickets of today

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_kubera_winning_tickets` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Kubera tickets fetched successfully!",
  "results": [
    {
      "date": "25-10-2025",
      "data": [
        {
          "id": "603",
          "user_id": "487",
          "game_id": "50",
          "selected_position": "A",
          "number": "6",
          "count": "2",
          "date": "25-10-2025",
          "time": "12:40 PM",
          "total_amount": "26.00",
          "game_start_time": "12:40 PM",
          "game_end_time": "01:20 PM",
          "status": "Won"
        }
      ]
    }
  ]
}
```

---

<a id="post-chakra-admin-auth-get-kubera-today-tickets"></a>
### POST `/chakra/admin/auth/get_kubera_today_tickets`

Kubera tickets of today

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_kubera_today_tickets` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Kubera tickets fetched successfully!",
  "results": [
    {
      "date": "25-10-2025",
      "total_count": 3,
      "total_amount": 39,
      "tickets": {
        "12:40 PM - 01:20 PM": [
          {
            "date": "25-10-2025",
            "game_start_time": "12:40 PM",
            "game_end_time": "01:20 PM",
            "selected_position": "A",
            "number": "6",
            "total_count": "2",
            "total_amount": "26.00",
            "status": "Won"
          },
          {
            "date": "25-10-2025",
            "game_start_time": "12:40 PM",
            "game_end_time": "01:20 PM",
            "selected_position": "B",
            "number": "9",
            "total_count": "1",
            "total_amount": "13.00",
            "status": "Lost"
          }
        ]
      }
    }
  ]
}
```

---

<a id="post-chakra-admin-auth-get-draw-results-by-date"></a>
### POST `/chakra/admin/auth/get_draw_results_by_date`

Digit and Kubera results of a date

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_draw_results_by_date` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "date": "1999-01-01"
}
```

**Response — HTTP 200**

```json
{
  "status": false,
  "message": "No results found for the given date",
  "data": []
}
```

---

<a id="post-chakra-admin-auth-getresulthistory"></a>
### POST `/chakra/admin/auth/getResultHistory`

Digit result history (PHP table, empty — 6.3)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/getResultHistory` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "subcategory_id": "999"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "Invalid subcategory ID"
}
```

---

<a id="post-chakra-admin-auth-getstatelotteryresulthistory"></a>
### POST `/chakra/admin/auth/getStateLotteryResultHistory`

State result history (PHP table, empty — 6.3)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/getStateLotteryResultHistory` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "subcategory_id": "6"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "No result history found"
}
```

---

<a id="post-chakra-admin-auth-getnotification"></a>
### POST `/chakra/admin/auth/getNotification`

Unread notifications

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/getNotification` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Unread notifications retrieved successfully",
  "data": [
    {
      "id": "828",
      "user_id": "487",
      "title": "Hello",
      "message": "First",
      "read_status": "0",
      "sent_date": "2026-11-01 10:00:00"
    },
    {
      "id": "829",
      "user_id": "487",
      "title": "Again",
      "message": "Second",
      "read_status": "0",
      "sent_date": "2026-11-02 10:00:00"
    }
  ]
}
```

---

<a id="post-chakra-admin-auth-get-notification-count"></a>
### POST `/chakra/admin/auth/get_notification_count`

Number of unread notifications

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_notification_count` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "notification_count": "2"
}
```

---

<a id="get-chakra-admin-auth-marknotificationsasread"></a>
### GET `/chakra/admin/auth/markNotificationsasread`

Mark notifications read (the app sends GET ?user_id=)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/chakra/admin/auth/markNotificationsasread` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

Request: `GET /chakra/admin/auth/markNotificationsasread?user_id=487`

```json
{
  "status": "1",
  "message": "Notifications marked as read"
}
```

---

<a id="post-chakra-admin-auth-submit-support-request"></a>
### POST `/chakra/admin/auth/submit_support_request`

Send a support message

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/submit_support_request` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "487"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "User ID and message are required"
}
```

---

## Legacy app: purchases

<a id="post-chakra-admin-auth-submitdigitsprizeselection-new"></a>
### POST `/chakra/admin/auth/submitdigitsPrizeSelection_new`

Buy 1D/2D/3D/4D tickets (charges the total sent by the app, PHP behaviour)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/submitdigitsPrizeSelection_new` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "userId": 999999,
  "drawnNo": "1722301020260800",
  "ticket_id": "1722",
  "total_amount": "13",
  "prizeSelections": {
    "Numbers": {
      "1D": {
        "A": [
          {
            "number": "5",
            "count": 2,
            "amount": 13
          }
        ]
      },
      "3D": {
        "ABC": [
          {
            "number": "123",
            "count": 1,
            "amount": 70,
            "3d_id": "9"
          }
        ]
      },
      "4D": {
        "ABCD": [
          {
            "number": "4321",
            "count": 1,
            "amount": 25,
            "4d_id": "8"
          }
        ]
      }
    }
  }
}
```

**Response — HTTP 200**

```json
{
  "status": false,
  "message": "User not found"
}
```

---

<a id="post-chakra-admin-auth-add-kubera-tickets"></a>
### POST `/chakra/admin/auth/add_kubera_tickets`

Buy Kubera tickets for one position

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/add_kubera_tickets` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "userId": 475,
  "game_id": 4518,
  "selected_position": "C",
  "number": "4",
  "count": 3,
  "amount": 13
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Ticket purchased successfully!"
}
```

---

<a id="post-chakra-admin-auth-submitstateprizeselection"></a>
### POST `/chakra/admin/auth/submitstatePrizeSelection`

State lottery purchase — answers "not available" (D14)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/submitstatePrizeSelection` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "userId": 475,
  "drawnNo": "1",
  "ticket_id": "1712",
  "totalAmount": 30,
  "prizeSelections": {
    "x": {}
  }
}
```

**Response — HTTP 200**

```json
{
  "status": false,
  "message": "State lottery is not available"
}
```

---

## Legacy app: wallet

<a id="post-chakra-admin-auth-get-profile"></a>
### POST `/chakra/admin/auth/get_profile`

Profile, wallet, winnings and withdrawal totals

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_profile` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "99999999"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "No user found"
}
```

---

<a id="post-chakra-admin-auth-edit-profile"></a>
### POST `/chakra/admin/auth/edit_profile`

Change name and/or profile picture (multipart)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/edit_profile` |
| Auth | None |
| Headers | `Content-Type: multipart/form-data` |

**Request body** (multipart form)

Example fields:

```json
{
  "user_id": "484",
  "name": "Sample Name"
}
```

Files: `profileImage` (image/png)

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Profile updated successfully"
}
```

---

<a id="post-chakra-admin-auth-get-transactions"></a>
### POST `/chakra/admin/auth/get_transactions`

Wallet transactions of the customer

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_transactions` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "486"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "No transactions found for this user"
}
```

---

<a id="post-chakra-admin-auth-add-bankaccount"></a>
### POST `/chakra/admin/auth/add_bankaccount`

Add the bank account

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/add_bankaccount` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "484",
  "nameInBook": "Rich",
  "accountNo": "000011112222",
  "codeIFSC": "HDFC0000155",
  "addressUPI": "rich@okaxis",
  "emailId": "user@example.com"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully added bank account"
}
```

---

<a id="post-chakra-admin-auth-update-bankaccount"></a>
### POST `/chakra/admin/auth/update_bankaccount`

Update the bank account

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/update_bankaccount` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "484",
  "nameInBook": "Rich",
  "accountNo": "000011112222",
  "codeIFSC": "HDFC0000155",
  "addressUPI": "new@ybl",
  "emailId": "user@example.com"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully updated bank account"
}
```

---

<a id="post-chakra-admin-auth-get-bank-details"></a>
### POST `/chakra/admin/auth/get_bank_details`

The bank account

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/get_bank_details` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "484"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "No bank details found"
}
```

---

<a id="post-chakra-admin-auth-recharge-request"></a>
### POST `/chakra/admin/auth/recharge_request`

Deposit request with payment proof (multipart)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/recharge_request` |
| Auth | None |
| Headers | `Content-Type: multipart/form-data` |

**Request body** (multipart form)

Example fields:

```json
{
  "user_id": "484"
}
```

**Response — HTTP 200**

```json
{
  "status": "0",
  "message": "Missing required fields"
}
```

---

<a id="post-chakra-admin-auth-withdraw-request"></a>
### POST `/chakra/admin/auth/withdraw_request`

Withdrawal request

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/chakra/admin/auth/withdraw_request` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "485"
}
```

**Response — HTTP 200**

```json
{
  "status": "error",
  "message": "User ID and amount are required"
}
```

---

## System

<a id="get-health"></a>
### GET `/health`

Liveness check (no database access)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/health` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

```json
{
  "status": "ok",
  "uptimeSeconds": 7
}
```

---

<a id="get-ready"></a>
### GET `/ready`

Readiness check (database reachable)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/ready` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

```json
{
  "status": "ready",
  "database": {
    "ok": true,
    "latencyMs": 26.6559
  }
}
```

---

<a id="get-metrics"></a>
### GET `/metrics`

Prometheus metrics (Bearer METRICS_TOKEN, or loopback only)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/metrics` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

`text/plain; version=0.0.4; charset=utf-8`

```
# HELP process_cpu_user_seconds_total Total user CPU time spent in seconds.
# TYPE process_cpu_user_seconds_total counter
process_cpu_user_seconds_total{app="chakra-api",instance="0"} 2.438

# HELP process_cpu_system_seconds_total Total system CPU time spent in seconds.
# TYPE process_cpu_system_seconds_total counter
process_cpu_system_seconds_total{app="chakra-api",instance="0"} 0.828

# HELP pro
…
```

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Not found"
  }
}
```

---

