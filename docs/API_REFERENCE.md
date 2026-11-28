# API reference — Chakrayudha Lottery (Node.js backend)

Generated 2026-11-26 by `npm run docs:api` from the code (OpenAPI), the legacy route list and **real request/response examples recorded while the test suite runs**. Personal data in the examples is replaced by placeholders. Do not edit by hand — regenerate. Postman: `postman/chakra-api.postman_collection.json` (+ `postman/chakra-local.postman_environment.json`).

## Conventions

| | |
| --- | --- |
| Base URL | `http://localhost:4000` locally; production URL set at deployment |
| v1 API | `/api/v1/…` — JSON in, JSON out |
| Legacy API | `/chakra/admin/auth/…` — the routes the current Android app calls, same request fields and response bodies as PHP; form fields (`application/x-www-form-urlencoded` or multipart); always HTTP 200 with `status` in the body (except 5xx) |
| Authentication (v1) | `Authorization: Bearer <accessToken>`. Customers: `POST /api/v1/auth/customer/otp` → `POST /api/v1/auth/customer/otp/verify`. Admins, staff (manager, finance) and agents: `POST /api/v1/auth/staff/login` — the response lists the `roles` and `permissions` of the caller. Access tokens last 15 min; renew with `POST /api/v1/auth/refresh` (refresh tokens are single-use, 30 days). Exception: `GET /api/v1/admin/shop-regions[/{id}]` and `GET /api/v1/admin/shop-areas[/{id}]` are public read-only routes; changes still require authentication. |
| Authentication (legacy) | None — the app sends `user_id` (PHP behaviour, see security review) |
| Shop app legacy API | `/admin/auth/…` — routes of the installed Sri Chakra shop app (plan P4): PHP request fields and response bodies; form fields, except the bulk sales which are JSON; always HTTP 200 with `status` in the body. **Enabled by default** (set `SHOP_LEGACY_ROUTES_ENABLED=false` to disable; the app sends no token, only the shop id) |
| Authentication (shops, v1) | `POST /api/v1/auth/shop/login` `{ mobile, deviceId }` (active shops only) → Bearer tokens for `/api/v1/shop/…`; the shop id always comes from the token |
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
- **Legacy shop app: account**
  - [`POST /admin/auth/shop_login`](#post-admin-auth-shop-login) — Shop sign-in with mobile + device id (`unique_id`); refused while not activated
  - [`POST /admin/auth/register_shop`](#post-admin-auth-register-shop) — Register a shop (name, mobile, device id, region, area, 3-character code); waits for activation
  - [`GET /admin/auth/get_regions`](#get-admin-auth-get-regions) — Active regions
  - [`POST /admin/auth/get_areas`](#post-admin-auth-get-areas) — Active areas of a region
  - [`POST /admin/auth/check_shop_status`](#post-admin-auth-check-shop-status) — Is the shop active (`status "0"` makes the app sign out)
- **Legacy shop app: catalogue**
  - [`POST /admin/auth/getDigitGames`](#post-admin-auth-getdigitgames) — Digit draws on sale now, one per lottery
  - [`POST /admin/auth/get_digitgame_details`](#post-admin-auth-get-digitgame-details) — Prices and prizes of a digit draw (1D, 2D, 3D / 4D tiers)
  - [`POST /admin/auth/get_kubera_active_games`](#post-admin-auth-get-kubera-active-games) — The Kubera draw on sale with price and prize
  - [`GET /admin/auth/get_digits_sub_category`](#get-admin-auth-get-digits-sub-category) — Digit lotteries (report tabs)
- **Legacy shop app: reports**
  - [`POST /admin/auth/get_digits_today_tickets`](#post-admin-auth-get-digits-today-tickets) — Digit tickets of the shop today, by draw time
  - [`POST /admin/auth/get_kubera_today_tickets`](#post-admin-auth-get-kubera-today-tickets) — Kubera tickets of the shop today, with Won / Lost / Pending
  - [`POST /admin/auth/get_shop_account_report`](#post-admin-auth-get-shop-account-report) — Sales, winnings and balance per day and draw (digits and Kubera)
  - [`POST /admin/auth/get_draw_results_by_date`](#post-admin-auth-get-draw-results-by-date) — Digit results of a date
  - [`POST /admin/auth/get_draw_results_kubera_by_date`](#post-admin-auth-get-draw-results-kubera-by-date) — Kubera results of a date
- **Legacy shop app: sales**
  - [`POST /admin/auth/generate_bill_no`](#post-admin-auth-generate-bill-no) — Take the next digit bill number (unique, reserved for this shop)
  - [`POST /admin/auth/generate_bill_no_kubera`](#post-admin-auth-generate-bill-no-kubera) — Take the next Kubera bill number
  - [`POST /admin/auth/add_digit_bulk_tickets`](#post-admin-auth-add-digit-bulk-tickets) — Sell a digit bill: server prices, reserved bill number, open draw, active shop (JSON)
  - [`POST /admin/auth/add_kubera_bulk_tickets`](#post-admin-auth-add-kubera-bulk-tickets) — Sell a Kubera bill (JSON)
  - [`POST /admin/auth/add_digit_tickets`](#post-admin-auth-add-digit-tickets) — Single digit sale: not used by the app; answers "use the bulk endpoint"
  - [`POST /admin/auth/add_kubera_tickets`](#post-admin-auth-add-kubera-tickets) — Single Kubera sale: not used by the app; answers "use the bulk endpoint"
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
    "userId": 639,
    "otp": {
      "sentTo": "******0002",
      "expiresInSeconds": 300,
      "resendAfterSeconds": 0,
      "code": "123456"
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
    "requestId": "30563aff-032c-493d-9518-45a6f6e91e17"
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
    "resendAfterSeconds": 60,
    "code": "123456"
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
    "requestId": "0208fd9c-8810-4013-a287-42b54bcee8a3"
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
      "id": 639,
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
    "requestId": "49b8e35d-0947-459d-9e6e-d7bc02dd0ad4"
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
      "id": 139,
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
    "requestId": "4febf384-8f68-4416-8f6a-9af507e67831"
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
    "requestId": "84fcb8f2-13ea-4fe9-b91c-34da1b41b790"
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
    "requestId": "649d04c9-b5c8-4415-9de4-d288a3e30161"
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
    "id": 229,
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
    "requestId": "2f87d34c-89b2-4a18-8170-a3c840bf28d7"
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
    "requestId": "25ff1762-9315-49c0-b598-019ecf204661"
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
    "requestId": "59feab9d-7f13-4c4d-ad04-43db12b51f58"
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
  "data": [
    {
      "drawId": 2458,
      "drawDate": "2026-11-26",
      "drawTime": "23:59:00"
    }
  ]
}
```

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Unknown state lottery",
    "requestId": "f414de65-9ab2-4900-bf48-bddc33ed5e33"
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
    "requestId": "51e35143-d7b1-46cf-b3a8-c6f08b0832ea"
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
    "id": 641,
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
    "requestId": "7b5e91f8-8bf5-44a9-a8f2-f1005077d661"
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
      "id": 1040,
      "reference": "TXN1A218D1E045000161D917",
      "type": "Withdrawal",
      "amount": "500.00",
      "status": "Failed",
      "date": "2026-11-26 22:35:37"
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
    "requestId": "18181e23-7e3c-4fbd-be2b-201cec84ff6d"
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
        "id": 5068,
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
        "id": 5069,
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
    "requestId": "10166006-794a-4004-886e-55315b3f4ee9"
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
      "id": 739,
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
      "id": 738,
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
      "id": 1086,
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
    "id": 114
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
    "transactionId": "TXN1A218D0F7F00007D26E86",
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
    "requestId": "6aac6d03-573d-4745-a541-66714e1ccebc"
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
    "transactionId": "TXN1A218D100E800090B1CD9",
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
    "requestId": "85d8bc69-8014-4fbe-88d3-b410f4d0b8fa"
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
    "requestId": "7ed3916f-4b39-47b4-8b7d-cc3022904656"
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

Request: `GET /api/v1/admin/payback/actual?from=2025-11-18&to=2026-11-18&group=day`

```json
{
  "success": true,
  "data": {
    "from": "2025-11-18",
    "to": "2026-11-18",
    "group": "day",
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
        "key": "2025-11-24",
        "label": "2025-11-24",
        "tickets": 12,
        "sales": "78.00",
        "winnings": "0.00",
        "commission": "0.00",
        "profit": "78.00",
        "paybackPercent": 0,
        "commissionPercent": 0,
        "marginPercent": 100,
        "target": 70,
        "aboveTarget": false
      },
      {
        "key": "2025-11-25",
        "label": "2025-11-25",
        "tickets": 24,
        "sales": "117.00",
        "winnings": "0.00",
        "commission": "0.00",
        "profit": "117.00",
        "paybackPercent": 0,
        "commissionPercent": 0,
        "marginPercent": 100,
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
    "requestId": "9925cff3-08a1-49a6-84ac-f43657899959"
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
    "requestId": "5cde97cb-8796-40ac-a26c-6f24583dc921"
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
      "drawId": 2446,
      "drawDate": "2026-11-20",
      "drawTime": "00:05:00",
      "winningNumber": "2224"
    },
    {
      "drawId": 2447,
      "drawDate": "2026-11-19",
      "drawTime": "23:59:00",
      "winningNumber": "1112"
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
| Auth | None |
| Headers | `Content-Type: application/json` |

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
      "id": 35,
      "shopName": "P4 Shop",
      "mobile": "9876543210",
      "uniqueName": "ZQ9",
      "regionId": 57,
      "regionName": "P4 Test Region",
      "areaId": 34,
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
| Auth | Bearer token of a **shop** (`POST /api/v1/auth/shop/login`) |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 35,
    "shopName": "P4 Shop",
    "mobile": "9876543210",
    "uniqueName": "ZQ9",
    "regionId": 57,
    "regionName": "P4 Test Region",
    "areaId": 34,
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
    "requestId": "cda8469e-2d33-4e03-b235-a18303bdc083"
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
| Auth | Bearer token of a **shop** (`POST /api/v1/auth/shop/login`) |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "digits": [
      {
        "drawId": 2500,
        "subCategoryId": 7,
        "lottery": "Dear lottery",
        "drawDate": "2001-01-06",
        "startTime": "08:00:00",
        "endTime": "12:55:00",
        "drawTime": "13:05:00",
        "closesAt": "2001-01-06 12:55:00"
      }
    ],
    "kubera": {
      "drawId": 6583,
      "drawDate": "2001-01-06",
      "drawTime": "10:20:00",
      "endTime": "10:17:00",
      "price": "13.00",
      "prize": "100.00"
    }
  }
}
```

---

<a id="get-api-v1-shop-games-digits-drawid"></a>
### GET `/api/v1/shop/games/digits/:drawId`

Prices and prizes of a digit draw

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/shop/games/digits/:drawId` |
| Auth | Bearer token of a **shop** (`POST /api/v1/auth/shop/login`) |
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
    "drawId": 2500,
    "lottery": "Dear lottery",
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
        "priceId": 9,
        "name": "Sample Name",
        "ticketPrice": "70",
        "winAmounts": {
          "C": "100",
          "BC": "1000",
          "ABC": "30000"
        }
      },
      {
        "priceId": 10,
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
        "priceId": 8,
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
}
```

---

<a id="post-api-v1-shop-bills"></a>
### POST `/api/v1/shop/bills`

Take the next bill number (digits or Kubera)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/shop/bills` |
| Auth | Bearer token of a **shop** (`POST /api/v1/auth/shop/login`) |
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
    "billNo": "261126ZQ90001"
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
    "requestId": "6b9151c1-3b96-46d7-88d4-31b1284ede68"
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
| Auth | Bearer token of a **shop** (`POST /api/v1/auth/shop/login`) |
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
  "drawId": 2500,
  "billNo": "010106ZQ90001",
  "lines": [
    {
      "game": "1D",
      "position": "A",
      "number": "9",
      "count": 2,
      "unitPrice": "13"
    }
  ]
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "billNo": "010106ZQ90001",
    "drawId": 2500,
    "total": "26.00",
    "lineCount": 1,
    "ticketCount": 2,
    "soldAt": "2001-01-06 09:50:00"
  }
}
```

---

<a id="post-api-v1-shop-sales-kubera"></a>
### POST `/api/v1/shop/sales/kubera`

Sell a Kubera bill

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/shop/sales/kubera` |
| Auth | Bearer token of a **shop** (`POST /api/v1/auth/shop/login`) |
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
  "drawId": 6583,
  "billNo": "010106ZQ90001",
  "lines": [
    {
      "position": "C",
      "number": "1",
      "count": 1
    }
  ]
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "billNo": "010106ZQ90001",
    "drawId": 6583,
    "total": "13.00",
    "lineCount": 1,
    "ticketCount": 1,
    "soldAt": "2001-01-06 09:50:00"
  }
}
```

---

<a id="get-api-v1-shop-tickets-today"></a>
### GET `/api/v1/shop/tickets/today`

Today's tickets of my shop

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/shop/tickets/today` |
| Auth | Bearer token of a **shop** (`POST /api/v1/auth/shop/login`) |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `game` | enum | no | one of `digits`, `kubera`; default `"digits"` |
| `subCategory` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/shop/tickets/today?game=digits&subCategory=7`

```json
{
  "success": true,
  "data": [
    {
      "drawId": 2500,
      "start": "08:00 AM",
      "end": "01:05 PM",
      "game": "1D",
      "position": "A",
      "number": "9",
      "tickets": 2,
      "amount": "26.00",
      "winnings": "0.00"
    }
  ]
}
```

---

<a id="get-api-v1-shop-account-report"></a>
### GET `/api/v1/shop/account-report`

Sales, winnings and balance per day and draw (digits and Kubera)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/shop/account-report` |
| Auth | Bearer token of a **shop** (`POST /api/v1/auth/shop/login`) |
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
            "winning": "100.00",
            "balance": "-35.00"
          }
        ],
        "totalSales": "174.00",
        "totalWinning": "1300.00",
        "balance": "-1126.00"
      }
    ],
    "total": {
      "sales": "174.00",
      "winning": "1300.00",
      "balance": "-1126.00"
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

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 29,
      "name": "Sample Name",
      "createdAt": "2026-11-18 20:27:49",
      "areas": 1,
      "shops": 2,
      "status": 1
    },
    {
      "id": 57,
      "name": "Sample Name",
      "createdAt": "2026-11-26 22:34:14",
      "areas": 1,
      "shops": 0,
      "status": 1
    }
  ]
}
```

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
    "id": 57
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
    "requestId": "2784c422-b7a0-4b62-a175-78c66505104d"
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
  "name": "Sample Name",
  "status": 0
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 59
  }
}
```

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

**Response — HTTP 204**


**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "IN_USE",
    "message": "This region still has areas or shops; deactivate it instead",
    "requestId": "a34e1744-ec42-4722-970d-6e976c3ec09a"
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

**Response — HTTP 200**

Request: `GET /api/v1/admin/shop-areas?regionId=57`

```json
{
  "success": true,
  "data": [
    {
      "id": 34,
      "name": "Sample Name",
      "regionId": 57,
      "regionName": "P4 Test Region",
      "shops": 1,
      "status": 1
    }
  ]
}
```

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
  "regionId": 57
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 34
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
  "name": "Sample Name",
  "regionId": 57,
  "status": 0
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 35
  }
}
```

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

**Response — HTTP 204**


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
      "id": 35,
      "shopName": "P4 Shop",
      "mobile": "9876543210",
      "uniqueName": "ZQ9",
      "regionId": 57,
      "regionName": "P4 Test Region",
      "areaId": 34,
      "areaName": "P4 Area",
      "status": 1,
      "statusReason": null,
      "createdAt": "2026-11-26 22:34:15",
      "lastLoginAt": "2026-11-26 22:34:12",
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
  "name": "Sample Name",
  "mobile": "9876543210",
  "deviceId": "p4dev2",
  "regionId": 57,
  "areaId": 34,
  "uniqueName": "ZQ8",
  "activate": true
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 36,
    "shopName": "P4 Shop Two",
    "mobile": "9876543210",
    "uniqueName": "ZQ8",
    "regionId": 57,
    "regionName": "P4 Test Region",
    "areaId": 34,
    "areaName": "P4 Area",
    "status": 1
  }
}
```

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
    "id": 35,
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

Request: `GET /api/v1/admin/shop-reports/summary?from=2001-01-05&to=2001-01-05&shopId=35`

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
        "winnings": "1300.00",
        "shopId": 35,
        "shopName": "P4 Shop",
        "uniqueName": "ZQ9",
        "regionName": "P4 Test Region",
        "areaName": "P4 Area",
        "game": "all",
        "balance": "-1126.00",
        "lines": 5
      }
    ],
    "totals": {
      "sales": "174.00",
      "winnings": "1300.00",
      "balance": "-1126.00",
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

Request: `GET /api/v1/admin/shop-reports/tickets?from=2001-01-05&to=2001-01-05&shopId=35&game=digits`

```json
{
  "success": true,
  "data": [
    {
      "id": "88",
      "billNo": "010105ZQ90007",
      "shopId": 35,
      "shopName": "P4 Shop",
      "drawId": 2499,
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
      "id": "87",
      "billNo": "010105ZQ90007",
      "shopId": 35,
      "shopName": "P4 Shop",
      "drawId": 2499,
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

Request: `GET /api/v1/admin/shop-reports/bills?from=2001-01-05&to=2001-01-05&shopId=35&status=sold`

```json
{
  "success": true,
  "data": [
    {
      "id": "332",
      "billNo": "010105ZQ90002",
      "game": "kubera",
      "status": "sold",
      "drawId": 6582,
      "total": "65.00",
      "lines": 2,
      "tickets": 5,
      "reservedAt": "2001-01-05 09:45:00",
      "soldAt": "2001-01-05 09:45:00",
      "deviceTime": "2001-01-05 09:45:00",
      "shopId": 35,
      "shopName": "P4 Shop"
    },
    {
      "id": "330",
      "billNo": "010105ZQ90007",
      "game": "digits",
      "status": "sold",
      "drawId": 2499,
      "total": "109.00",
      "lines": 3,
      "tickets": 4,
      "reservedAt": "2001-01-05 09:40:00",
      "soldAt": "2001-01-05 09:40:00",
      "deviceTime": "1999-01-01 00:00:00",
      "shopId": 35,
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
    "requestId": "0ace4542-6f89-4aa4-981d-6f9e1e9ee1e4"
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
      "id": 145,
      "amount": "250.50",
      "upiTransactionId": "UPId7d55281-4ad",
      "accountId": 6,
      "status": "pending",
      "createdAt": "2026-11-26 22:35:40"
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
  "upiTransactionId": "UPId7d55281-4ad",
  "accountId": "6"
}
```

Files: `proof` (image/webp)

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 145,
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
    "requestId": "e4528da5-6be9-49e1-8982-a00f6324da47"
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
    "id": 1043,
    "reference": "TXN1A218D1EEDD0003DE1FC1",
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
    "requestId": "a46a5b15-4731-461f-9095-2ddf3b6e8139"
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

Request: `GET /api/v1/admin/reports/digit-tickets?from=2025-11-18&to=2026-11-18&agentId=12`

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "drawId": 1652,
        "subCategoryId": 7,
        "category": "Dear lottery",
        "drawDate": "2026-10-22",
        "drawTime": "20:05:00",
        "startTime": "18:05:00",
        "endTime": "19:55:00",
        "position": "A",
        "number": "5",
        "gameType": "1D",
        "tierId": null,
        "tierName": null,
        "count": 4,
        "sales": "52.00",
        "winnings": "400.00",
        "balance": "-348.00"
      },
      {
        "drawId": 1652,
        "subCategoryId": 7,
        "category": "Dear lottery",
        "drawDate": "2026-10-22",
        "drawTime": "20:05:00",
        "startTime": "18:05:00",
        "endTime": "19:55:00",
        "position": "ABC",
        "number": "578",
        "gameType": "3D",
        "tierId": 8,
        "tierName": "3D Diamond",
        "count": 1,
        "sales": "70.00",
        "winnings": "0.00",
        "balance": "70.00"
      }
    ],
    "totals": {
      "count": 19673,
      "sales": "393657.00",
      "winnings": "2551100.00",
      "balance": "-2157443.00"
    }
  },
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 2291,
    "totalPages": 115
  }
}
```

_Lists shortened to 2 entries._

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
    "requestId": "2c3fac14-7373-476b-987e-3bf9e862b409"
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

Request: `GET /api/v1/admin/reports/kubera-tickets?from=2025-11-18&to=2026-11-18&agentId=12`

```json
{
  "success": true,
  "data": {
    "rows": [],
    "totals": {
      "count": 0,
      "sales": "0.00",
      "winnings": "0.00",
      "balance": "0.00"
    }
  },
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 0,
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

**Response — HTTP 200**

Request: `GET /api/v1/admin/reports/kubera-history?from=2001-02-01&to=2001-02-01`

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "agentId": 12,
        "agentName": "Sample Name",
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
  }
}
```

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
        "userId": 644,
        "customerName": "Sample Name",
        "customerMobile": "9876543210",
        "count": 2,
        "sales": "20.00",
        "winnings": "0.00",
        "balance": "20.00",
        "allGamesSales": "20.00"
      },
      {
        "userId": 645,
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
    "id": 139,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "AFD6F78A",
    "status": "active",
    "createdAt": "2026-11-26 22:33:32",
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
    "requestId": "992c1c38-b307-4d5a-8e85-9e269fae66bb"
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
    "id": 140,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "FEBDDFC2",
    "status": "active",
    "createdAt": "2026-11-26 22:35:11",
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
    "id": 140,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "FEBDDFC2",
    "status": "active",
    "createdAt": "2026-11-26 22:35:11",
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
    "id": 139,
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
    "requestId": "40ebcba2-5b2b-4333-bb12-62cc915feb11"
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
      "id": 629,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": 139,
      "agentName": "Sample Name",
      "agentReferralCode": "AFD6F78A",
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
            "ruleId": 187,
            "priceSelectionId": 632,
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
        "id": 63,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-11-26 22:35:16"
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
      "priceSelectionId": 628,
      "ticketCom": "5",
      "winAbcCom": 50,
      "winBcCom": 10,
      "winCCom": 1
    }
  ],
  "tiers4d": [
    {
      "priceSelectionId": 305,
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
        "subCategoryId": 66,
        "lotteryId": 296,
        "com1d": "1",
        "com2d": "2",
        "winCom1d": "3",
        "winCom2d": "4",
        "tiers3d": [
          {
            "ruleId": 184,
            "priceSelectionId": 628,
            "label": "P9 Diamond",
            "ticketCom": "5",
            "winAbcCom": 50,
            "winBcCom": 10,
            "winCCom": 1
          }
        ],
        "tiers4d": [
          {
            "ruleId": 185,
            "priceSelectionId": 305,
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
    "requestId": "27c36a9c-64dc-40b6-9b4d-56a400557cc7"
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
    "agentId": 140,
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
        "subCategoryId": 66,
        "lotteryId": 296,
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
        "id": 62,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-11-26 22:33:39"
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
    "agentId": 140,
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
    "id": 147,
    "agent_id": 139,
    "date": "2026-11-26",
    "time": "22:33:37",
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
    "requestId": "fbc6c914-1b52-4fbd-9e69-85c9dfc6afbc"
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

Request: `GET /api/v1/admin/agent-payouts?agentId=139`

```json
{
  "success": true,
  "data": {
    "payouts": [
      {
        "id": 150,
        "agentId": 139,
        "agentName": "Sample Name",
        "date": "2026-11-26",
        "time": "22:33:37",
        "amount": "20.00"
      },
      {
        "id": 149,
        "agentId": 139,
        "agentName": "Sample Name",
        "date": "2026-11-26",
        "time": "22:33:37",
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
      "id": 153,
      "type": "result.declare.digits",
      "status": "pending",
      "entity": {
        "type": "lotterygames",
        "id": "2498"
      },
      "payload": {
        "drawId": 2498,
        "winningNumber": "1234",
        "officialReference": "Dear lottery official draw (test)"
      },
      "reason": null,
      "requestedBy": {
        "type": "staff",
        "id": 227
      },
      "requestedAt": "2026-11-26 22:33:55",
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

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 153,
    "type": "result.declare.digits",
    "status": "pending",
    "entity": {
      "type": "lotterygames",
      "id": "2498"
    },
    "payload": {
      "drawId": 2498,
      "winningNumber": "1234",
      "officialReference": "Dear lottery official draw (test)"
    },
    "reason": null,
    "requestedBy": {
      "type": "staff",
      "id": 227
    },
    "requestedAt": "2026-11-26 22:33:55",
    "decidedBy": null,
    "decidedAt": null,
    "decisionNote": null,
    "result": null
  }
}
```

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Request not found",
    "requestId": "827e1fab-e0cc-4542-b945-0db46d90591d"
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
    "id": 153,
    "type": "result.declare.digits",
    "status": "approved",
    "entity": {
      "type": "lotterygames",
      "id": "2498"
    },
    "payload": {
      "drawId": 2498,
      "winningNumber": "1234",
      "officialReference": "Dear lottery official draw (test)"
    },
    "reason": null,
    "requestedBy": {
      "type": "staff",
      "id": 227
    },
    "requestedAt": "2026-11-26 22:33:55",
    "decidedBy": {
      "type": "admin",
      "id": 1
    },
    "decidedAt": "2026-11-26 22:33:55",
    "decisionNote": "checked",
    "result": {
      "settlementId": 364,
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
    "requestId": "be24bd6b-6a4f-40b3-a5d7-bf31f0f90e40"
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
    "id": 155,
    "type": "result.declare.kubera",
    "status": "rejected",
    "entity": {
      "type": "kubera_lotterygames",
      "id": "6581"
    },
    "payload": {
      "drawId": 6581,
      "numbers": {
        "A": "8",
        "B": "6",
        "C": "0",
        "D": "1",
        "E": "0",
        "F": "5",
        "G": "5",
        "H": "5",
        "I": "2",
        "J": "7"
      }
    },
    "reason": null,
    "requestedBy": {
      "type": "staff",
      "id": 227
    },
    "requestedAt": "2026-11-26 22:33:57",
    "decidedBy": {
      "type": "admin",
      "id": 1
    },
    "decidedAt": "2026-11-26 22:33:58",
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
    "requestId": "12790213-ac2f-4c8e-b76f-d6191fa7cc7f"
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
    "id": 157,
    "type": "customer.wallet_adjust",
    "status": "cancelled",
    "entity": {
      "type": "users",
      "id": "630"
    },
    "payload": {
      "userId": 630,
      "fromWallet": "120.00",
      "toWallet": "0",
      "reason": "cleanup"
    },
    "reason": "cleanup",
    "requestedBy": {
      "type": "staff",
      "id": 228
    },
    "requestedAt": "2026-11-26 22:33:58",
    "decidedBy": {
      "type": "staff",
      "id": 228
    },
    "decidedAt": "2026-11-26 22:33:58",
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
    "requestId": "38d7a2cb-5441-4d33-8a06-069725050b29"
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
    "id": 66,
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
    "requestId": "917bde49-a9ac-4090-9cea-968617aff7d6"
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
    "id": 67,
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
    "id": 66,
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
    "requestId": "967f3b89-8ccc-44f4-9398-9d6534276e5b"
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
  "subCategoryId": 66,
  "gameType": "3D",
  "name": "Sample Name"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 128,
    "subCategoryId": 66,
    "gameType": "3D",
    "name": "Sample Name",
    "createdAt": "2026-11-26 22:33:29"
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
    "requestId": "b1ee2f62-8cfa-44c1-94c6-bd0283f226ed"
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
    "id": 131,
    "subCategoryId": 67,
    "gameType": "3D",
    "name": "Sample Name",
    "createdAt": "2026-11-26 22:35:10"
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
    "id": 128,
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
  "subCategoryId": 66,
  "agentId": 0,
  "price1d": "10",
  "win1d": "100",
  "price2d": 20,
  "win2d": "1000",
  "tiers3d": [
    {
      "typeId": 128,
      "ticketPrice": "70",
      "winAbc": "25000",
      "winBc": "1000",
      "winC": "100"
    },
    {
      "typeId": 129,
      "ticketPrice": "35",
      "winAbc": "10000",
      "winBc": "500",
      "winC": "50"
    }
  ],
  "tiers4d": [
    {
      "typeId": 130,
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
    "id": 296,
    "subCategoryId": 66,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 619,
        "typeId": 128,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "70",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 620,
        "typeId": 129,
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
        "id": 301,
        "typeId": 130,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-26 22:33:30"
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
    "requestId": "d15efed4-7b6e-4607-a30f-325ada2f09e6"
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
    "id": 296,
    "subCategoryId": 66,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 619,
        "typeId": 128,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "70",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 620,
        "typeId": 129,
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
        "id": 301,
        "typeId": 130,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-26 22:33:30"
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
      "id": 619,
      "typeId": 128,
      "ticketPrice": "75",
      "winAbc": "25000",
      "winBc": "1000",
      "winC": "100"
    },
    {
      "typeId": 129,
      "ticketPrice": "40"
    }
  ],
  "tiers4d": [
    {
      "id": 301,
      "typeId": 130,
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
    "id": 296,
    "subCategoryId": 66,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 619,
        "typeId": 128,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "75",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 621,
        "typeId": 129,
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
        "id": 301,
        "typeId": 130,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-26 22:33:30"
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
        620
      ],
      "tiers4d": [],
      "openTickets": 1
    },
    "requestId": "97e92ae7-8c94-4423-a2bd-8e9108ca82c5"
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
    "id": 296,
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
  "agentId": 140,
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
    "id": 32,
    "subCategoryId": 2,
    "agentId": 140,
    "ticketName": "A-J",
    "price": "14.00",
    "winAmount": "150.00",
    "createdAt": "2026-11-26 22:35:15",
    "updatedAt": "2026-11-26 22:35:15"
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
    "id": 32,
    "subCategoryId": 2,
    "agentId": 140,
    "ticketName": "A-J",
    "price": "15.00",
    "winAmount": "150.00",
    "createdAt": "2026-11-26 22:35:15",
    "updatedAt": "2026-11-26 22:35:15"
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
    "id": 32,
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
      "id": 629,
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
      "id": 628,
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
    "total": 29,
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
    "id": 637,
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
    "id": 628,
    "name": "Sample Name",
    "mobile": "9876543210",
    "wallet": "500.00",
    "winnings": "0.00",
    "agentId": null,
    "agentName": null,
    "agentReferralCode": null,
    "referralCode": null,
    "profileImageUrl": null,
    "updatedAt": "2026-11-26 22:33:38",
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
    "requestId": "a88f39b3-a5e2-454b-97e0-24a17234ac2d"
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
    "id": 628,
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
    "requestId": "f319c6b2-ad12-4c26-a5ea-9eca3d166d8e"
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
      "id": 997,
      "transactionId": "TXN1A212731FBC000252DEA1",
      "userId": 599,
      "customerName": "Sample Name",
      "customerMobile": "9876543210",
      "type": "Ticket Purchase",
      "amount": "78.00",
      "status": "Completed",
      "date": "2026-11-25 16:54:24"
    },
    {
      "id": 996,
      "transactionId": "TXN1A21272C6930001FDD613",
      "userId": 599,
      "customerName": "Sample Name",
      "customerMobile": "9876543210",
      "type": "Ticket Purchase",
      "amount": "195.00",
      "status": "Completed",
      "date": "2026-11-25 16:54:01"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 381,
    "totalPages": 20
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
    "id": 38,
    "title": "Phase9 test banner",
    "description": "",
    "imageUrl": "http://localhost:4000/uploads/banners/1795712621_promoone.png",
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
    "requestId": "494056b9-bc64-4faa-8141-9d44ed1ea63a"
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
    "id": 38,
    "title": "Phase9 test banner",
    "description": "",
    "imageUrl": "http://localhost:4000/uploads/banners/1795712621_promoone.png",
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
    "id": 38,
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
      "timeSlot": "12:00 PM - 03:00 PM",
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
    "id": 66,
    "name": "Sample Name",
    "upiId": "sample@okaxis",
    "timeSlot": "06:00 AM - 09:00 AM",
    "qrCodeUrl": "http://localhost:4000/uploads/qr_image/56f8d4b8e0ba6864dacb3eedeed0d6b1.png"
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
    "requestId": "ec7c4e1c-0885-4b11-9e65-3ca7e972d175"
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
    "id": 67,
    "name": "Sample Name",
    "upiId": "sample@okaxis",
    "timeSlot": "09:00 AM - 12:00 PM",
    "qrCodeUrl": "http://localhost:4000/uploads/qr_image/a229c5e51ec639a6af54d7f00b38199f.png"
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
    "id": 66,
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
      "id": 1052,
      "title": "phase9-test-8fe22f20",
      "message": "hello all",
      "sentDate": "2026-11-26 22:33:41",
      "recipients": 28,
      "read": 0
    },
    {
      "id": 1051,
      "title": "phase9-test-8fe22f20",
      "message": "hello one",
      "sentDate": "2026-11-26 22:33:41",
      "recipients": 1,
      "read": 0
    }
  ],
  "meta": {
    "page": 1,
    "limit": 100,
    "total": 6,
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
  "title": "phase9-test-8fe22f20",
  "message": "hello one",
  "userId": 629
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "title": "phase9-test-8fe22f20",
    "message": "hello one",
    "sentDate": "2026-11-26 22:33:41",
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
    "id": 1083,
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
    "id": 1052,
    "deleted": 28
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
      "id": 106,
      "userId": 599,
      "customerName": "Sample Name",
      "customerMobile": "9876543210",
      "message": "QA test message from staging",
      "createdAt": "2026-11-20 14:32:11",
      "read": false
    },
    {
      "id": 5,
      "userId": 4,
      "customerName": null,
      "customerMobile": null,
      "message": "I can't withdraw my money",
      "createdAt": "2025-10-26 03:03:23",
      "read": true
    }
  ],
  "meta": {
    "page": 1,
    "limit": 5,
    "total": 6,
    "totalPages": 2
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
    112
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
    "drawId": 2499,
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
    "requestId": "e947be57-089b-4335-828c-ea90eb82672b"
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

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "kind": "kubera",
    "drawId": 6582,
    "mode": "report",
    "cap": "10000.00",
    "capPercent": 70,
    "capMinimum": "10000.00",
    "expectedSales": "69.80",
    "historyDraws": 10,
    "salesSoFar": "65.00",
    "ticketsSoFar": 5,
    "shopSalesSoFar": "65.00",
    "numbersOverCap": 0,
    "rows": [
      {
        "game": "KUBERA",
        "position": "A",
        "number": "3",
        "tickets": 4,
        "topPrize": "100.00",
        "liability": "400.00",
        "percentOfCap": 4,
        "overCap": false
      },
      {
        "game": "KUBERA",
        "position": "B",
        "number": "7",
        "tickets": 1,
        "topPrize": "100.00",
        "liability": "100.00",
        "percentOfCap": 1,
        "overCap": false
      }
    ]
  }
}
```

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
"{\"success\":true,\"data\":{\"mode\":\"shadow\",\"jobs\":[{\"name\":\"digit-draws\",\"description\":\"Create the digit draws of the day from the draw templates\",\"time\":\"00:05\",\"graceMinutes\":1434},{\"name\":\"kubera-draws\",\"description\":\"Create the 21 Kubera draws of the next day\",\"time\":\"19:40\",\"graceMinutes\":259},{\"name\":\"earnings-reset\",\"description\":\"Reset the admin's earnings of the day (admin.Earned_amount = 0)\",\"time\":\"00:05\",\"graceMinutes\":60},{\"name\":\"cleanup\",\"description\":\"Delete expired OTP / token / idempotency rows; report orphaned upload files\",\"time\":\"03:30\",\"graceMinutes\":1229}],\"runs\":[{\"id\":\"55209\",\"job\":\"digit-draws\",\"runKey\":\"manual-20990203002200-edb209\",\"status\":\"succeeded\",\"startedAt\":\"2099-02-03 00:22:00\",\"finishedAt\":\"2099-02-03 00:22:00\",\"error\":null,\"details\":{\"mode\":\"live\",\"expected\":9,\"created\":9,\"createdDraws\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2099-02-04\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-03\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-03\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-03\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}]}},{\"id\":\"55203\",\"job\":\"digit-draws\",\"runKey\":\"2099-02-03\",\"status\":\"succeeded\",\"startedAt\":\"2099-02-03 00:53:00\",\"finishedAt\":\"2099-02-03 00:53:00\",\"error\":null,\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[],\"duplicated\":[]}},{\"id\":\"55197\",\"job\":\"digit-draws\",\"runKey\":\"manual-20261126223559-e1c1ce\",\"status\":\"failed\",\"startedAt\":\"2026-11-26 22:35:59\",\"finishedAt\":\"2026-11-26 22:35:59\",\"error\":\"1 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2099-02-02\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"}],\"duplicated\":[]}},{\"id\":\"55196\",\"job\":\"digit-draws\",\"runKey\":\"manual-20261126223559-221db3\",\"status\":\"succeeded\",\"startedAt\":\"2026-11-26 22:35:59\",\"finishedAt\":\"2026-11-26 22:35:59\",\"error\":null,\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[],\"duplicated\":[]}},{\"id\":\"55195\",\"job\":\"digit-draws\",\"runKey\":\"manual-20261126223559-46153f\",\"status\":\"succeeded\",\"startedAt\":\"2026-11-26 22:35:59\",\"finishedAt\":\"2026-11-26 22:35:59\",\"error\":null,\"details\":{\"mode\":\"live\",\"expected\":9,\"created\":0,\"createdDraws\":[]}},{\"id\":\"55194\",\"job\":\"digit-draws\",\"runKey\":\"manual-20261126223558-71b61c\",\"status\":\"succeeded\",\"startedAt\":\"2026-11-26 22:35:58\",\"finishedAt\":\"2026-11-26 22:35:58\",\"error\":null,\"details\":{\"mode\":\"live\",\"expected\":9,\"created\":9,\"createdDraws\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2099-02-02\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-01\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-01\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-01\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}]}},{\"id\":\"49698\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-26\",\"status\":\"failed\",\"startedAt\":\"2026-11-26 22:32:26\",\"finishedAt\":\"2026-11-26 22:32:26\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-27\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-26\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-26\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-26\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"43725\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-25\",\"status\":\"failed\",\"startedAt\":\"2026-11-25 23:50:52\",\"finishedAt\":\"2026-11-25 23:50:52\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-26\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-25\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-25\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-25\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-25\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-25\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-25\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-25\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-25\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"37756\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-24\",\"status\":\"failed\",\"startedAt\":\"2026-11-24 23:51:00\",\"finishedAt\":\"2026-11-24 23:51:00\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-25\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-24\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-24\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-24\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-24\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-24\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-24\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-24\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-24\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"31786\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-23\",\"status\":\"failed\",\"startedAt\":\"2026-11-23 23:50:29\",\"finishedAt\":\"2026-11-23 23:50:29\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-24\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-23\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-23\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-23\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-23\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-23\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-23\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-23\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-23\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"25814\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-22\",\"status\":\"failed\",\"startedAt\":\"2026-11-22 23:51:29\",\"finishedAt\":\"2026-11-22 23:51:29\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-23\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-22\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-22\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-22\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-22\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-22\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-22\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-22\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-22\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"19840\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-21\",\"status\":\"failed\",\"startedAt\":\"2026-11-21 23:49:59\",\"finishedAt\":\"2026-11-21 23:49:59\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-22\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-21\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-21\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-21\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-21\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-21\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-21\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-21\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-21\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"13868\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-20\",\"status\":\"failed\",\"startedAt\":\"2026-11-20 23:50:22\",\"finishedAt\":\"2026-11-20 23:50:22\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-21\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-20\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-20\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-20\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-20\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-20\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-20\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-20\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-20\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"7898\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-19\",\"status\":\"failed\",\"startedAt\":\"2026-11-19 23:50:51\",\"finishedAt\":\"2026-11-19 23:50:51\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-20\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-19\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-19\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-19\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-19\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-19\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-19\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-19\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-19\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"1549\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-18\",\"status\":\"failed\",\"startedAt\":\"2026-11-18 23:52:21\",\"finishedAt\":\"2026-11-18 23:52:21\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-19\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-18\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-18\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-18\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-18\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-18\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-18\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-18\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-18\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"1\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-17\",\"status\":\"failed\",\"startedAt\":\"2026-11-17 23:47:52\",\"finishedAt\":\"2026-11-17 23:47:52\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-18\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-17\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-17\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-17\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-17\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11"
```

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
    "runKey": "manual-20261126223602-3ea076",
    "mode": "shadow",
    "status": "succeeded",
    "runId": 55216,
    "details": {
      "drawDate": "2099-02-02",
      "subCategories": 1,
      "draws": 21,
      "problems": []
    },
    "durationMs": 90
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
    "requestId": "219bfb8a-3e2a-4c0a-97df-c4afadc99ac4"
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
      "customers": 28,
      "digitDraws": {
        "today": 5,
        "awaitingResult": 4
      },
      "kuberaDraws": {
        "today": 21,
        "awaitingResult": 21
      },
      "unreadSupportRequests": 1,
      "today": {
        "tickets": {
          "digits": 0,
          "kubera": 0
        }
      },
      "drawsToday": [
        {
          "kind": "digits",
          "drawId": 2456,
          "lottery": "kerala lottery",
          "startTime": "00:00:00",
          "endTime": "00:10:00",
          "drawTime": "00:10:30",
          "status": "awaiting_result",
          "tickets": 0
        },
        {
          "kind": "digits",
          "drawId": 2454,
          "lottery": "kerala lottery",
          "startTime": "23:17:01",
          "endTime": "00:19:01",
          "drawTime": "00:20:01",
          "status": "upcoming",
          "tickets": 0
        }
      ]
    },
    "trend": {
      "from": "2026-11-13",
      "to": "2026-11-26",
      "points": [
        {
          "date": "2026-11-13",
          "digitsTickets": 0,
          "kuberaTickets": 0
        },
        {
          "date": "2026-11-14",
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
    "requestId": "697b364d-fcec-4e42-b864-25ee8595bb92"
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
    "draws": 1714,
    "results": 37,
    "commissionEarned": "511.00",
    "totalSales": "2440.00",
    "commissionBalance": "511.00",
    "paidOut": "210.00",
    "trend": {
      "from": "2026-11-13",
      "to": "2026-11-26",
      "points": [
        {
          "date": "2026-11-13",
          "digitsTickets": 0,
          "kuberaTickets": 0,
          "digitsSales": "0.00",
          "kuberaSales": "0.00",
          "winnings": "0.00"
        },
        {
          "date": "2026-11-14",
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
    "requestId": "cbb5e949-877e-4b5e-998c-516bba0e58da"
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

Request: `GET /api/v1/admin/draws/3/bidding?userId=643`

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

Request: `GET /api/v1/admin/draws/3/bidding.csv?userId=643`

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
    "requestId": "d7c5ae91-b05e-4801-85fb-06eb4e8905ab"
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

Request: `GET /api/v1/admin/kubera-draws/50/bidding?userId=643`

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
    "requestId": "6b7f4150-f5fa-4713-be69-fdc67187204a"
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
      "recordedAt": "2026-11-26 22:35:48",
      "updatedAt": "2026-11-26 22:35:51"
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
    "value": "4363",
    "officialReference": null,
    "rng": "node:crypto.randomInt",
    "recordedBy": {
      "type": "admin",
      "id": 1
    },
    "recordedAt": "2026-11-26 22:35:48",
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
    "requestId": "0c59659a-5d7d-4948-8113-927172f914c9"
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
    "value": "A=8,B=6,C=0,D=1,E=0,F=5,G=5,H=5,I=2,J=7",
    "officialReference": null,
    "rng": "node:crypto.randomInt",
    "recordedBy": {
      "type": "staff",
      "id": 227
    },
    "recordedAt": "2026-11-26 22:33:56",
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

Request: `GET /api/v1/admin/draws/2525/result/preview?winningNumber=1123`

```json
{
  "success": true,
  "data": {
    "drawId": 2525,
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

Request: `GET /api/v1/admin/draws/2525/result/preview?winningNumber=12a4`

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
    "requestId": "38fd22dd-d0a4-4b5a-adda-a3b0f7c430ca"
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

Request: `GET /api/v1/admin/kubera-draws/6630/result/preview?numbers=1000000000`

```json
{
  "success": true,
  "data": {
    "drawId": 6630,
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

Request: `GET /api/v1/admin/kubera-draws/6630/result/preview?numbers=123456789`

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
    "requestId": "4ed58231-ef2c-4ef3-8c22-d429bc221573"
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

Request: `GET /api/v1/admin/draws/2501/result?limit=3`

```json
{
  "success": true,
  "data": {
    "drawId": 2501,
    "result": {
      "winningNumber": "4123"
    },
    "settlement": {
      "id": 370,
      "status": "settled",
      "totalWinnings": "232400.00",
      "totalAgentCommission": "250.00",
      "winningLines": 7,
      "winningUsers": 2,
      "settledAt": "2099-12-31 13:10:00"
    },
    "winners": [
      {
        "id": 5066,
        "user_id": 636,
        "user_name": "Sample Name",
        "game_type": "4D",
        "selected_position": "ABCD",
        "number": "4123",
        "count": 2,
        "amount": "13.00",
        "winning_amount": "200000.00"
      },
      {
        "id": 5064,
        "user_id": 636,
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
      "id": 153,
      "type": "result.declare.digits",
      "status": "pending",
      "entity": {
        "type": "lotterygames",
        "id": "2498"
      },
      "payload": {
        "drawId": 2498,
        "winningNumber": "1234",
        "officialReference": "Dear lottery official draw (test)"
      },
      "reason": null,
      "requestedBy": {
        "type": "staff",
        "id": 227
      },
      "requestedAt": "2026-11-26 22:33:55",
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
    "requestId": "eb81212f-c7d8-44b9-b1a9-6b56687b1b7b"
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
  "winningNumber": "0000",
  "officialReference": "Dear Lottery test draw 05-01-2001"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 2499,
    "winningNumber": "0000",
    "previousNumber": "4512",
    "reversal": {
      "reversed": true,
      "totalWinnings": "0.00",
      "usersAffected": 0,
      "negativeBalances": []
    },
    "settlement": {
      "settlementId": 368,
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
    "code": "LEGACY_SETTLEMENT",
    "message": "This result was paid by the PHP system and cannot be corrected exactly",
    "requestId": "0f23bdbb-77ad-479d-ab0a-8ba99fe9ed8f"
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
    "drawId": 2501,
    "deletedNumber": "9993",
    "reversal": {
      "reversed": true,
      "totalWinnings": "103500.00",
      "usersAffected": 2,
      "negativeBalances": [
        {
          "userId": 636,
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
    "drawId": 6584,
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
      "id": 374,
      "status": "settled",
      "totalWinnings": "300.00",
      "totalAgentCommission": "10.00",
      "winningLines": 2,
      "winningUsers": 2,
      "settledAt": "2099-12-31 10:25:00"
    },
    "winners": [
      {
        "id": 735,
        "user_id": 635,
        "user_name": "Sample Name",
        "game_type": "kubera",
        "selected_position": "A",
        "number": "3",
        "count": 2,
        "amount": "26.00",
        "winning_amount": "200.00"
      },
      {
        "id": 736,
        "user_id": 636,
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
    "A": "8",
    "B": "6",
    "C": "0",
    "D": "1",
    "E": "0",
    "F": "5",
    "G": "5",
    "H": "5",
    "I": "2",
    "J": "7"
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
      "id": 155,
      "type": "result.declare.kubera",
      "status": "pending",
      "entity": {
        "type": "kubera_lotterygames",
        "id": "6581"
      },
      "payload": {
        "drawId": 6581,
        "numbers": {
          "A": "8",
          "B": "6",
          "C": "0",
          "D": "1",
          "E": "0",
          "F": "5",
          "G": "5",
          "H": "5",
          "I": "2",
          "J": "7"
        }
      },
      "reason": null,
      "requestedBy": {
        "type": "staff",
        "id": 227
      },
      "requestedAt": "2026-11-26 22:33:57",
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
    "requestId": "cf0fa4e5-c81c-4088-8543-14d6b0750316"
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
    "drawId": 6584,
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
      "settlementId": 375,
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
      "drawn": "A=5,B=7,C=6,D=9,E=4,F=1,G=2,H=5,I=0,J=2"
    },
    "requestId": "33530901-3763-4119-a735-7675b358b264"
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
    "drawId": 6584,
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
  "subCategoryId": 66,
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
    "id": 67,
    "subCategoryId": 66,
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
    "requestId": "efc04f00-7cbc-40e7-a775-14c7df8377b7"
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
    "id": 67,
    "subCategoryId": 66,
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
    "id": 68,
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
      "id": 2456,
      "subCategoryId": 6,
      "subCategoryName": "kerala lottery",
      "drawDate": "2026-11-26",
      "startTime": "00:00:00",
      "endTime": "00:10:00",
      "drawTime": "00:10:30",
      "resultDeclared": false,
      "ticketsSold": 0
    },
    {
      "id": 2454,
      "subCategoryId": 6,
      "subCategoryName": "kerala lottery",
      "drawDate": "2026-11-26",
      "startTime": "23:17:01",
      "endTime": "00:19:01",
      "drawTime": "00:20:01",
      "resultDeclared": false,
      "ticketsSold": 0
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1714,
    "totalPages": 86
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
  "subCategoryId": 66,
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
    "id": 2497,
    "subCategoryId": 66,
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
    "requestId": "9f2ead0f-756b-4451-b578-b02c26a8d74b"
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
    "id": 2497,
    "subCategoryId": 66,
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
    "id": 2496,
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
    "requestId": "d8726ff6-7230-4505-8927-00560eac14b5"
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
      "id": 6560,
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
      "id": 6561,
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
    "requestId": "98689e04-4560-4207-ae00-cbac6e329ed9"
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
    "id": 6585,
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
    "id": 6586,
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
      "holders": 1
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
    "id": 35,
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
    "requestId": "3350d79b-51e1-4fff-b683-c0ee572bbfc6"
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
    "id": 35,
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
    "requestId": "c110be20-f38a-499e-a9a6-ceb2dde98c8c"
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
    "id": 35,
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
    "requestId": "8006b981-03bc-4892-aeb3-5619c0a75199"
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
      "id": 227,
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
      "createdAt": "2026-11-26 22:33:53"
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
    "requestId": "218ec6ec-bdd8-46d0-8dea-f1b47e14d489"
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

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "type": "staff",
    "id": 229,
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
    "lastLoginAt": null,
    "createdAt": "2026-11-26 22:33:54"
  }
}
```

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
    "id": 227,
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
    "lastLoginAt": "2026-11-26 22:33:52",
    "createdAt": "2026-11-26 22:33:53"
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
      "id": 229,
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
      "lastLoginAt": "2026-11-26 22:34:04",
      "createdAt": "2026-11-26 22:33:54"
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
    "id": 90,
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
      "id": 3963,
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
      "createdAt": "2026-11-26 22:36:42"
    },
    {
      "id": 3962,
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
      "createdAt": "2026-11-26 22:36:42"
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
      "id": 138,
      "userId": 599,
      "customerName": "Sample Name",
      "payerName": "Sample Name",
      "amount": "300.00",
      "upiTransactionId": "98535345345mvdkment3",
      "accountId": 6,
      "hasProof": true,
      "status": "pending",
      "createdAt": "2026-11-25 16:56:31"
    },
    {
      "id": 137,
      "userId": 599,
      "customerName": "Sample Name",
      "payerName": "Sample Name",
      "amount": "300.00",
      "upiTransactionId": "QA1234567890",
      "accountId": 6,
      "hasProof": true,
      "status": "accepted",
      "createdAt": "2026-11-20 19:27:19"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 42,
    "totalPages": 3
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
    "id": 143,
    "userId": 640,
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
    "requestId": "2393f591-8413-4fd5-bbdf-9ed9832d68df"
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
      "id": 985,
      "reference": "TXN1A1F9422814000319CC05",
      "userId": 599,
      "customerName": "Sample Name",
      "amount": "100.00",
      "status": "Completed",
      "date": "2026-11-20 19:30:24"
    },
    {
      "id": 364,
      "reference": "TXN549665739",
      "userId": 13,
      "customerName": "Sample Name",
      "amount": "1930479.00",
      "status": "Completed",
      "date": "2026-10-22 13:44:20"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 9,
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
    "id": 1041,
    "userId": 640,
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
    "requestId": "3c3a54e3-2c46-483b-a799-6f468f581782"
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
    "requestId": "b9552e9c-b2df-4981-91ba-9abc50f22361"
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
    "requestId": "ea8c201c-79db-4ee8-bddc-974a1b0e7c26"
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
      "id": 629,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": 139,
      "agentName": "Sample Name",
      "agentReferralCode": "AFD6F78A",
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
    "id": 302,
    "subCategoryId": 7,
    "subCategoryName": "Dear lottery",
    "agentId": 140,
    "price1d": "13",
    "win1d": "100",
    "price2d": "13",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 632,
        "typeId": 8,
        "typeName": "3D Diamond",
        "label": "3d diamond",
        "ticketPrice": "70",
        "winAbc": "30000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 633,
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
        "id": 307,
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
    "createdAt": "2026-11-26 22:35:11"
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
    "requestId": "1b97d79d-2f76-4f01-b78d-8caa82cc7cc1"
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
      "id": 628,
      "typeId": 128,
      "ticketPrice": "75",
      "winAbc": "10000",
      "winBc": "400",
      "winC": "40"
    },
    {
      "id": 629,
      "typeId": 129,
      "ticketPrice": "40",
      "winAbc": "0",
      "winBc": "0",
      "winC": "0"
    }
  ],
  "tiers4d": [
    {
      "id": 305,
      "typeId": 130,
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
    "id": 300,
    "subCategoryId": 66,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 139,
    "price1d": "20",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 628,
        "typeId": 128,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "75",
        "winAbc": "10000",
        "winBc": "400",
        "winC": "40"
      },
      {
        "id": 629,
        "typeId": 129,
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
        "id": 305,
        "typeId": 130,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "200000",
        "winBcd": "2000",
        "winCd": "200",
        "winD": "20"
      }
    ],
    "createdAt": "2026-11-26 22:33:32"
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
    "requestId": "1fc675d7-ed2a-49cd-8a1a-4fd4ee8ebbb3"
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
      "id": 32,
      "subCategoryId": 2,
      "agentId": 140,
      "ticketName": "A-J",
      "price": "15.00",
      "winAmount": "150.00",
      "createdAt": "2026-11-26 22:35:15",
      "updatedAt": "2026-11-26 22:35:15"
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
    "id": 32,
    "subCategoryId": 2,
    "agentId": 140,
    "ticketName": "A-J",
    "price": "15.00",
    "winAmount": "160.00",
    "createdAt": "2026-11-26 22:35:15",
    "updatedAt": "2026-11-26 22:35:15"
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
    "requestId": "14409efd-b538-4d84-ba22-eafc34959a7d"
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
            "ruleId": 187,
            "priceSelectionId": 632,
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
        "id": 63,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-11-26 22:35:16"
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
"{\"success\":true,\"data\":{\"filter\":{\"kind\":\"digits\",\"from\":\"2000-01-01\",\"agentId\":12,\"to\":\"2026-11-26\"},\"lines\":[{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":154,\"ticketCommission\":\"308.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":51,\"ticketCommission\":\"102.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":22,\"ticketCommission\":\"220.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":30,\"ticketCommission\":\"600.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":30,\"ticketCommission\":\"60.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":5,\"ticketCommission\":\"50.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":33,\"ticketCommission\":\"165.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":27,\"ticketCommission\":\"540.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":6,\"ticketCommission\":\"30.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"180.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"360.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":125,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":130,\"ticketCommission\":\"390.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":350,\"ticketCommission\":\"700.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":470,\"ticketCommission\":\"940.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":450,\"ticketCommission\":\"900.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":2,\"ticketCommission\":\"10.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":87,\"ticketCommission\":\"870.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":2,\"ticketCommission\":\"6.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":58,\"ticketCommission\":\"116.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"125.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":5,\"ticketCommission\":\"15.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":28,\"ticketCommission\":\"56.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"250.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":75,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":250,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":185,\"ticketCommission\":\"370.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":160,\"ticketCommission\":\"320.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":135,\"ticketCommission\":\"270.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":15,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":50,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\""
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
        "id": 150,
        "agentId": 139,
        "agentName": "Sample Name",
        "date": "2026-11-26",
        "time": "22:33:37",
        "amount": "20.00"
      },
      {
        "id": 149,
        "agentId": 139,
        "agentName": "Sample Name",
        "date": "2026-11-26",
        "time": "22:33:37",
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
      "id": 1046,
      "transactionId": "A2TX646",
      "userId": 646,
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
  "status": "1",
  "message": "Successfully Logged in",
  "otp": "123456",
  "user_id": "12"
}
```

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Mobile number is required"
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
  "name": "Sample Name",
  "mobileNo": "9876543210",
  "referralCode": "MAH123"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Registered",
  "user_id": "638",
  "otp": "123456"
}
```

**Error example — HTTP 200**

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

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "No Digit Games found"
}
```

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

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Game ID is required"
}
```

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

**Error example — HTTP 200**

```json
{
  "status": false,
  "message": "No games Found!"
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

**Error example — HTTP 200**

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
  "id": "6"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Retrieved",
  "id": "1",
  "category": "1",
  "State Lottery timings list": [
    {
      "ticket_id": "1712",
      "timeId": "1712",
      "time": "15:10:00",
      "date": "30-10-2026",
      "drawnNo": "1712301020261510"
    },
    {
      "ticket_id": "1721",
      "timeId": "1721",
      "time": "15:10:00",
      "date": "31-10-2026",
      "drawnNo": "1721311020261510"
    }
  ]
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Game ID is required"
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
  "user_id": "643"
}
```

**Response — HTTP 200**

```json
{
  "status": 1,
  "message": "Success",
  "data": [
    {
      "categoryName": "3 Digit",
      "category_id": "1",
      "subcategory_id": "7",
      "subcategoryName": "Dear lottery",
      "ticket_id": "3",
      "game": {
        "id": "3",
        "category": "1",
        "sub_category": "7",
        "draw_date": "2025-11-17",
        "draw_time": "17:52:00",
        "start_time": "13:05:00",
        "end_time": "17:55:00",
        "created_at": "2025-11-17 13:01:52"
      }
    }
  ]
}
```

**Error example — HTTP 200**

```json
{
  "status": 0,
  "message": "User ID is required"
}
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
  "user_id": "643",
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

**Error example — HTTP 200**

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
  "user_id": "643",
  "ticket_id": "3"
}
```

**Response — HTTP 200**

```json
{
  "userId": "643",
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

**Error example — HTTP 200**

```json
{
  "userId": "643",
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
  "user_id": "643",
  "ticket_id": "3"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "userId": "643",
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
  "user_id": "643"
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
          "id": "738",
          "user_id": "643",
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
          "id": "739",
          "user_id": "643",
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

**Error example — HTTP 200**

```json
{
  "status": false,
  "message": "No tickets Found!"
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
  "user_id": "643"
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
          "id": "739",
          "user_id": "643",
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
          "id": "738",
          "user_id": "643",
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
  "user_id": "643"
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
          "id": "738",
          "user_id": "643",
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

**Error example — HTTP 200**

```json
{
  "status": false,
  "message": "No winnig tickets Found!"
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
  "user_id": "643"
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
  "date": "2025-11-17"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Results fetched successfully",
  "data": [
    {
      "name": "Sample Name",
      "time": "10:07:00",
      "date": "2025-11-17",
      "number": null
    },
    {
      "name": "Sample Name",
      "time": "12:07:00",
      "date": "2025-11-17",
      "number": null
    }
  ]
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 200**

```json
{
  "status": false,
  "message": "Date is required"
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

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Subcategory ID is required"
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

**Error example — HTTP 200**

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
  "user_id": "643"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Unread notifications retrieved successfully",
  "data": [
    {
      "id": "1084",
      "user_id": "643",
      "title": "Hello",
      "message": "First",
      "read_status": "0",
      "sent_date": "2026-11-01 10:00:00"
    },
    {
      "id": "1085",
      "user_id": "643",
      "title": "Again",
      "message": "Second",
      "read_status": "0",
      "sent_date": "2026-11-02 10:00:00"
    }
  ]
}
```

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "No  notifications found"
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
  "user_id": "643"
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

Request: `GET /chakra/admin/auth/markNotificationsasread?user_id=643`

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
  "user_id": "643",
  "message": "Help please"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Logged in"
}
```

**Error example — HTTP 200**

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
  "userId": 631,
  "drawnNo": "1722301020260800",
  "ticket_id": "1722",
  "total_amount": "121",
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
  "status": true,
  "message": "Ticket purchased successfully"
}
```

**Error example — HTTP 200**

```json
{
  "status": false,
  "message": "Invalid input"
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
  "userId": 631,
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

**Error example — HTTP 200**

```json
{
  "status": 0,
  "message": "Number must contain only digits"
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
  "userId": 631,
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

**Error example — HTTP 200**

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
  "user_id": "640"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Profile fetched successfully",
  "user_id": "640",
  "name": "Sample Name",
  "wallet": "1000.00",
  "profileImage": "http://localhost:4000/uploads/users/",
  "balance": "200.00",
  "totalWithdrawal": "0.00",
  "todayWithdrawal": "0.00"
}
```

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "User ID is required"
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
  "user_id": "640",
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

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "The filetype you are attempting to upload is not allowed."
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
  "user_id": "641"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully fetched transactions",
  "transaction_list": [
    {
      "id": "1040",
      "transaction_id": "TXN1A218D1E045000161D917",
      "transaction_type": "Withdrawal",
      "amount": "500.00",
      "date": "2026-11-26 22:35:37",
      "status": "Pending"
    }
  ]
}
```

**Error example — HTTP 200**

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
  "user_id": "640",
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

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Bank account already exists for this user"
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
  "user_id": "640",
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
  "user_id": "640"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Bank details fetched successfully",
  "data": {
    "name_in_book": "Sample Name",
    "account_no": "000011112222",
    "ifsc_code": "SBIN0001234",
    "upi_address": "sample@okaxis",
    "email_id": "user@example.com"
  }
}
```

**Error example — HTTP 200**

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
  "user_id": "640",
  "name": "Sample Name",
  "amount": "500",
  "transactionId": "Tca0afbad2bb440679b",
  "account_id": "6"
}
```

Files: `payment_proof` (image/png)

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Recharge verification in process"
}
```

**Error example — HTTP 200**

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
  "user_id": "641",
  "amount": "500"
}
```

**Response — HTTP 200**

```json
{
  "status": "success",
  "message": "Withdrawal request received",
  "transaction_id": "TXN1A218D1E045000161D917"
}
```

**Error example — HTTP 200**

```json
{
  "status": "error",
  "message": "User ID and amount are required"
}
```

---

## Legacy shop app: account

<a id="post-admin-auth-shop-login"></a>
### POST `/admin/auth/shop_login`

Shop sign-in with mobile + device id (`unique_id`); refused while not activated

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/shop_login` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "mobile": "9876543210",
  "unique_id": "p4dev1"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Login",
  "user_id": "35",
  "shop_name": "P4 Shop",
  "mobile": "9876543210",
  "unique_name": "ZQ9",
  "region_id": "57",
  "region_name": "P4 Test Region",
  "area_id": "34",
  "area_name": "P4 Area"
}
```

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Shop Not Activated Yet"
}
```

---

<a id="post-admin-auth-register-shop"></a>
### POST `/admin/auth/register_shop`

Register a shop (name, mobile, device id, region, area, 3-character code); waits for activation

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/register_shop` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "name": "Sample Name",
  "mobile": "9876543210",
  "unique_id": "p4dev1",
  "region_id": "57",
  "area_id": "34",
  "unique_name": "zq9"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Registered",
  "user_id": "35",
  "shop_name": "P4 Shop",
  "mobile": "9876543210",
  "unique_name": "ZQ9",
  "region_id": "57",
  "region_name": "P4 Test Region",
  "area_id": "34",
  "area_name": "P4 Area"
}
```

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Mobile Number Already Exists"
}
```

---

<a id="get-admin-auth-get-regions"></a>
### GET `/admin/auth/get_regions`

Active regions

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/admin/auth/get_regions` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Success",
  "data": [
    {
      "id": "29",
      "region_name": "Dindugal"
    },
    {
      "id": "57",
      "region_name": "P4 Test Region"
    }
  ]
}
```

---

<a id="post-admin-auth-get-areas"></a>
### POST `/admin/auth/get_areas`

Active areas of a region

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/get_areas` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "region_id": "57"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Success",
  "data": [
    {
      "id": "34",
      "area_name": "P4 Area"
    }
  ]
}
```

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Region ID is required",
  "data": []
}
```

---

<a id="post-admin-auth-check-shop-status"></a>
### POST `/admin/auth/check_shop_status`

Is the shop active (`status "0"` makes the app sign out)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/check_shop_status` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "35"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Shop Activated"
}
```

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Shop Not Activated Yet"
}
```

---

## Legacy shop app: catalogue

<a id="post-admin-auth-getdigitgames"></a>
### POST `/admin/auth/getDigitGames`

Digit draws on sale now, one per lottery

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/getDigitGames` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "35"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Retrieved",
  "digits_list": [
    {
      "ticket_id": "2500",
      "sub_category_id": "7",
      "category_name": "Dear lottery",
      "time": "12:55",
      "start_time": "08:00",
      "end_time": "13:05",
      "date": "06-01-2001",
      "region_id": "57"
    }
  ]
}
```

---

<a id="post-admin-auth-get-digitgame-details"></a>
### POST `/admin/auth/get_digitgame_details`

Prices and prizes of a digit draw (1D, 2D, 3D / 4D tiers)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/get_digitgame_details` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "id": "2499",
  "user_id": "35"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Retrieved",
  "game_details": [
    {
      "game_id": "2499",
      "sub_category_id": "7",
      "category_name": "Dear lottery",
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
    }
  ]
}
```

---

<a id="post-admin-auth-get-kubera-active-games"></a>
### POST `/admin/auth/get_kubera_active_games`

The Kubera draw on sale with price and prize

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/get_kubera_active_games` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "35"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Kubera games fetched successfully!",
  "data": [
    {
      "id": "6582",
      "category": "3",
      "sub_category": "2",
      "draw_date": "2001-01-05",
      "draw_time": "10:20:00",
      "start_time": "09:00:00",
      "end_time": "10:17:00",
      "created_at": "2001-01-04 00:00:00",
      "price_amount": "13",
      "win_amount": "100"
    }
  ]
}
```

**Error example — HTTP 200**

```json
{
  "status": false,
  "message": "No games Found!"
}
```

---

<a id="get-admin-auth-get-digits-sub-category"></a>
### GET `/admin/auth/get_digits_sub_category`

Digit lotteries (report tabs)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/admin/auth/get_digits_sub_category` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

```json
{
  "status": 1,
  "message": "Sub categories fetched successfully!",
  "sub_categories": [
    {
      "id": "6",
      "sub_category": "kerala lottery"
    },
    {
      "id": "7",
      "sub_category": "Dear lottery"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

## Legacy shop app: reports

<a id="post-admin-auth-get-digits-today-tickets"></a>
### POST `/admin/auth/get_digits_today_tickets`

Digit tickets of the shop today, by draw time

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/get_digits_today_tickets` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "35",
  "sub_category": "7"
}
```

**Response — HTTP 200**

```json
{
  "status": 1,
  "message": "Tickets fetched sucessfully",
  "user_id": "35",
  "draw_date": "05-01-2001",
  "sub_category": "Dear lottery",
  "total_count": 4,
  "total_amount": 109,
  "total_winning": 1200,
  "tickets": {
    "08:00 AM - 01:05 PM": [
      {
        "game_id": "2499",
        "start_time": "08:00 AM",
        "end_time": "01:05 PM",
        "selected_position": "A",
        "number": "5",
        "3d_id": null,
        "4d_id": null,
        "total_count": "2",
        "total_amount": "26.00",
        "total_winning": "200.00"
      },
      {
        "game_id": "2499",
        "start_time": "08:00 AM",
        "end_time": "01:05 PM",
        "selected_position": "AB",
        "number": "12",
        "3d_id": null,
        "4d_id": null,
        "total_count": "1",
        "total_amount": "13.00",
        "total_winning": "0.00"
      }
    ]
  }
}
```

_Lists shortened to 2 entries._

---

<a id="post-admin-auth-get-kubera-today-tickets"></a>
### POST `/admin/auth/get_kubera_today_tickets`

Kubera tickets of the shop today, with Won / Lost / Pending

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/get_kubera_today_tickets` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "35"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Kubera tickets fetched successfully!",
  "results": [
    {
      "date": "05-01-2001",
      "total_count": 5,
      "total_amount": 65,
      "total_winning": 100,
      "tickets": {
        "09:00 AM - 10:17 AM": [
          {
            "date": "05-01-2001",
            "game_start_time": "09:00 AM",
            "game_end_time": "10:17 AM",
            "selected_position": "A",
            "number": "3",
            "total_count": "4",
            "total_amount": "52.00",
            "total_winning": "0.00",
            "status": "Lost"
          },
          {
            "date": "05-01-2001",
            "game_start_time": "09:00 AM",
            "game_end_time": "10:17 AM",
            "selected_position": "B",
            "number": "7",
            "total_count": "1",
            "total_amount": "13.00",
            "total_winning": "100.00",
            "status": "Won"
          }
        ]
      }
    }
  ]
}
```

---

<a id="post-admin-auth-get-shop-account-report"></a>
### POST `/admin/auth/get_shop_account_report`

Sales, winnings and balance per day and draw (digits and Kubera)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/get_shop_account_report` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "35",
  "from_date": "2001-01-05",
  "to_date": "2001-01-05"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Shop account report fetched successfully",
  "data": [
    {
      "date": "2001-01-05",
      "games": [
        {
          "category_name": "Dear lottery",
          "sub_category": "7",
          "draw_time": "01:05 PM",
          "sales": "109.00",
          "winning": "1200.00",
          "balance": "-1091.00"
        },
        {
          "category_name": "Kubera Win Win",
          "sub_category": "2",
          "draw_time": "10:20 AM",
          "sales": "65.00",
          "winning": "100.00",
          "balance": "-35.00"
        }
      ],
      "total_sales": "174.00",
      "total_winning": "1300.00",
      "balance": "-1126.00"
    }
  ],
  "overall_total": {
    "sales": "174.00",
    "winning": "1300.00",
    "balance": "-1126.00"
  }
}
```

**Error example — HTTP 200**

```json
{
  "status": false,
  "message": "From date cannot be greater than To date"
}
```

---

<a id="post-admin-auth-get-draw-results-by-date"></a>
### POST `/admin/auth/get_draw_results_by_date`

Digit results of a date

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/get_draw_results_by_date` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "date": "2001-01-05"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Results fetched successfully",
  "data": [
    {
      "name": "Sample Name",
      "time": "13:05:00",
      "date": "2001-01-05",
      "number": "4512"
    }
  ]
}
```

---

<a id="post-admin-auth-get-draw-results-kubera-by-date"></a>
### POST `/admin/auth/get_draw_results_kubera_by_date`

Kubera results of a date

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/get_draw_results_kubera_by_date` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "date": "2001-01-05"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Kubera Results fetched successfully",
  "data": [
    {
      "name": "Sample Name",
      "time": "10:20:00",
      "date": "2001-01-05",
      "id": "145",
      "game_name": "6582",
      "draw_date": "2001-01-05",
      "winning_numbers_a": "7",
      "winning_numbers_b": "7",
      "winning_numbers_c": "8",
      "winning_numbers_d": "6",
      "winning_numbers_e": "7",
      "winning_numbers_f": "2",
      "winning_numbers_g": "2",
      "winning_numbers_h": "4",
      "winning_numbers_i": "9",
      "winning_numbers_j": "5"
    }
  ]
}
```

---

## Legacy shop app: sales

<a id="post-admin-auth-generate-bill-no"></a>
### POST `/admin/auth/generate_bill_no`

Take the next digit bill number (unique, reserved for this shop)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/generate_bill_no` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "35"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Bill no fetched successfully!",
  "bill_no": "010105ZQ90001"
}
```

**Error example — HTTP 200**

```json
{
  "status": "0",
  "message": "Shop Not Activated Yet"
}
```

---

<a id="post-admin-auth-generate-bill-no-kubera"></a>
### POST `/admin/auth/generate_bill_no_kubera`

Take the next Kubera bill number

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/generate_bill_no_kubera` |
| Auth | None |
| Headers | `Content-Type: application/x-www-form-urlencoded` (multipart also accepted) |

**Request body** (form fields)

Example fields:

```json
{
  "user_id": "35"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Bill no fetched successfully!",
  "bill_no": "010105ZQ90001"
}
```

---

<a id="post-admin-auth-add-digit-bulk-tickets"></a>
### POST `/admin/auth/add_digit_bulk_tickets`

Sell a digit bill: server prices, reserved bill number, open draw, active shop (JSON)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/add_digit_bulk_tickets` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

Example:

```json
{
  "userId": 35,
  "game_id": 2499,
  "bill_no": "010105ZQ90007",
  "created_at": "1999-01-01 00:00:00",
  "tickets": {
    "1D": [
      {
        "number": "5",
        "position": "A",
        "count": 2,
        "amount": 13,
        "id_3d_4d": null
      }
    ],
    "2D": [
      {
        "number": "12",
        "position": "AB",
        "count": 1,
        "amount": 13,
        "id_3d_4d": null
      }
    ],
    "3D": [
      {
        "number": "312",
        "position": "ABC",
        "count": 1,
        "amount": 70,
        "id_3d_4d": 9
      }
    ],
    "4D": null
  }
}
```

**Response — HTTP 200**

```json
{
  "status": 1,
  "message": "Tickets Purchased Successfully",
  "total_tickets": 4,
  "grand_total": 109
}
```

**Error example — HTTP 200**

```json
{
  "status": 0,
  "message": "Ticket price is ₹13.00; refresh the game and try again"
}
```

---

<a id="post-admin-auth-add-kubera-bulk-tickets"></a>
### POST `/admin/auth/add_kubera_bulk_tickets`

Sell a Kubera bill (JSON)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/add_kubera_bulk_tickets` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

Example:

```json
{
  "userId": 35,
  "game_id": 6582,
  "bill_no": "010105ZQ90002",
  "created_at": "2001-01-05 09:45:00",
  "tickets": [
    {
      "selected_position": "A",
      "number": "3",
      "count": 4,
      "amount": 13
    },
    {
      "selected_position": "B",
      "number": "7",
      "count": 1,
      "amount": 13
    }
  ]
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Tickets purchased successfully!",
  "total_tickets": 5,
  "grand_total": 65
}
```

**Error example — HTTP 200**

```json
{
  "status": false,
  "message": "The game has ended / closed"
}
```

---

<a id="post-admin-auth-add-digit-tickets"></a>
### POST `/admin/auth/add_digit_tickets`

Single digit sale: not used by the app; answers "use the bulk endpoint"

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/add_digit_tickets` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

Example:

```json
{
  "userId": 35
}
```

**Response — HTTP 200**

```json
{
  "status": 0,
  "message": "Use add_digit_bulk_tickets with a bill number"
}
```

**Error example — HTTP 200**

```json
{
  "status": 0,
  "message": "Use add_digit_bulk_tickets with a bill number"
}
```

---

<a id="post-admin-auth-add-kubera-tickets"></a>
### POST `/admin/auth/add_kubera_tickets`

Single Kubera sale: not used by the app; answers "use the bulk endpoint"

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/admin/auth/add_kubera_tickets` |
| Auth | None |
| Headers | `Content-Type: application/json` |

**Request body** (JSON)

Example:

```json
{
  "userId": 35
}
```

**Response — HTTP 200**

```json
{
  "status": false,
  "message": "Use add_kubera_bulk_tickets with a bill number"
}
```

**Error example — HTTP 200**

```json
{
  "status": false,
  "message": "Use add_kubera_bulk_tickets with a bill number"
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
  "uptimeSeconds": 9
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
    "latencyMs": 26.6051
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
process_cpu_user_seconds_total{app="chakra-api",instance="0"} 2.437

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

