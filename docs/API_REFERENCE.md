# API reference — Chakrayudha Lottery (Node.js backend)

Generated 2026-12-05 by `npm run docs:api` from the code (OpenAPI), the legacy route list and **real request/response examples recorded while the test suite runs**. Personal data in the examples is replaced by placeholders. Do not edit by hand — regenerate. Postman: `postman/chakra-api.postman_collection.json` (+ `postman/chakra-local.postman_environment.json`).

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
  - [`GET /api/v1/digit-games`](#get-api-v1-digit-games) — Customer active draws or agent booking-open draws, with caller prices
  - [`GET /api/v1/digit-games/:subCategoryId/draws`](#get-api-v1-digit-games-subcategoryid-draws) — Draw timings offered for booking in a sub-category
  - [`GET /api/v1/kubera-games/active`](#get-api-v1-kubera-games-active) — Next Kubera draw open for booking (null when none)
  - [`GET /api/v1/state-lotteries`](#get-api-v1-state-lotteries) — State lotteries with upcoming draws (product currently dormant)
  - [`GET /api/v1/state-lotteries/:subCategoryId/draws`](#get-api-v1-state-lotteries-subcategoryid-draws) — Upcoming state lottery draws of a sub-category
- **Content**
  - [`GET /api/v1/banners`](#get-api-v1-banners) — Banners active today
  - [`GET /api/v1/content/:page`](#get-api-v1-content-page) — Policy page as HTML (terms, privacy, legal)
- **Data visibility**
  - [`GET /api/v1/admin/data-visibility`](#get-api-v1-admin-data-visibility) — Whether the super admin has hidden the panel data, and whether I can change it (super admin only)
  - [`PUT /api/v1/admin/data-visibility`](#put-api-v1-admin-data-visibility) — Super admin only: hide all panel data from every other admin-panel user and every agent (HTTP 423 DATA_HIDDEN), or show it again
  - [`GET /api/v1/agent/data-visibility`](#get-api-v1-agent-data-visibility) — Whether the super admin has hidden the panel data (agents see a notice instead of their screens)
- **Me**
  - [`GET /api/v1/me`](#get-api-v1-me) — My profile and balances
  - [`PATCH /api/v1/me`](#patch-api-v1-me) — Update my name and profile picture (multipart: name, profileImage?)
  - [`GET /api/v1/me/transactions`](#get-api-v1-me-transactions) — My transactions
  - [`GET /api/v1/me/bank-account`](#get-api-v1-me-bank-account) — My payout bank account
  - [`PUT /api/v1/me/bank-account`](#put-api-v1-me-bank-account) — Create or update my payout bank account
  - [`GET /api/v1/me/tickets/digits`](#get-api-v1-me-tickets-digits) — My digit tickets, one entry per draw
  - [`GET /api/v1/me/tickets/digits/:drawId`](#get-api-v1-me-tickets-digits-drawid) — My lines and winnings, with ticket summary and prior result in the final 10 minutes before a draw
  - [`GET /api/v1/me/tickets/kubera`](#get-api-v1-me-tickets-kubera) — My Kubera lines with status (scope: all, today, winning)
  - [`GET /api/v1/me/notifications`](#get-api-v1-me-notifications) — My unread notifications
  - [`GET /api/v1/me/notifications/unread-count`](#get-api-v1-me-notifications-unread-count) — Number of unread notifications
  - [`POST /api/v1/me/notifications/read-all`](#post-api-v1-me-notifications-read-all) — Mark all my notifications as read
  - [`POST /api/v1/me/support-requests`](#post-api-v1-me-support-requests) — Send a message to support
- **Orders**
  - [`POST /api/v1/orders/digits`](#post-api-v1-orders-digits) — Buy digit tickets (1D/2D/3D/4D) for one draw
  - [`POST /api/v1/orders/kubera`](#post-api-v1-orders-kubera) — Buy Kubera tickets (one or more positions, atomic)
  - [`POST /api/v1/agent/sales/digits`](#post-api-v1-agent-sales-digits) — Sell digit tickets for an assigned customer
  - [`POST /api/v1/agent/sales/kubera`](#post-api-v1-agent-sales-kubera) — Sell Kubera tickets for an assigned customer
- **Payback**
  - [`GET /api/v1/admin/payback/target`](#get-api-v1-admin-payback-target) — Payback target per game (percent of sales) and the 70/30 or 60/40 setting
  - [`PUT /api/v1/admin/payback/target`](#put-api-v1-admin-payback-target) — Choose the payback setting: 70 (70/30) or 60 (60/40) of sales paid back by the prize tables; null = the .env value. Results are never chosen from it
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
  - [`GET /api/v1/admin/shop-regions`](#get-api-v1-admin-shop-regions) — Shop regions with their number of areas and shops (public)
  - [`POST /api/v1/admin/shop-regions`](#post-api-v1-admin-shop-regions) — Add a region
  - [`GET /api/v1/admin/shop-regions/:id`](#get-api-v1-admin-shop-regions-id) — Shop region with area and shop counts (public)
  - [`PUT /api/v1/admin/shop-regions/:id`](#put-api-v1-admin-shop-regions-id) — Rename or (de)activate a region
  - [`DELETE /api/v1/admin/shop-regions/:id`](#delete-api-v1-admin-shop-regions-id) — Delete an unused region
  - [`GET /api/v1/admin/shop-areas`](#get-api-v1-admin-shop-areas) — Areas (of one region; public)
  - [`POST /api/v1/admin/shop-areas`](#post-api-v1-admin-shop-areas) — Add an area
  - [`GET /api/v1/admin/shop-areas/:id`](#get-api-v1-admin-shop-areas-id) — Shop area details (public)
  - [`PUT /api/v1/admin/shop-areas/:id`](#put-api-v1-admin-shop-areas-id) — Edit an area
  - [`DELETE /api/v1/admin/shop-areas/:id`](#delete-api-v1-admin-shop-areas-id) — Delete an unused area
  - [`GET /api/v1/admin/shops`](#get-api-v1-admin-shops) — Shops with region, area and status
  - [`POST /api/v1/admin/shops`](#post-api-v1-admin-shops) — Register a shop (optionally active at once)
  - [`GET /api/v1/admin/shop-agents`](#get-api-v1-admin-shop-agents) — Agents available for shop assignment
  - [`PATCH /api/v1/admin/shops/:id`](#patch-api-v1-admin-shops-id) — Edit a shop: name, region and area, activate / deactivate, new device id
  - [`PATCH /api/v1/admin/shops/:id/agent`](#patch-api-v1-admin-shops-id-agent) — Assign one shop to an agent, or unassign it
  - [`GET /api/v1/admin/shop-price-overrides`](#get-api-v1-admin-shop-price-overrides) — Shop, area and region ticket price overrides
  - [`PUT /api/v1/admin/shop-price-overrides`](#put-api-v1-admin-shop-price-overrides) — Create or update a location-specific shop ticket price
  - [`DELETE /api/v1/admin/shop-price-overrides/:id`](#delete-api-v1-admin-shop-price-overrides-id) — Delete a location-specific shop ticket price
  - [`GET /api/v1/admin/shop-reports/summary`](#get-api-v1-admin-shop-reports-summary) — What shops sold: bills, tickets, sales, winnings and balance owed, per shop, area, region, draw, day or game type / tier (CSV)
  - [`GET /api/v1/admin/shop-reports/tickets`](#get-api-v1-admin-shop-reports-tickets) — Shop ticket lines with bill, draw, number, count, amount and result (CSV)
  - [`GET /api/v1/admin/shop-reports/bills`](#get-api-v1-admin-shop-reports-bills) — Bill numbers handed out and sold, with totals (CSV)
- **Wallet**
  - [`GET /api/v1/payment-accounts/current`](#get-api-v1-payment-accounts-current) — Enabled UPI account below its daily cap, preferring the current time slot
  - [`GET /api/v1/me/deposits`](#get-api-v1-me-deposits) — My deposit requests
  - [`POST /api/v1/me/deposits`](#post-api-v1-me-deposits) — Submit a deposit (UPI payment proof, multipart)
  - [`GET /api/v1/me/withdrawals`](#get-api-v1-me-withdrawals) — My withdrawal requests
  - [`POST /api/v1/me/withdrawals`](#post-api-v1-me-withdrawals) — Request a withdrawal (Idempotency-Key header required)
  - [`GET /api/v1/me/history`](#get-api-v1-me-history) — My account history: approval, deposits and withdrawals with who decided, and every transaction (newest first)
- **Admin: account approvals**
  - [`GET /api/v1/admin/account-approvals`](#get-api-v1-admin-account-approvals) — Shop accounts with their approval state, who activated them and when (pending first)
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
  - [`PATCH /api/v1/admin/payment-accounts/:id/enabled`](#patch-api-v1-admin-payment-accounts-id-enabled) — Enable or disable a deposit account (super admin only)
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
  - [`GET /api/v1/admin/draws/:drawId/bidding`](#get-api-v1-admin-draws-drawid-bidding) — Tickets sold per number/position/tier (customer + shop tickets), with the hold, held and extra per number (holds only on Kerala and Dear; no hold on a position = no extra)
  - [`GET /api/v1/admin/draws/:drawId/bidding.csv`](#get-api-v1-admin-draws-drawid-bidding-csv) — Bidding report as CSV
  - [`PUT /api/v1/admin/draws/:drawId/holds`](#put-api-v1-admin-draws-drawid-holds) — Set this draw’s hold per number for a position/tier (0 removes it; no limit, can be set before sales)
  - [`GET /api/v1/admin/draws/:drawId/extra-tickets`](#get-api-v1-admin-draws-drawid-extra-tickets) — Tickets sold beyond the hold, per number, position and tier (PHP Extra Tickets)
  - [`GET /api/v1/admin/draws/:drawId/extra-tickets.csv`](#get-api-v1-admin-draws-drawid-extra-tickets-csv) — Extra tickets as the PHP CSV (extra_tickets_<date>_<time>.csv)
  - [`GET /api/v1/admin/draws/:drawId/check-winning`](#get-api-v1-admin-draws-drawid-check-winning) — What the draw would pay if this 4-digit number won, per game/tier, split into held and extra (PHP Check Winning)
  - [`GET /api/v1/admin/hold-tickets`](#get-api-v1-admin-hold-tickets) — Hold Tickets screen: lotteries that use holds, recent draws, and per draw the held tickets per number, position and tier (no date needed: opens on the current draw)
  - [`GET /api/v1/admin/draws/:drawId/hold-tickets.csv`](#get-api-v1-admin-draws-drawid-hold-tickets-csv) — Held tickets as the PHP CSV (hold_tickets_<date>_<time>.csv)
  - [`GET /api/v1/admin/kubera-draws/:drawId/bidding`](#get-api-v1-admin-kubera-draws-drawid-bidding) — Kubera tickets sold per position and number
  - [`GET /api/v1/admin/reports/kubera-activity`](#get-api-v1-admin-reports-kubera-activity) — Kubera buying and selling together: customer app purchases and shop counter sales, with dates, filters, totals per side and CSV
- **Admin: result notifications**
  - [`GET /api/v1/admin/notifications/status`](#get-api-v1-admin-notifications-status) — Whether e-mail and WhatsApp are configured (never the secrets) and which groups receive results
  - [`PUT /api/v1/admin/notifications/groups`](#put-api-v1-admin-notifications-groups) — Which groups receive published results: owner, agent, shop, customer
  - [`GET /api/v1/admin/notifications/recipients`](#get-api-v1-admin-notifications-recipients) — The owner list (e-mail and WhatsApp)
  - [`POST /api/v1/admin/notifications/recipients`](#post-api-v1-admin-notifications-recipients) — Add to the owner list
  - [`DELETE /api/v1/admin/notifications/recipients/:id`](#delete-api-v1-admin-notifications-recipients-id) — Remove from the owner list
  - [`GET /api/v1/admin/notifications/sends`](#get-api-v1-admin-notifications-sends) — Messages sent for results, with status (sent, failed, skipped, queued), error and counts
  - [`POST /api/v1/admin/notifications/send`](#post-api-v1-admin-notifications-send) — Send a published result now (only to recipients who have not received it)
  - [`POST /api/v1/admin/notifications/sends/:id/retry`](#post-api-v1-admin-notifications-sends-id-retry) — Send a failed or skipped message again
  - [`GET /api/v1/me/notifications/whatsapp`](#get-api-v1-me-notifications-whatsapp) — Whether I receive results on WhatsApp
  - [`PUT /api/v1/me/notifications/whatsapp`](#put-api-v1-me-notifications-whatsapp) — Agree (or stop) to receive published results on WhatsApp at my mobile number
- **Admin: result sources**
  - [`GET /api/v1/admin/result-sources`](#get-api-v1-admin-result-sources) — Every lottery with its result source (official / random)
  - [`PUT /api/v1/admin/result-sources/:kind/:subCategoryId`](#put-api-v1-admin-result-sources-kind-subcategoryid) — Set where a lottery’s result comes from (super admin)
  - [`GET /api/v1/admin/draws/:drawId/result/source`](#get-api-v1-admin-draws-drawid-result-source) — Result source of a digit draw and its recorded draw
  - [`GET /api/v1/admin/kubera-draws/:drawId/result/source`](#get-api-v1-admin-kubera-draws-drawid-result-source) — Result source of a Kubera draw and its recorded draw
  - [`POST /api/v1/admin/draws/:drawId/result/random-draw`](#post-api-v1-admin-draws-drawid-result-random-draw) — Draw the random number of a house-game digit draw (once; recorded)
  - [`POST /api/v1/admin/kubera-draws/:drawId/result/random-draw`](#post-api-v1-admin-kubera-draws-drawid-result-random-draw) — Draw the random Kubera numbers of a draw (once; recorded)
- **Admin: results**
  - [`POST /api/v1/admin/draws/:drawId/result/check`](#post-api-v1-admin-draws-drawid-result-check) — Pre-check a digit result before publishing: runs every rule and shows the payout to customers and shops; returns the checkId the publish needs (valid 10 minutes, once)
  - [`POST /api/v1/admin/kubera-draws/:drawId/result/check`](#post-api-v1-admin-kubera-draws-drawid-result-check) — Pre-check a Kubera result before publishing: runs every rule and shows the payout to customers and shops; returns the checkId the publish needs (valid 10 minutes, once)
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
  - [`GET /api/v1/admin/customers/:id/history`](#get-api-v1-admin-customers-id-history) — A customer's account history: approval, deposits and withdrawals with who decided, and every transaction
  - [`GET /api/v1/admin/deposits`](#get-api-v1-admin-deposits) — Deposit requests
  - [`PUT /api/v1/admin/deposits/:id`](#put-api-v1-admin-deposits-id) — Accept (credits the stored amount) or reject a pending deposit
  - [`PATCH /api/v1/admin/deposits/:id/expiry`](#patch-api-v1-admin-deposits-id-expiry) — Extend or override a pending deposit expiry (super admin only)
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
  - [`GET /api/v1/agent/shops`](#get-api-v1-agent-shops) — Shops assigned to me, with region, area and activity
  - [`GET /api/v1/agent/shop-reports/summary`](#get-api-v1-agent-shop-reports-summary) — Sales, winnings and balance for my assigned shops or one selected shop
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
    "userId": 1007,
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
    "requestId": "073addaa-20af-49f8-bf37-2b1feaad2477"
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
    "requestId": "c9141b28-e64b-4f05-87bc-ceafa1953f57"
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
      "id": 1002,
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
    "requestId": "f6bb110d-313b-47ce-a6ff-db358826dd2f"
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
      "id": 218,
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
    "requestId": "738f4eee-3f37-4a6c-a12f-2f165ed6a47e"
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
    "requestId": "50a2c974-fe89-41b4-bd2e-fc13cb23d59a"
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
    "code": "ACCOUNT_INACTIVE",
    "message": "Account is not active",
    "requestId": "89c97156-7154-431d-ac0a-6df71a863dce"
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
    "id": 348,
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
    "requestId": "a3325669-7335-4d8e-9709-a6b3555753b2"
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

Customer: active digit draw per sub-category. Agent: every digit draw still open for booking, with caller-specific prices.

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
    "requestId": "e75e297f-9f98-4290-926d-1d4ccc658633"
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
    "requestId": "9f86a215-98e0-4568-82cf-0d2dba610f2b"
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
      "drawId": 3060,
      "drawDate": "2026-12-05",
      "drawTime": "11:20:00"
    },
    {
      "drawId": 3040,
      "drawDate": "2026-12-05",
      "drawTime": "15:10:00"
    }
  ]
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 404**

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Unknown state lottery",
    "requestId": "f978d51f-a9e9-4dc9-b49b-70b19d913a5a"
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
      "id": 4,
      "title": "Ticket",
      "imageUrl": "https://chakrayudha.in/uploads/banners/1795929418_seo.webp",
      "description": "Money maker"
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
    "requestId": "4ebd341a-820a-4173-a3e6-4977628ae68d"
  }
}
```

---

## Data visibility

<a id="get-api-v1-admin-data-visibility"></a>
### GET `/api/v1/admin/data-visibility`

Whether the super admin has hidden the panel data, and whether I can change it (super admin only)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/data-visibility` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) — any admin-panel user (own data; approvers see all) |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "hidden": false,
    "canChange": true,
    "updatedAt": null
  }
}
```

---

<a id="put-api-v1-admin-data-visibility"></a>
### PUT `/api/v1/admin/data-visibility`

Super admin only: hide all panel data from every other admin-panel user and every agent (HTTP 423 DATA_HIDDEN), or show it again

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/data-visibility` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) — any admin-panel user (own data; approvers see all) |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `hidden` | boolean | yes | true = hide data from everyone except the super admin; false = show it again |

Example:

```json
{
  "hidden": true
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "hidden": true,
    "canChange": true,
    "updatedAt": "2026-12-05 07:46:31"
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
        "path": "hidden",
        "message": "Invalid input: expected boolean, received string"
      }
    ],
    "requestId": "518dab75-e887-405a-9d86-f6cdde1bc26e"
  }
}
```

---

<a id="get-api-v1-agent-data-visibility"></a>
### GET `/api/v1/agent/data-visibility`

Whether the super admin has hidden the panel data (agents see a notice instead of their screens)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/data-visibility` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "hidden": true,
    "canChange": false,
    "updatedAt": "2026-12-05 07:46:31"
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
    "id": 1004,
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
    "requestId": "7dad97cc-8874-404e-ac19-85559d3dcbfb"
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
      "id": 1401,
      "reference": "TXN1A243FD3A2E00010534BB",
      "type": "Withdrawal",
      "amount": "500.00",
      "status": "Failed",
      "date": "2026-12-05 07:46:38"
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
    "requestId": "4826cadd-eb1b-4490-9213-fd1f7596ba04"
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

My lines and winnings, with ticket summary and prior result in the final 10 minutes before a draw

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
    "preDraw": null,
    "lines": [
      {
        "id": 5734,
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
        "id": 5735,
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
    "requestId": "b55d240b-c2fa-438a-86a5-f31dfc9301ec"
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
      "id": 1063,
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
      "id": 1062,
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
      "id": 1637,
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
    "id": 171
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
    "transactionId": "TXN1A243FC522E00076F7BD9",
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
    "requestId": "80eaac3a-0ee9-42a3-839e-fa2aaa0e7172"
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
    "transactionId": "TXN1A243FC5BFE0009D494B9",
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
    "requestId": "76deb57a-b6db-4968-8543-306cd6c8fd8b"
  }
}
```

---

<a id="post-api-v1-agent-sales-digits"></a>
### POST `/api/v1/agent/sales/digits`

Sell digit tickets for an assigned customer; the customer's wallet is charged and the ticket is stored under that customer.

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/agent/sales/digits` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json`<br>`Idempotency-Key: <unique-key>` (required) |

**Request body** (JSON): same fields as [`POST /api/v1/orders/digits`](#post-api-v1-orders-digits), plus `userId` (integer, required) for a customer assigned to the signed-in agent.

The server prices with the agent's applicable price table, validates the customer assignment and booking window, and applies the customer's wallet balance. A retry with the same idempotency key and body replays the original receipt.

<a id="post-api-v1-agent-sales-kubera"></a>
### POST `/api/v1/agent/sales/kubera`

Sell Kubera tickets for an assigned customer; the customer's wallet is charged and the ticket is stored under that customer.

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/agent/sales/kubera` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json`<br>`Idempotency-Key: <unique-key>` (required) |

**Request body** (JSON): same fields as [`POST /api/v1/orders/kubera`](#post-api-v1-orders-kubera), plus `userId` (integer, required) for a customer assigned to the signed-in agent.

---

## Payback

<a id="get-api-v1-admin-payback-target"></a>
### GET `/api/v1/admin/payback/target`

Payback target per game (percent of sales) and the 70/30 or 60/40 setting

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
    },
    "setting": {
      "targetPercent": 70,
      "split": "70/30",
      "options": [
        {
          "targetPercent": 70,
          "split": "70/30"
        },
        {
          "targetPercent": 60,
          "split": "60/40"
        }
      ],
      "source": "panel",
      "updatedAt": "2026-12-03 20:45:15",
      "updatedBy": {
        "type": "admin",
        "id": "1"
      }
    }
  }
}
```

---

<a id="put-api-v1-admin-payback-target"></a>
### PUT `/api/v1/admin/payback/target`

Choose the payback setting: 70 (70/30) or 60 (60/40) of sales paid back by the prize tables; null = the .env value. Results are never chosen from it

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/payback/target` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `catalogue.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `targetPercent` | enum \| enum | yes | one of `70`; 70 = 70/30, 60 = 60/40, null = back to PAYBACK_TARGET_PERCENT |

Example:

```json
{
  "targetPercent": 60
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "targets": {
      "1D": 60,
      "2D": 60,
      "3D": 60,
      "4D": 60,
      "KUBERA": 60
    },
    "setting": {
      "targetPercent": 60,
      "split": "60/40",
      "options": [
        {
          "targetPercent": 70,
          "split": "70/30"
        },
        {
          "targetPercent": 60,
          "split": "60/40"
        }
      ],
      "source": "panel",
      "updatedAt": "2026-12-05 07:46:21",
      "updatedBy": {
        "type": "admin",
        "id": "1"
      }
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
        "path": "targetPercent",
        "message": "Invalid input"
      }
    ],
    "requestId": "6035aebe-261a-410d-96f1-8cf081d74bff"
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

**Error example — HTTP 423**

```json
{
  "success": false,
  "error": {
    "code": "DATA_HIDDEN",
    "message": "Data is hidden by the super admin",
    "requestId": "e19d5b0b-e446-40fe-be89-de4de8046a1f"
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

Request: `GET /api/v1/admin/payback/actual?from=2001-01-05&to=2001-01-05&group=agent`

```json
{
  "success": true,
  "data": {
    "from": "2001-01-05",
    "to": "2001-01-05",
    "group": "agent",
    "target": 70,
    "totals": {
      "tickets": 9,
      "sales": "174.00",
      "winnings": "1200.00",
      "commission": "0.00",
      "profit": "-1026.00",
      "paybackPercent": 689.7,
      "commissionPercent": 0,
      "marginPercent": -589.7,
      "target": 70,
      "aboveTarget": true
    },
    "pendingSales": "0.00",
    "rows": [
      {
        "key": "shops",
        "label": "Shops (counter sales)",
        "tickets": 9,
        "sales": "174.00",
        "winnings": "1200.00",
        "commission": "0.00",
        "profit": "-1026.00",
        "paybackPercent": 689.7,
        "commissionPercent": 0,
        "marginPercent": -589.7,
        "target": 70,
        "aboveTarget": true
      }
    ]
  }
}
```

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
    "requestId": "c23ddcfc-0b15-4687-8dfc-92d15c740398"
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
    "requestId": "1cd4ad1a-64b0-487a-95b5-79cc90255eee"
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
      "drawId": 2539,
      "drawDate": "2026-11-29",
      "drawTime": "00:05:00",
      "winningNumber": "2224"
    },
    {
      "drawId": 2540,
      "drawDate": "2026-11-28",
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
      "id": 135,
      "shopName": "P4 Shop",
      "mobile": "9876543210",
      "uniqueName": "ZQ9",
      "regionId": 135,
      "regionName": "P4 Test Region",
      "areaId": 96,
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
    "id": 135,
    "shopName": "P4 Shop",
    "mobile": "9876543210",
    "uniqueName": "ZQ9",
    "regionId": 135,
    "regionName": "P4 Test Region",
    "areaId": 96,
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
    "requestId": "ac5fb1b6-d638-4ded-a258-44bdf6fe364e"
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
        "drawId": 3111,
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
      "drawId": 7760,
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
    "drawId": 3111,
    "lottery": "Dear lottery",
    "oneD": {
      "ticketPrice": "13.00",
      "winAmount": "100"
    },
    "twoD": {
      "ticketPrice": "13.00",
      "winAmount": "1000"
    },
    "threeD": [
      {
        "priceId": 9,
        "name": "Sample Name",
        "ticketPrice": "70.00",
        "winAmounts": {
          "C": "100",
          "BC": "1000",
          "ABC": "30000"
        }
      },
      {
        "priceId": 10,
        "name": "Sample Name",
        "ticketPrice": "35.00",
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
        "ticketPrice": "25.00",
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
    "billNo": "261205ZQ90001"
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
    "requestId": "e90def57-5652-45c1-990d-a80c2d561e06"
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
  "drawId": 3111,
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
    "drawId": 3111,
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
  "drawId": 7760,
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
    "drawId": 7760,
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
      "drawId": 3111,
      "drawDate": "2001-01-06",
      "startTime": "08:00:00",
      "drawTime": "13:05:00",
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
            "drawTime": "13:05:00",
            "sales": "109.00",
            "winning": "1200.00",
            "balance": "-1091.00"
          },
          {
            "game": "kubera",
            "categoryName": "Kubera Win Win",
            "subCategory": "2",
            "drawTime": "10:20:00",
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

Shop regions with their number of areas and shops (public)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-regions` |
| Auth | None |
| Headers | — |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 85,
      "name": "Sample Name",
      "createdAt": "2026-12-03 09:19:52",
      "areas": 2,
      "shops": 3,
      "status": 1
    },
    {
      "id": 29,
      "name": "Sample Name",
      "createdAt": "2026-11-18 20:27:49",
      "areas": 2,
      "shops": 3,
      "status": 1
    }
  ]
}
```

_Lists shortened to 2 entries._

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
    "id": 135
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
    "requestId": "ed0e6009-b83d-499e-887e-752b33c4abd2"
  }
}
```

---

<a id="get-api-v1-admin-shop-regions-id"></a>
### GET `/api/v1/admin/shop-regions/:id`

Shop region with area and shop counts (public)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-regions/:id` |
| Auth | None |
| Headers | — |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 135,
    "name": "Sample Name",
    "createdAt": "2026-12-05 07:44:26",
    "areas": 1,
    "shops": 0,
    "status": 1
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
    "id": 137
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
    "requestId": "d3dc03d1-b641-4d6d-9cf8-6fae3385319c"
  }
}
```

---

<a id="get-api-v1-admin-shop-areas"></a>
### GET `/api/v1/admin/shop-areas`

Areas (of one region; public)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-areas` |
| Auth | None |
| Headers | — |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `regionId` | integer | no | — |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 52,
      "name": "Sample Name",
      "regionId": 84,
      "regionName": "Thoothukudi south",
      "shops": 1,
      "status": 1
    },
    {
      "id": 54,
      "name": "Sample Name",
      "regionId": 84,
      "regionName": "Thoothukudi south",
      "shops": 1,
      "status": 1
    }
  ]
}
```

_Lists shortened to 2 entries._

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
  "regionId": 135
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 96
  }
}
```

---

<a id="get-api-v1-admin-shop-areas-id"></a>
### GET `/api/v1/admin/shop-areas/:id`

Shop area details (public)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-areas/:id` |
| Auth | None |
| Headers | — |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 96,
    "name": "Sample Name",
    "regionId": 135,
    "regionName": "P4 Test Region",
    "shops": 0,
    "status": 1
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
  "regionId": 135,
  "status": 0
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 97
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
      "id": 135,
      "shopName": "P4 Shop",
      "mobile": "9876543210",
      "uniqueName": "ZQ9",
      "regionId": 135,
      "regionName": "P4 Test Region",
      "areaId": 96,
      "areaName": "P4 Area",
      "agentId": null,
      "agentName": null,
      "status": 1,
      "statusReason": null,
      "createdAt": "2026-12-05 07:44:27",
      "lastLoginAt": "2026-12-05 07:44:27",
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
  "regionId": 135,
  "areaId": 96,
  "uniqueName": "ZQ8",
  "activate": true
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 136,
    "shopName": "P4 Shop Two",
    "mobile": "9876543210",
    "uniqueName": "ZQ8",
    "regionId": 135,
    "regionName": "P4 Test Region",
    "areaId": 96,
    "areaName": "P4 Area",
    "status": 1
  }
}
```

---

<a id="get-api-v1-admin-shop-agents"></a>
### GET `/api/v1/admin/shop-agents`

Agents available for shop assignment

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-agents` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.view` or `shops.manage` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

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
    "id": 135,
    "action": "shop.activate"
  }
}
```

---

<a id="patch-api-v1-admin-shops-id-agent"></a>
### PATCH `/api/v1/admin/shops/:id/agent`

Assign one shop to an agent, or unassign it

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/shops/:id/agent` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `agentId` | integer | yes | — |

Example:

```json
{
  "agentId": 1
}
```

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="get-api-v1-admin-shop-price-overrides"></a>
### GET `/api/v1/admin/shop-price-overrides`

Shop, area and region ticket price overrides

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/shop-price-overrides` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.view` or `shops.manage` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="put-api-v1-admin-shop-price-overrides"></a>
### PUT `/api/v1/admin/shop-price-overrides`

Create or update a location-specific shop ticket price

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/shop-price-overrides` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `scopeType` | enum | yes | one of `shop`, `area`, `region` |
| `scopeId` | integer | yes | — |
| `subCategoryId` | integer | yes | — |
| `gameType` | enum | yes | one of `1D`, `2D`, `3D`, `4D`, `KUBERA` |
| `priceId` | integer | no | min 0; default `0` |
| `ticketPrice` | string | yes | pattern `^\d{1,8}(\.\d{1,2})?$` |

Example:

```json
{
  "scopeType": "shop",
  "scopeId": 1,
  "subCategoryId": 1,
  "gameType": "1D",
  "priceId": 0,
  "ticketPrice": "100"
}
```

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="delete-api-v1-admin-shop-price-overrides-id"></a>
### DELETE `/api/v1/admin/shop-price-overrides/:id`

Delete a location-specific shop ticket price

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/shop-price-overrides/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="get-api-v1-admin-shop-reports-summary"></a>
### GET `/api/v1/admin/shop-reports/summary`

What shops sold: bills, tickets, sales, winnings and balance owed, per shop, area, region, draw, day or game type / tier (CSV)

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
| `subCategoryId` | integer | no | Lottery (sub-category id) |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `game` | enum | no | one of `all`, `digits`, `kubera`; default `"all"` |
| `group` | enum | no | one of `shop`, `area`, `region`, `draw`, `day`, `game`; default `"shop"`; Rows per shop, area, region (PHP Shop Payments / Accounts view type), draw, day, or game type and 3D / 4D tier (PHP Shop Accounts split, Game Report) |
| `agentId` | integer | no | — |
| `drawId` | integer | no | One draw of this system; needs game digits or kubera |
| `historyDrawId` | integer | no | One draw of the old shop system's history (historyDrawId of a draw row) |

**Response — HTTP 200**

Request: `GET /api/v1/admin/shop-reports/summary?from=2001-01-05&to=2001-01-05&shopId=135`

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
        "shopId": 135,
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

**Error example — HTTP 422**

Request: `GET /api/v1/admin/shop-reports/summary?from=2001-01-05&to=2001-01-05&shopId=135&group=game&drawId=3110`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "game",
        "message": "A drawId belongs to one game: give game digits or kubera"
      }
    ],
    "requestId": "0ca75769-1526-4c9c-ba38-098d51faf025"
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
| `subCategoryId` | integer | no | Lottery (sub-category id) |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `game` | enum | no | one of `digits`, `kubera`; default `"digits"` |
| `billNo` | string | no | max length 32 |
| `drawId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/shop-reports/tickets?from=2001-01-05&to=2001-01-05&shopId=135&game=digits`

```json
{
  "success": true,
  "data": [
    {
      "id": "208",
      "billNo": "010105ZQ90007",
      "shopId": 135,
      "shopName": "P4 Shop",
      "drawId": 3110,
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
      "id": "207",
      "billNo": "010105ZQ90007",
      "shopId": 135,
      "shopName": "P4 Shop",
      "drawId": 3110,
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

Request: `GET /api/v1/admin/shop-reports/bills?from=2001-01-05&to=2001-01-05&shopId=135&status=sold`

```json
{
  "success": true,
  "data": [
    {
      "id": "722",
      "billNo": "010105ZQ90002",
      "game": "kubera",
      "status": "sold",
      "drawId": 7759,
      "total": "65.00",
      "lines": 2,
      "tickets": 5,
      "reservedAt": "2001-01-05 09:45:00",
      "soldAt": "2001-01-05 09:45:00",
      "deviceTime": "2001-01-05 09:45:00",
      "shopId": 135,
      "shopName": "P4 Shop"
    },
    {
      "id": "720",
      "billNo": "010105ZQ90007",
      "game": "digits",
      "status": "sold",
      "drawId": 3110,
      "total": "109.00",
      "lines": 3,
      "tickets": 4,
      "reservedAt": "2001-01-05 09:40:00",
      "soldAt": "2001-01-05 09:40:00",
      "deviceTime": "1999-01-01 00:00:00",
      "shopId": 135,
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

Enabled UPI account below its daily cap, preferring the current time slot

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
    "slot": "09:00 AM - 12:00 PM",
    "dailyLimit": "100000.00",
    "acceptedToday": "0.00",
    "remainingToday": "100000.00"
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
    "requestId": "8bb92416-bde9-4365-b8b6-38886e3691ef"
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
      "paidTo": {
        "id": 6,
        "name": "Sample Name",
        "upiId": "sample@okaxis"
      },
      "decidedAt": null,
      "decidedBy": null,
      "id": 219,
      "amount": "250.50",
      "upiTransactionId": "UPI26105b9d-71d",
      "accountId": 6,
      "status": "pending",
      "createdAt": "2026-12-05 07:46:41",
      "expiresAt": "2026-12-06 07:46:41"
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
  "upiTransactionId": "UPI26105b9d-71d",
  "accountId": "6"
}
```

Files: `proof` (image/webp)

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 219,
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
    "requestId": "9de46f4c-d283-4456-924f-112213138070"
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
    "id": 1404,
    "reference": "TXN1A243FD491100035D6BF6",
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
    "requestId": "7ae84668-1544-42fc-86b0-4f01c2aecebe"
  }
}
```

---

<a id="get-api-v1-me-history"></a>
### GET `/api/v1/me/history`

My account history: approval, deposits and withdrawals with who decided, and every transaction (newest first)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/history` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; First day; default 89 days before `to` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; Last day; default today |

**Response — HTTP 200**

Request: `GET /api/v1/me/history?from=2000-01-01&to=2099-12-31`

```json
{
  "success": true,
  "data": {
    "from": "2000-01-01",
    "to": "2099-12-31",
    "events": [
      {
        "at": "2026-12-05 07:46:18",
        "kind": "deposit",
        "title": "Deposit by UPI",
        "amount": "250.00",
        "status": "rejected",
        "reference": "APPROVALS-1796436977800",
        "account": "Paid to sachin (greatkhali.123gk@okaxis) · credits the wallet",
        "decidedBy": "superadmin",
        "decidedAt": "2026-12-05 07:46:17"
      },
      {
        "at": "2026-12-01 10:00:00",
        "kind": "withdrawal",
        "title": "Withdrawal",
        "amount": "10.00",
        "status": "Completed",
        "reference": "TXNAPPROVALS1796436978193",
        "account": "Debits winnings, then wallet · paid to the bank account on file",
        "decidedBy": "superadmin",
        "decidedAt": "2026-12-05 07:46:18"
      }
    ]
  }
}
```

---

## Admin: account approvals

<a id="get-api-v1-admin-account-approvals"></a>
### GET `/api/v1/admin/account-approvals`

Shop accounts with their approval state, who activated them and when (pending first)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/account-approvals` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `shops.view` or `shops.manage` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `kind` | enum | no | one of `customer`, `shop`; default `"shop"` |
| `status` | enum | no | one of `pending`, `approved`, `rejected` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/account-approvals?status=approved&limit=100`

```json
{
  "success": true,
  "data": [
    {
      "kind": "shop",
      "id": 136,
      "status": "approved",
      "reason": null,
      "requestedAt": "2026-12-05 07:44:40",
      "decidedAt": "2026-12-05 07:44:40",
      "name": null,
      "mobile": null,
      "decidedBy": {
        "type": "admin",
        "id": "1",
        "name": "Sample Name"
      }
    },
    {
      "kind": "shop",
      "id": 135,
      "status": "approved",
      "reason": null,
      "requestedAt": "2026-12-05 07:44:27",
      "decidedAt": "2026-12-05 07:44:41",
      "name": null,
      "mobile": null,
      "decidedBy": {
        "type": "admin",
        "id": "1",
        "name": "Sample Name"
      }
    }
  ],
  "meta": {
    "page": 1,
    "limit": 100,
    "total": 42,
    "totalPages": 1
  }
}
```

_Lists shortened to 2 entries._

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
        "drawId": 3144,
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
        "drawId": 3144,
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
    "requestId": "f4089e9d-3389-4093-98c5-e64ba6906ef8"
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
        "drawId": 7828,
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
        "userId": 1010,
        "customerName": "Sample Name",
        "customerMobile": "9876543210",
        "count": 2,
        "sales": "20.00",
        "winnings": "0.00",
        "balance": "20.00",
        "allGamesSales": "20.00"
      },
      {
        "userId": 1011,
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
    "id": 218,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "81077484",
    "status": "active",
    "createdAt": "2026-12-05 07:44:54",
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
    "requestId": "d63b06b3-aee5-478c-acbd-3767102d1632"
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
    "id": 219,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "3CE8DFCB",
    "status": "active",
    "createdAt": "2026-12-05 07:46:06",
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
    "id": 219,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "3CE8DFCB",
    "status": "active",
    "createdAt": "2026-12-05 07:46:06",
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
    "id": 218,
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
    "requestId": "c56fdca7-b521-41b9-99ca-8ffb967d83cc"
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
      "id": 992,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": 218,
      "agentName": "Sample Name",
      "agentReferralCode": "81077484",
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
            "ruleId": 246,
            "priceSelectionId": 1002,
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
        "id": 92,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-12-05 07:46:09"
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
      "priceSelectionId": 998,
      "ticketCom": "5",
      "winAbcCom": 50,
      "winBcCom": 10,
      "winCCom": 1
    }
  ],
  "tiers4d": [
    {
      "priceSelectionId": 482,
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
        "subCategoryId": 97,
        "lotteryId": 474,
        "com1d": "1",
        "com2d": "2",
        "winCom1d": "3",
        "winCom2d": "4",
        "tiers3d": [
          {
            "ruleId": 243,
            "priceSelectionId": 998,
            "label": "P9 Diamond",
            "ticketCom": "5",
            "winAbcCom": 50,
            "winBcCom": 10,
            "winCCom": 1
          }
        ],
        "tiers4d": [
          {
            "ruleId": 244,
            "priceSelectionId": 482,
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
    "requestId": "be90aace-213c-4063-99bc-5247471f2910"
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
    "agentId": 219,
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
        "subCategoryId": 97,
        "lotteryId": 474,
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
        "id": 91,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-12-05 07:44:59"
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
    "agentId": 219,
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
    "id": 220,
    "agent_id": 218,
    "date": "2026-12-05",
    "time": "07:44:59",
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
    "requestId": "0a7fd00d-983f-4733-ac56-bdefcf7020f1"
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

Request: `GET /api/v1/admin/agent-payouts?agentId=218`

```json
{
  "success": true,
  "data": {
    "payouts": [
      {
        "id": 223,
        "agentId": 218,
        "agentName": "Sample Name",
        "date": "2026-12-05",
        "time": "07:45:00",
        "amount": "20.00"
      },
      {
        "id": 222,
        "agentId": 218,
        "agentName": "Sample Name",
        "date": "2026-12-05",
        "time": "07:45:00",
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
      "id": 233,
      "type": "result.declare.digits",
      "status": "pending",
      "entity": {
        "type": "lotterygames",
        "id": "3114"
      },
      "payload": {
        "drawId": 3114,
        "winningNumber": "1234",
        "officialReference": "Dear lottery official draw (test)"
      },
      "reason": null,
      "requestedBy": {
        "type": "staff",
        "id": 346
      },
      "requestedAt": "2026-12-05 07:45:18",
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
    "id": 233,
    "type": "result.declare.digits",
    "status": "pending",
    "entity": {
      "type": "lotterygames",
      "id": "3114"
    },
    "payload": {
      "drawId": 3114,
      "winningNumber": "1234",
      "officialReference": "Dear lottery official draw (test)"
    },
    "reason": null,
    "requestedBy": {
      "type": "staff",
      "id": 346
    },
    "requestedAt": "2026-12-05 07:45:18",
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
    "requestId": "ca67939e-409e-4eb3-ae5b-9f22d74289d7"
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
    "id": 233,
    "type": "result.declare.digits",
    "status": "approved",
    "entity": {
      "type": "lotterygames",
      "id": "3114"
    },
    "payload": {
      "drawId": 3114,
      "winningNumber": "1234",
      "officialReference": "Dear lottery official draw (test)"
    },
    "reason": null,
    "requestedBy": {
      "type": "staff",
      "id": 346
    },
    "requestedAt": "2026-12-05 07:45:18",
    "decidedBy": {
      "type": "admin",
      "id": 1
    },
    "decidedAt": "2026-12-05 07:45:18",
    "decisionNote": "checked",
    "result": {
      "settlementId": 656,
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
    "requestId": "d775a123-ade4-441c-a81d-6a642a45dfce"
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
    "id": 235,
    "type": "result.declare.kubera",
    "status": "rejected",
    "entity": {
      "type": "kubera_lotterygames",
      "id": "7782"
    },
    "payload": {
      "drawId": 7782,
      "numbers": {
        "A": "8",
        "B": "6",
        "C": "2",
        "D": "4",
        "E": "8",
        "F": "2",
        "G": "3",
        "H": "8",
        "I": "6",
        "J": "1"
      }
    },
    "reason": null,
    "requestedBy": {
      "type": "staff",
      "id": 346
    },
    "requestedAt": "2026-12-05 07:45:19",
    "decidedBy": {
      "type": "admin",
      "id": 1
    },
    "decidedAt": "2026-12-05 07:45:20",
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
    "requestId": "5dd675b0-da25-415f-ab04-e31aa4adef69"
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
    "id": 237,
    "type": "customer.wallet_adjust",
    "status": "cancelled",
    "entity": {
      "type": "users",
      "id": "993"
    },
    "payload": {
      "userId": 993,
      "fromWallet": "120.00",
      "toWallet": "0",
      "reason": "cleanup"
    },
    "reason": "cleanup",
    "requestedBy": {
      "type": "staff",
      "id": 347
    },
    "requestedAt": "2026-12-05 07:45:21",
    "decidedBy": {
      "type": "staff",
      "id": 347
    },
    "decidedAt": "2026-12-05 07:45:21",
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
    "requestId": "15c41042-82fb-47a9-a49f-7c626501695e"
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
    "id": 97,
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
    "requestId": "f295c9e0-fdcf-4956-bb06-51c13dd9fd4c"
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
    "id": 98,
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
    "id": 97,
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
    "requestId": "97677393-c64d-4a9d-b669-f46585b91099"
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
  "subCategoryId": 97,
  "gameType": "3D",
  "name": "Sample Name"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 188,
    "subCategoryId": 97,
    "gameType": "3D",
    "name": "Sample Name",
    "createdAt": "2026-12-05 07:44:51"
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
    "requestId": "a5272f17-3f18-4ed0-96f5-4165a5786849"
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
    "id": 191,
    "subCategoryId": 98,
    "gameType": "3D",
    "name": "Sample Name",
    "createdAt": "2026-12-05 07:46:05"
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
    "id": 188,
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
  "subCategoryId": 97,
  "agentId": 0,
  "price1d": "10",
  "win1d": "100",
  "price2d": 20,
  "win2d": "1000",
  "tiers3d": [
    {
      "typeId": 188,
      "ticketPrice": "70",
      "winAbc": "25000",
      "winBc": "1000",
      "winC": "100"
    },
    {
      "typeId": 189,
      "ticketPrice": "35",
      "winAbc": "10000",
      "winBc": "500",
      "winC": "50"
    }
  ],
  "tiers4d": [
    {
      "typeId": 190,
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
    "id": 474,
    "subCategoryId": 97,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 989,
        "typeId": 188,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "70",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 990,
        "typeId": 189,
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
        "id": 478,
        "typeId": 190,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-12-05 07:44:52"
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
    "requestId": "11eeafa6-4e7f-4b86-9d12-96e1e7794876"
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
    "id": 474,
    "subCategoryId": 97,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 989,
        "typeId": 188,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "70",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 990,
        "typeId": 189,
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
        "id": 478,
        "typeId": 190,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-12-05 07:44:52"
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
      "id": 989,
      "typeId": 188,
      "ticketPrice": "75",
      "winAbc": "25000",
      "winBc": "1000",
      "winC": "100"
    },
    {
      "typeId": 189,
      "ticketPrice": "40"
    }
  ],
  "tiers4d": [
    {
      "id": 478,
      "typeId": 190,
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
    "id": 474,
    "subCategoryId": 97,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 989,
        "typeId": 188,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "75",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 991,
        "typeId": 189,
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
        "id": 478,
        "typeId": 190,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-12-05 07:44:52"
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
        990
      ],
      "tiers4d": [],
      "openTickets": 1
    },
    "requestId": "bb67a8be-07d0-4f4c-bf84-2a92fc7eea6e"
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
    "id": 474,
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
  "agentId": 219,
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
    "id": 46,
    "subCategoryId": 2,
    "agentId": 219,
    "ticketName": "A-J",
    "price": "14.00",
    "winAmount": "150.00",
    "createdAt": "2026-12-05 07:46:07",
    "updatedAt": "2026-12-05 07:46:07"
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
    "id": 46,
    "subCategoryId": 2,
    "agentId": 219,
    "ticketName": "A-J",
    "price": "15.00",
    "winAmount": "150.00",
    "createdAt": "2026-12-05 07:46:07",
    "updatedAt": "2026-12-05 07:46:08"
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
    "id": 46,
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
      "id": 992,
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
      "id": 991,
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
    "total": 30,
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
    "id": 1000,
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
    "id": 991,
    "name": "Sample Name",
    "mobile": "9876543210",
    "wallet": "500.00",
    "winnings": "0.00",
    "agentId": null,
    "agentName": null,
    "agentReferralCode": null,
    "referralCode": null,
    "profileImageUrl": null,
    "updatedAt": "2026-12-05 07:45:01",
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
    "requestId": "12378db8-5653-488a-b7f7-8b1ac17f52f4"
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
    "id": 991,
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
    "requestId": "164194b9-3b89-42b6-9a57-c4bffd4cb232"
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
      "id": 1062,
      "transactionId": "TXN1A22612FE77000522BD8C",
      "userId": 13,
      "customerName": "Sample Name",
      "customerMobile": "9876543210",
      "type": "Ticket Purchase",
      "amount": "7800.00",
      "status": "Completed",
      "date": "2026-11-29 12:21:48"
    },
    {
      "id": 1061,
      "transactionId": "TXN1A2260E26570004C398CE",
      "userId": 13,
      "customerName": "Sample Name",
      "customerMobile": "9876543210",
      "type": "Ticket Purchase",
      "amount": "120.00",
      "status": "Completed",
      "date": "2026-11-29 12:16:31"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 396,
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
      "id": 39,
      "title": "QA staging banner",
      "description": "Seeded for the customer pass",
      "imageUrl": "https://chakrayudha.in/uploads/banners/1795764717_logosample.png",
      "startDate": "2026-11-27",
      "endDate": "2026-12-27",
      "status": "active"
    },
    {
      "id": 6,
      "title": "Banner Three",
      "description": "Test Banner Three Description",
      "imageUrl": "https://chakrayudha.in/chakra/admin/uploads/banners/1762242879_banner_three.jpeg",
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
    "id": 54,
    "title": "Phase9 test banner",
    "description": "",
    "imageUrl": "http://localhost:4000/uploads/banners/1796436903_promoone.png",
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
    "requestId": "17b69798-dfee-48f6-83bb-71467b111564"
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
    "id": 54,
    "title": "Phase9 test banner",
    "description": "",
    "imageUrl": "http://localhost:4000/uploads/banners/1796436903_promoone.png",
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
    "id": 54,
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
      "qrCodeUrl": "http://localhost:4000/uploads/qr_image/adb00965214057f45fb2fae6a873b9ac.jpeg",
      "enabled": true,
      "dailyLimit": "100000.00",
      "acceptedToday": "0.00",
      "remainingToday": "100000.00",
      "limitReached": false
    },
    {
      "id": 68,
      "name": "Sample Name",
      "upiId": "sample@okaxis",
      "timeSlot": "12:00 PM - 03:00 PM",
      "qrCodeUrl": "http://localhost:4000/uploads/qr_image/6e59f8a8ecf7985b1466bd814143d6ba.png",
      "enabled": false,
      "dailyLimit": "100000.00",
      "acceptedToday": "0.00",
      "remainingToday": "100000.00",
      "limitReached": false
    }
  ]
}
```

_Lists shortened to 2 entries._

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
| `dailyLimit` | number | no | min 1; max 99999999 |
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
    "id": 96,
    "name": "Sample Name",
    "upiId": "sample@okaxis",
    "timeSlot": "06:00 AM - 09:00 AM",
    "qrCodeUrl": "http://localhost:4000/uploads/qr_image/971f68eff7d387e26ae915cd972af95a.png"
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
    "requestId": "6e43c538-548f-4a77-9f41-5ed7929d6e16"
  }
}
```

---

<a id="patch-api-v1-admin-payment-accounts-id-enabled"></a>
### PATCH `/api/v1/admin/payment-accounts/:id/enabled`

Enable or disable a deposit account (super admin only)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/payment-accounts/:id/enabled` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `payment_accounts.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `enabled` | boolean | yes | — |

Example:

```json
{
  "enabled": true
}
```

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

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
| `dailyLimit` | number | no | min 1; max 99999999 |
| `qrCode` | string | no | — |

Example fields:

```json
{
  "dailyLimit": "250000"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 96,
    "name": "Sample Name",
    "upiId": "sample@okaxis",
    "timeSlot": "06:00 AM - 09:00 AM",
    "qrCodeUrl": "http://localhost:4000/uploads/qr_image/971f68eff7d387e26ae915cd972af95a.png"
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
        "path": "dailyLimit",
        "message": "Too small: expected number to be >=1"
      }
    ],
    "requestId": "966c2274-2af2-4a6f-9016-3ec295379ab8"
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
    "id": 96,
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
      "id": 1603,
      "title": "phase9-test-d7cb2a98",
      "message": "hello all",
      "sentDate": "2026-12-05 07:45:04",
      "recipients": 29,
      "read": 0
    },
    {
      "id": 1602,
      "title": "phase9-test-d7cb2a98",
      "message": "hello one",
      "sentDate": "2026-12-05 07:45:04",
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
  "title": "phase9-test-d7cb2a98",
  "message": "hello one",
  "userId": 992
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "title": "phase9-test-d7cb2a98",
    "message": "hello one",
    "sentDate": "2026-12-05 07:45:04",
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
    "id": 1634,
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
    "id": 1603,
    "deleted": 29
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
    169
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
    "drawId": 3110,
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
    "requestId": "f67b8f4a-377e-46f2-a3bd-975449b18a34"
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
    "drawId": 7759,
    "mode": "report",
    "cap": "10000.00",
    "capPercent": 70,
    "capMinimum": "10000.00",
    "expectedSales": "63.30",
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
"{\"success\":true,\"data\":{\"mode\":\"shadow\",\"jobs\":[{\"name\":\"digit-draws\",\"description\":\"Create the digit draws of the day from the draw templates\",\"time\":\"00:05\",\"graceMinutes\":1434},{\"name\":\"kubera-draws\",\"description\":\"Create the 21 Kubera draws of the next day\",\"time\":\"19:40\",\"graceMinutes\":259},{\"name\":\"earnings-reset\",\"description\":\"Reset the admin's earnings of the day (admin.Earned_amount = 0)\",\"time\":\"00:05\",\"graceMinutes\":60},{\"name\":\"cleanup\",\"description\":\"Delete expired OTP / token / idempotency rows; report orphaned upload files\",\"time\":\"03:30\",\"graceMinutes\":1229}],\"runs\":[{\"id\":\"105274\",\"job\":\"digit-draws\",\"runKey\":\"manual-20990203002200-9e049c\",\"status\":\"succeeded\",\"startedAt\":\"2099-02-03 00:22:00\",\"finishedAt\":\"2099-02-03 00:22:00\",\"error\":null,\"details\":{\"mode\":\"live\",\"expected\":11,\"created\":11,\"createdDraws\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2099-02-04\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-03\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-03\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-03\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-03\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"},{\"templateId\":69,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2099-02-03\",\"start_time\":\"10:00:00\",\"end_time\":\"11:15:00\",\"draw_time\":\"11:20:00\"},{\"templateId\":70,\"category\":\"1\",\"sub_category\":\"69\",\"draw_date\":\"2099-02-03\",\"start_time\":\"11:00:00\",\"end_time\":\"11:45:00\",\"draw_time\":\"11:50:00\"}]}},{\"id\":\"105268\",\"job\":\"digit-draws\",\"runKey\":\"2099-02-03\",\"status\":\"succeeded\",\"startedAt\":\"2099-02-03 00:53:00\",\"finishedAt\":\"2099-02-03 00:53:00\",\"error\":null,\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[],\"duplicated\":[]}},{\"id\":\"105262\",\"job\":\"digit-draws\",\"runKey\":\"manual-20261205074715-a5b697\",\"status\":\"failed\",\"startedAt\":\"2026-12-05 07:47:15\",\"finishedAt\":\"2026-12-05 07:47:15\",\"error\":\"1 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2099-02-02\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"}],\"duplicated\":[]}},{\"id\":\"105261\",\"job\":\"digit-draws\",\"runKey\":\"manual-20261205074714-1a93f0\",\"status\":\"succeeded\",\"startedAt\":\"2026-12-05 07:47:14\",\"finishedAt\":\"2026-12-05 07:47:15\",\"error\":null,\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[],\"duplicated\":[]}},{\"id\":\"105260\",\"job\":\"digit-draws\",\"runKey\":\"manual-20261205074714-3a75c6\",\"status\":\"succeeded\",\"startedAt\":\"2026-12-05 07:47:14\",\"finishedAt\":\"2026-12-05 07:47:14\",\"error\":null,\"details\":{\"mode\":\"live\",\"expected\":11,\"created\":0,\"createdDraws\":[]}},{\"id\":\"105259\",\"job\":\"digit-draws\",\"runKey\":\"manual-20261205074714-4206b7\",\"status\":\"succeeded\",\"startedAt\":\"2026-12-05 07:47:14\",\"finishedAt\":\"2026-12-05 07:47:14\",\"error\":null,\"details\":{\"mode\":\"live\",\"expected\":11,\"created\":11,\"createdDraws\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2099-02-02\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-01\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-01\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2099-02-01\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2099-02-01\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"},{\"templateId\":69,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2099-02-01\",\"start_time\":\"10:00:00\",\"end_time\":\"11:15:00\",\"draw_time\":\"11:20:00\"},{\"templateId\":70,\"category\":\"1\",\"sub_category\":\"69\",\"draw_date\":\"2099-02-01\",\"start_time\":\"11:00:00\",\"end_time\":\"11:45:00\",\"draw_time\":\"11:50:00\"}]}},{\"id\":\"103698\",\"job\":\"digit-draws\",\"runKey\":\"2026-12-05\",\"status\":\"succeeded\",\"startedAt\":\"2026-12-05 00:05:21\",\"finishedAt\":\"2026-12-05 00:05:21\",\"error\":null,\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[],\"duplicated\":[]}},{\"id\":\"97585\",\"job\":\"digit-draws\",\"runKey\":\"2026-12-04\",\"status\":\"succeeded\",\"startedAt\":\"2026-12-04 19:32:26\",\"finishedAt\":\"2026-12-04 19:32:26\",\"error\":null,\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[],\"duplicated\":[]}},{\"id\":\"91533\",\"job\":\"digit-draws\",\"runKey\":\"2026-12-03\",\"status\":\"failed\",\"startedAt\":\"2026-12-03 23:48:59\",\"finishedAt\":\"2026-12-03 23:48:59\",\"error\":\"11 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-12-04\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-12-03\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-12-03\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-12-03\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-03\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-03\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-03\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-03\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-03\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"},{\"templateId\":69,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-12-03\",\"start_time\":\"10:00:00\",\"end_time\":\"11:15:00\",\"draw_time\":\"11:20:00\"},{\"templateId\":70,\"category\":\"1\",\"sub_category\":\"69\",\"draw_date\":\"2026-12-03\",\"start_time\":\"11:00:00\",\"end_time\":\"11:45:00\",\"draw_time\":\"11:50:00\"}],\"duplicated\":[]}},{\"id\":\"85541\",\"job\":\"digit-draws\",\"runKey\":\"2026-12-02\",\"status\":\"failed\",\"startedAt\":\"2026-12-02 23:50:09\",\"finishedAt\":\"2026-12-02 23:50:09\",\"error\":\"11 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-12-03\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-12-02\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-12-02\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-12-02\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-02\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-02\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-02\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-02\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-02\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"},{\"templateId\":69,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-12-02\",\"start_time\":\"10:00:00\",\"end_time\":\"11:15:00\",\"draw_time\":\"11:20:00\"},{\"templateId\":70,\"category\":\"1\",\"sub_category\":\"69\",\"draw_date\":\"2026-12-02\",\"start_time\":\"11:00:00\",\"end_time\":\"11:45:00\",\"draw_time\":\"11:50:00\"}],\"duplicated\":[]}},{\"id\":\"79546\",\"job\":\"digit-draws\",\"runKey\":\"2026-12-01\",\"status\":\"failed\",\"startedAt\":\"2026-12-01 23:50:38\",\"finishedAt\":\"2026-12-01 23:50:38\",\"error\":\"11 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-12-02\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-12-01\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-12-01\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-12-01\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-01\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-01\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-01\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-01\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-12-01\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"},{\"templateId\":69,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-12-01\",\"start_time\":\"10:00:00\",\"end_time\":\"11:15:00\",\"draw_time\":\"11:20:00\"},{\"templateId\":70,\"category\":\"1\",\"sub_category\":\"69\",\"draw_date\":\"2026-12-01\",\"start_time\":\"11:00:00\",\"end_time\":\"11:45:00\",\"draw_time\":\"11:50:00\"}],\"duplicated\":[]}},{\"id\":\"73577\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-30\",\"status\":\"failed\",\"startedAt\":\"2026-11-30 23:50:45\",\"finishedAt\":\"2026-11-30 23:50:45\",\"error\":\"11 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-12-01\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-30\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-30\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-30\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-30\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-30\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-30\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-30\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-30\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"},{\"templateId\":69,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-30\",\"start_time\":\"10:00:00\",\"end_time\":\"11:15:00\",\"draw_time\":\"11:20:00\"},{\"templateId\":70,\"category\":\"1\",\"sub_category\":\"69\",\"draw_date\":\"2026-11-30\",\"start_time\":\"11:00:00\",\"end_time\":\"11:45:00\",\"draw_time\":\"11:50:00\"}],\"duplicated\":[]}},{\"id\":\"67667\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-29\",\"status\":\"failed\",\"startedAt\":\"2026-11-29 23:48:45\",\"finishedAt\":\"2026-11-29 23:48:45\",\"error\":\"11 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":11,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-30\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-29\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-29\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-29\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-29\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-29\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-29\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-29\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-29\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"},{\"templateId\":69,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-29\",\"start_time\":\"10:00:00\",\"end_time\":\"11:15:00\",\"draw_time\":\"11:20:00\"},{\"templateId\":70,\"category\":\"1\",\"sub_category\":\"69\",\"draw_date\":\"2026-11-29\",\"start_time\":\"11:00:00\",\"end_time\":\"11:45:00\",\"draw_time\":\"11:50:00\"}],\"duplicated\":[]}},{\"id\":\"61692\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-28\",\"status\":\"failed\",\"startedAt\":\"2026-11-28 23:49:15\",\"finishedAt\":\"2026-11-28 23:49:15\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-29\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-28\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-28\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-28\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-28\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-28\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-28\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-28\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-28\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"55721\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-27\",\"status\":\"failed\",\"startedAt\":\"2026-11-27 23:49:55\",\"finishedAt\":\"2026-11-27 23:49:55\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-28\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-27\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-27\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-27\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-27\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-27\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-27\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-27\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-27\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"49698\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-26\",\"status\":\"failed\",\"startedAt\":\"2026-11-26 23:49:56\",\"finishedAt\":\"2026-11-26 23:49:56\",\"error\":\"9 expected draw(s) missing, 0 duplicated\",\"details\":{\"mode\":\"shadow\",\"expected\":9,\"missing\":[{\"templateId\":1,\"category\":\"1\",\"sub_category\":\"6\",\"draw_date\":\"2026-11-27\",\"start_time\":\"15:15:00\",\"end_time\":\"15:00:00\",\"draw_time\":\"15:10:00\"},{\"templateId\":2,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-26\",\"start_time\":\"08:00:00\",\"end_time\":\"12:55:00\",\"draw_time\":\"13:05:00\"},{\"templateId\":3,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-26\",\"start_time\":\"13:05:00\",\"end_time\":\"17:55:00\",\"draw_time\":\"18:05:00\"},{\"templateId\":4,\"category\":\"1\",\"sub_category\":\"7\",\"draw_date\":\"2026-11-26\",\"start_time\":\"18:05:00\",\"end_time\":\"19:55:00\",\"draw_time\":\"20:05:00\"},{\"templateId\":5,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"06:00:00\",\"end_time\":\"10:10:00\",\"draw_time\":\"10:20:00\"},{\"templateId\":6,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"10:25:00\",\"end_time\":\"12:10:00\",\"draw_time\":\"12:20:00\"},{\"templateId\":7,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"12:25:00\",\"end_time\":\"14:10:00\",\"draw_time\":\"14:20:00\"},{\"templateId\":8,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"14:25:00\",\"end_time\":\"17:10:00\",\"draw_time\":\"17:20:00\"},{\"templateId\":9,\"category\":\"1\",\"sub_category\":\"8\",\"draw_date\":\"2026-11-26\",\"start_time\":\"17:25:00\",\"end_time\":\"19:10:00\",\"draw_time\":\"19:20:00\"}],\"duplicated\":[]}},{\"id\":\"43725\",\"job\":\"digit-draws\",\"runKey\":\"2026-11-25\",\"status\":"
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
    "runKey": "manual-20261205074718-3acb51",
    "mode": "shadow",
    "status": "succeeded",
    "runId": 105281,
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
    "requestId": "cf371868-bb21-4c17-94f4-d5b5f5bf045a"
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
      "customers": 29,
      "digitDraws": {
        "today": 11,
        "awaitingResult": 0
      },
      "kuberaDraws": {
        "today": 21,
        "awaitingResult": 0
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
          "kind": "kubera",
          "drawId": 7620,
          "lottery": "Kubera Win Win",
          "startTime": "09:00:00",
          "endTime": "09:57:00",
          "drawTime": "10:00:00",
          "status": "upcoming",
          "tickets": 0
        },
        {
          "kind": "digits",
          "drawId": 3055,
          "lottery": "shurabi lottery ",
          "startTime": "06:00:00",
          "endTime": "10:10:00",
          "drawTime": "10:20:00",
          "status": "open",
          "tickets": 0
        }
      ]
    },
    "trend": {
      "from": "2026-11-22",
      "to": "2026-12-05",
      "points": [
        {
          "date": "2026-11-22",
          "digitsTickets": 3,
          "kuberaTickets": 3
        },
        {
          "date": "2026-11-23",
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
    "requestId": "bcf5b2e0-3c57-48d2-a2f6-d87638a76461"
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
    "customers": 0,
    "draws": 1791,
    "results": 44,
    "commissionEarned": "0.00",
    "totalSales": "0.00",
    "commissionBalance": "0.00",
    "paidOut": "0.00",
    "trend": {
      "from": "2026-11-22",
      "to": "2026-12-05",
      "points": [
        {
          "date": "2026-11-22",
          "digitsTickets": 0,
          "kuberaTickets": 0,
          "digitsSales": "0.00",
          "kuberaSales": "0.00",
          "winnings": "0.00"
        },
        {
          "date": "2026-11-23",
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

**Error example — HTTP 423**

```json
{
  "success": false,
  "error": {
    "code": "DATA_HIDDEN",
    "message": "Data is hidden by the super admin",
    "requestId": "ae2d0826-16bc-488b-8f24-9cbeac12df58"
  }
}
```

---

<a id="get-api-v1-admin-draws-drawid-bidding"></a>
### GET `/api/v1/admin/draws/:drawId/bidding`

Tickets sold per number/position/tier (customer + shop tickets), with the hold, held and extra per number (holds only on Kerala and Dear; no hold on a position = no extra)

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

Request: `GET /api/v1/admin/draws/3/bidding?userId=1008`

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
    "holdsEnabled": true,
    "lines": [
      {
        "number": "2",
        "position": "A",
        "typeId": null,
        "typeName": null,
        "count": 2,
        "customerCount": 2,
        "shopCount": 0,
        "hold": null,
        "held": null,
        "extra": null
      },
      {
        "number": "2224",
        "position": "ABCD",
        "typeId": 7,
        "typeName": "4d Diamond",
        "count": 1,
        "customerCount": 1,
        "shopCount": 0,
        "hold": null,
        "held": null,
        "extra": null
      }
    ],
    "holds": [],
    "totalTickets": 7,
    "totalExtra": null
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

Request: `GET /api/v1/admin/draws/3/bidding.csv?userId=1008`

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

Set this draw’s hold per number for a position/tier (0 removes it; no limit, can be set before sales)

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
  "count": 3
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "action": "created",
    "count": 3,
    "sold": 2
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
    "requestId": "9ad8f2f8-d1d3-4458-93a4-514334d2804d"
  }
}
```

---

<a id="get-api-v1-admin-draws-drawid-extra-tickets"></a>
### GET `/api/v1/admin/draws/:drawId/extra-tickets`

Tickets sold beyond the hold, per number, position and tier (PHP Extra Tickets)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/extra-tickets` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.bidding` or `holds.manage` |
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
    "draw": {
      "id": 3142,
      "subCategoryId": 6,
      "drawDate": "2020-01-05",
      "drawTime": "13:00:00",
      "lottery": "kerala lottery"
    },
    "holdsEnabled": true,
    "sections": [
      {
        "game": "1D",
        "typeId": null,
        "typeName": null,
        "positions": [
          "A",
          "B"
        ],
        "rows": [
          {
            "number": "5",
            "extra": {
              "A": 3,
              "B": null,
              "C": null
            }
          }
        ]
      },
      {
        "game": "2D",
        "typeId": null,
        "typeName": null,
        "positions": [
          "AB",
          "BC"
        ],
        "rows": [
          {
            "number": "12",
            "extra": {
              "AB": 5,
              "BC": null,
              "AC": null
            }
          }
        ]
      }
    ],
    "totalExtra": 8
  }
}
```

_Lists shortened to 2 entries._

---

<a id="get-api-v1-admin-draws-drawid-extra-tickets-csv"></a>
### GET `/api/v1/admin/draws/:drawId/extra-tickets.csv`

Extra tickets as the PHP CSV (extra_tickets_<date>_<time>.csv)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/extra-tickets.csv` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.bidding` or `holds.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 200**

`text/csv; charset=utf-8`

```
Subcategory,kerala lottery
Draw Date,	2020-01-05
Draw Time,	01:00 PM

1D - Extra Ticket Numbers
Number,A-Count,B-Count,C-Count
	5,	3,	Nil,	Nil

2D - Extra Ticket Numbers
Number,AB-Count,BC-Count,AC-Count
	12,	5,	Nil,	Nil


```

---

<a id="get-api-v1-admin-draws-drawid-check-winning"></a>
### GET `/api/v1/admin/draws/:drawId/check-winning`

What the draw would pay if this 4-digit number won, per game/tier, split into held and extra (PHP Check Winning)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/check-winning` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.bidding` or `holds.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `number` | string | yes | pattern `^\d{4}$` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/draws/3142/check-winning?number=0572`

```json
{
  "success": true,
  "data": {
    "drawId": 3142,
    "number": "0572",
    "holdsEnabled": true,
    "total": "2100.00",
    "held": "1800.00",
    "extra": "300.00",
    "customers": "1500.00",
    "shops": "600.00",
    "games": [
      {
        "game": "1D",
        "typeId": null,
        "typeName": null,
        "winningTickets": 21,
        "total": "2100.00",
        "held": "1800.00",
        "extra": "300.00"
      }
    ]
  }
}
```

**Error example — HTTP 422**

Request: `GET /api/v1/admin/draws/3142/check-winning?number=57`

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [
      {
        "path": "number",
        "message": "Enter the 4-digit winning number"
      }
    ],
    "requestId": "0cca690f-1863-4ed7-b1e3-2169780db1e7"
  }
}
```

---

<a id="get-api-v1-admin-hold-tickets"></a>
### GET `/api/v1/admin/hold-tickets`

Hold Tickets screen: lotteries that use holds, recent draws, and per draw the held tickets per number, position and tier (no date needed: opens on the current draw)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/hold-tickets` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.bidding` or `holds.manage` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/hold-tickets?drawId=3142`

```json
{
  "success": true,
  "data": {
    "lotteries": [
      {
        "subCategoryId": 6,
        "lottery": "kerala lottery"
      },
      {
        "subCategoryId": 7,
        "lottery": "Dear lottery"
      }
    ],
    "draws": [
      {
        "id": 3051,
        "drawDate": "2026-12-06",
        "drawTime": "15:10:00",
        "drawn": false
      },
      {
        "id": 3040,
        "drawDate": "2026-12-05",
        "drawTime": "15:10:00",
        "drawn": false
      }
    ],
    "draw": {
      "id": 3142,
      "subCategoryId": 6,
      "lottery": "kerala lottery",
      "drawDate": "2020-01-05",
      "drawTime": "13:00:00"
    },
    "sections": [
      {
        "game": "1D",
        "typeId": null,
        "typeName": null,
        "positions": [
          "A",
          "B"
        ],
        "holds": {
          "A": 15,
          "B": null,
          "C": null
        },
        "rows": [
          {
            "number": "5",
            "held": {
              "A": 15,
              "B": null,
              "C": null
            },
            "sold": {
              "A": 18,
              "B": null,
              "C": null
            },
            "extra": {
              "A": 3,
              "B": null,
              "C": null
            }
          },
          {
            "number": "7",
            "held": {
              "A": null,
              "B": 3,
              "C": null
            },
            "sold": {
              "A": null,
              "B": 3,
              "C": null
            },
            "extra": {
              "A": null,
              "B": 0,
              "C": null
            }
          }
        ]
      },
      {
        "game": "2D",
        "typeId": null,
        "typeName": null,
        "positions": [
          "AB",
          "BC"
        ],
        "holds": {
          "AB": 10,
          "BC": null,
          "AC": null
        },
        "rows": [
          {
            "number": "12",
            "held": {
              "AB": 10,
              "BC": null,
              "AC": null
            },
            "sold": {
              "AB": 15,
              "BC": null,
              "AC": null
            },
            "extra": {
              "AB": 5,
              "BC": null,
              "AC": null
            }
          }
        ]
      }
    ],
    "totalTickets": 36,
    "totalExtra": 8
  }
}
```

_Lists shortened to 2 entries._

**Error example — HTTP 422**

Request: `GET /api/v1/admin/hold-tickets?drawId=3143`

```json
{
  "success": false,
  "error": {
    "code": "HOLDS_NOT_ENABLED",
    "message": "Holds are not used for this lottery",
    "requestId": "438f48df-8328-4025-a9fd-70851d4c1bc7"
  }
}
```

---

<a id="get-api-v1-admin-draws-drawid-hold-tickets-csv"></a>
### GET `/api/v1/admin/draws/:drawId/hold-tickets.csv`

Held tickets as the PHP CSV (hold_tickets_<date>_<time>.csv)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/hold-tickets.csv` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.bidding` or `holds.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Response — HTTP 200**

`text/csv; charset=utf-8`

```
Subcategory,kerala lottery
Draw Date,	2020-01-05
Draw Time,	01:00 PM

1D - Hold Numbers
Number,A-Count (Hold - 15),B-Count (Hold - 0),C-Count (Hold - 0)
	5,	15,	Nil,	Nil
	7,	Nil,	3,	Nil

2D - Hold Numbers
Number,AB-Count (Hold - 10),BC-Count (Hold - 0),AC-Count (Hold - 0)
	12,	10,	Nil,	Nil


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

Request: `GET /api/v1/admin/kubera-draws/50/bidding?userId=1008`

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

<a id="get-api-v1-admin-reports-kubera-activity"></a>
### GET `/api/v1/admin/reports/kubera-activity`

Kubera buying and selling together: customer app purchases and shop counter sales, with dates, filters, totals per side and CSV

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/reports/kubera-activity` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `reports.accounts` or `shops.view` or `reports.finance` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; First draw date; default 6 days before `to` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; Last draw date; default today |
| `side` | enum | no | one of `all`, `bought`, `sold`; default `"all"`; bought = customer app purchases, sold = shop counter sales |
| `subCategoryId` | integer | no | — |
| `drawId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/reports/kubera-activity?from=2001-01-09&to=2001-01-09`

```json
{
  "success": true,
  "data": {
    "from": "2001-01-09",
    "to": "2001-01-09",
    "side": "all",
    "totals": {
      "bought": {
        "lines": 1,
        "tickets": 2,
        "amount": "20.00",
        "winnings": "0.00"
      },
      "sold": {
        "lines": 1,
        "tickets": 3,
        "amount": "30.00",
        "winnings": "0.00"
      }
    },
    "rows": [
      {
        "side": "sold",
        "id": 155,
        "who": "Approvals Shop (ZQ7)",
        "drawId": 7805,
        "drawDate": "2001-01-09",
        "drawTime": "10:20:00",
        "lottery": "Kubera Win Win",
        "position": "B",
        "number": "7",
        "count": 3,
        "amount": "30.00",
        "winnings": "0.00",
        "at": "2001-01-09 09:40:00"
      },
      {
        "side": "bought",
        "id": 1061,
        "who": "Approvals Old Customer",
        "drawId": 7805,
        "drawDate": "2001-01-09",
        "drawTime": "10:20:00",
        "lottery": "Kubera Win Win",
        "position": "A",
        "number": "3",
        "count": 2,
        "amount": "20.00",
        "winnings": "0.00",
        "at": "2001-01-09 09:30:00"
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

## Admin: result notifications

<a id="get-api-v1-admin-notifications-status"></a>
### GET `/api/v1/admin/notifications/status`

Whether e-mail and WhatsApp are configured (never the secrets) and which groups receive results

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/notifications/status` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `results.declare` or `engagement.manage` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "enabled": false,
    "email": {
      "configured": true,
      "from": "results@example.com",
      "host": "smtp.invalid"
    },
    "whatsapp": {
      "configured": false,
      "provider": "none",
      "template": null
    },
    "groups": [
      "owner"
    ]
  }
}
```

---

<a id="put-api-v1-admin-notifications-groups"></a>
### PUT `/api/v1/admin/notifications/groups`

Which groups receive published results: owner, agent, shop, customer

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/admin/notifications/groups` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `groups` | enum[] | yes | — |

Example:

```json
{
  "groups": [
    "owner"
  ]
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "groups": [
      "owner"
    ]
  }
}
```

---

<a id="get-api-v1-admin-notifications-recipients"></a>
### GET `/api/v1/admin/notifications/recipients`

The owner list (e-mail and WhatsApp)

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/notifications/recipients` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `engagement.manage` |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "id": 73,
      "channel": "email",
      "kind": "owner",
      "ref_id": null,
      "address": "ok-owner@example.com",
      "name": null,
      "active": 1,
      "opted_in_at": null,
      "created_at": "2026-12-05 07:46:22"
    },
    {
      "id": 74,
      "channel": "email",
      "kind": "owner",
      "ref_id": null,
      "address": "bad-owner@example.com",
      "name": null,
      "active": 1,
      "opted_in_at": null,
      "created_at": "2026-12-05 07:46:22"
    }
  ]
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-notifications-recipients"></a>
### POST `/api/v1/admin/notifications/recipients`

Add to the owner list

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/notifications/recipients` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

Example:

```json
{
  "channel": "email",
  "address": "ok-owner@example.com"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 73,
    "channel": "email",
    "address": "ok-owner@example.com",
    "name": null
  }
}
```

---

<a id="delete-api-v1-admin-notifications-recipients-id"></a>
### DELETE `/api/v1/admin/notifications/recipients/:id`

Remove from the owner list

| | |
| --- | --- |
| Endpoint | `DELETE {baseUrl}/api/v1/admin/notifications/recipients/:id` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `engagement.manage` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Response — HTTP 204**


---

<a id="get-api-v1-admin-notifications-sends"></a>
### GET `/api/v1/admin/notifications/sends`

Messages sent for results, with status (sent, failed, skipped, queued), error and counts

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/notifications/sends` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.view` or `results.declare` or `engagement.manage` |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `drawKind` | enum | no | one of `digits`, `kubera` |
| `drawId` | integer | no | — |
| `status` | enum | no | one of `queued`, `sent`, `failed`, `skipped` |
| `channel` | enum | no | one of `email`, `whatsapp` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/notifications/sends?drawKind=digits&drawId=3117`

```json
{
  "success": true,
  "data": [
    {
      "id": "111",
      "drawKind": "digits",
      "drawId": 3117,
      "channel": "whatsapp",
      "recipientKind": "owner",
      "address": "********0001",
      "status": "skipped",
      "error": "WhatsApp is not configured",
      "attempts": 0,
      "createdAt": "2026-12-05 07:46:22",
      "sentAt": null
    },
    {
      "id": "110",
      "drawKind": "digits",
      "drawId": 3117,
      "channel": "email",
      "recipientKind": "owner",
      "address": "b***@example.com",
      "status": "failed",
      "error": "Mailbox unavailable",
      "attempts": 1,
      "createdAt": "2026-12-05 07:46:22",
      "sentAt": null
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 3,
    "totalPages": 1,
    "counts": {
      "failed": 1,
      "sent": 1,
      "skipped": 1
    }
  }
}
```

_Lists shortened to 2 entries._

---

<a id="post-api-v1-admin-notifications-send"></a>
### POST `/api/v1/admin/notifications/send`

Send a published result now (only to recipients who have not received it)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/notifications/send` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.declare` or `engagement.manage` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `drawKind` | enum | yes | one of `digits`, `kubera` |
| `drawId` | integer | yes | — |

Example:

```json
{
  "drawKind": "digits",
  "drawId": 3117
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "queued": 2,
    "sent": 1,
    "failed": 1
  }
}
```

---

<a id="post-api-v1-admin-notifications-sends-id-retry"></a>
### POST `/api/v1/admin/notifications/sends/:id/retry`

Send a failed or skipped message again

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/notifications/sends/:id/retry` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.declare` or `engagement.manage` |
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
    "id": "110",
    "draw_kind": "digits",
    "draw_id": 3117,
    "channel": "email",
    "recipient_kind": "owner",
    "recipient_id": 74,
    "address": "bad-owner@example.com",
    "status": "sent",
    "provider_message_id": "msg-2",
    "error": null,
    "attempts": 2,
    "created_at": "2026-12-05 07:46:22",
    "sent_at": "2026-12-05 07:46:22"
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "CHANNEL_NOT_CONFIGURED",
    "message": "WhatsApp is not configured",
    "requestId": "1cf23c61-7470-41b4-a868-8680e0df9ee5"
  }
}
```

---

<a id="get-api-v1-me-notifications-whatsapp"></a>
### GET `/api/v1/me/notifications/whatsapp`

Whether I receive results on WhatsApp

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/me/notifications/whatsapp` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "whatsappResults": false
  }
}
```

---

<a id="put-api-v1-me-notifications-whatsapp"></a>
### PUT `/api/v1/me/notifications/whatsapp`

Agree (or stop) to receive published results on WhatsApp at my mobile number

| | |
| --- | --- |
| Endpoint | `PUT {baseUrl}/api/v1/me/notifications/whatsapp` |
| Auth | Bearer token of a **customer** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `whatsappResults` | boolean | yes | — |

Example:

```json
{
  "whatsappResults": true
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "whatsappResults": true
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
    "requestId": "508f2b5d-e36c-4ed1-b8ad-8eb4f4aadb10"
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
      "recordedAt": "2026-12-05 07:47:00",
      "updatedAt": "2026-12-05 07:47:03"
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
    "value": "7265",
    "officialReference": null,
    "rng": "node:crypto.randomInt",
    "recordedBy": {
      "type": "admin",
      "id": 1
    },
    "recordedAt": "2026-12-05 07:47:00",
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
    "requestId": "1d67d9ba-897e-4c17-95d7-5310e892f72a"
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
    "value": "A=6,B=3,C=9,D=5,E=0,F=3,G=9,H=1,I=1,J=9",
    "officialReference": null,
    "rng": "node:crypto.randomInt",
    "recordedBy": {
      "type": "admin",
      "id": 1
    },
    "recordedAt": "2001-01-05 10:30:00",
    "updatedAt": null,
    "alreadyDrawn": false
  }
}
```

---

## Admin: results

<a id="post-api-v1-admin-draws-drawid-result-check"></a>
### POST `/api/v1/admin/draws/:drawId/result/check`

Pre-check a digit result before publishing: runs every rule and shows the payout to customers and shops; returns the checkId the publish needs (valid 10 minutes, once)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/draws/:drawId/result/check` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.declare` or `results.correct` |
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
| `action` | enum | no | one of `declare`, `correct`; default `"declare"` |

Example:

```json
{
  "winningNumber": "1234",
  "officialReference": "Dear lottery test draw 09-01-2001"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "checkId": "60c6d6f3-9798-4e23-b4ac-5d76641d718c",
    "validUntil": "2001-01-09 14:10:00",
    "drawId": 3117,
    "drawAt": "2001-01-09 13:05:00",
    "action": "declare",
    "value": "1234",
    "source": "official",
    "officialReference": "Dear lottery test draw 09-01-2001",
    "ticketLines": 0,
    "customers": {
      "totalWinnings": "0.00",
      "agentCommission": "0.00",
      "netToCustomers": "0.00",
      "winningLines": 0,
      "winningCustomers": 0,
      "largestWin": "0.00"
    },
    "shops": {
      "totalWinnings": "0.00",
      "winningLines": 0,
      "largestLine": "0.00"
    },
    "totalPayout": "0.00"
  }
}
```

---

<a id="post-api-v1-admin-kubera-draws-drawid-result-check"></a>
### POST `/api/v1/admin/kubera-draws/:drawId/result/check`

Pre-check a Kubera result before publishing: runs every rule and shows the payout to customers and shops; returns the checkId the publish needs (valid 10 minutes, once)

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/kubera-draws/:drawId/result/check` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `results.declare` or `results.correct` |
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
| `action` | enum | no | one of `declare`, `correct`; default `"declare"` |

Example:

```json
{
  "numbers": {
    "A": "4",
    "B": "0",
    "C": "1",
    "D": "7",
    "E": "6",
    "F": "7",
    "G": "9",
    "H": "9",
    "I": "7",
    "J": "5"
  }
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "checkId": "112f54fd-4fab-4528-8e06-156973cd1a0d",
    "validUntil": "2001-01-09 14:10:00",
    "drawId": 7805,
    "drawAt": "2001-01-09 10:20:00",
    "action": "declare",
    "value": "A=4,B=0,C=1,D=7,E=6,F=7,G=9,H=9,I=7,J=5",
    "source": "random",
    "officialReference": null,
    "ticketLines": 0,
    "customers": {
      "totalWinnings": "0.00",
      "agentCommission": "0.00",
      "netToCustomers": "0.00",
      "winningLines": 0,
      "winningCustomers": 0,
      "largestWin": "0.00"
    },
    "shops": {
      "totalWinnings": "0.00",
      "winningLines": 0,
      "largestLine": "0.00"
    },
    "totalPayout": "0.00"
  }
}
```

---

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

Request: `GET /api/v1/admin/draws/3146/result/preview?winningNumber=1123`

```json
{
  "success": true,
  "data": {
    "drawId": 3146,
    "drawAt": "2001-03-01 13:05:00",
    "drawFinished": true,
    "resultDeclared": false,
    "totalWinnings": "200.00",
    "totalAgentCommission": "0.00",
    "netToCustomers": "200.00",
    "winningLines": 1,
    "winningUsers": 1,
    "largestWin": "200.00"
  }
}
```

**Error example — HTTP 422**

Request: `GET /api/v1/admin/draws/3146/result/preview?winningNumber=12a4`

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
    "requestId": "03100aae-5b16-426e-8f48-0f1adcc90f4f"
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

Request: `GET /api/v1/admin/kubera-draws/7830/result/preview?numbers=1000000000`

```json
{
  "success": true,
  "data": {
    "drawId": 7830,
    "drawAt": "2001-03-01 10:20:00",
    "drawFinished": true,
    "resultDeclared": false,
    "totalWinnings": "100.00",
    "totalAgentCommission": "0.00",
    "netToCustomers": "100.00",
    "winningLines": 1,
    "winningUsers": 1,
    "largestWin": "100.00"
  }
}
```

**Error example — HTTP 422**

Request: `GET /api/v1/admin/kubera-draws/7830/result/preview?numbers=123456789`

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
    "requestId": "62f330c2-8736-4712-b915-441e32776b89"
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

Request: `GET /api/v1/admin/draws/3115/result?limit=3`

```json
{
  "success": true,
  "data": {
    "drawId": 3115,
    "result": {
      "winningNumber": "4123"
    },
    "settlement": {
      "id": 658,
      "status": "settled",
      "totalWinnings": "232400.00",
      "totalAgentCommission": "250.00",
      "winningLines": 7,
      "winningUsers": 2,
      "settledAt": "2099-12-31 13:10:00"
    },
    "winners": [
      {
        "id": 5731,
        "user_id": 999,
        "user_name": "Sample Name",
        "game_type": "4D",
        "selected_position": "ABCD",
        "number": "4123",
        "count": 2,
        "amount": "13.00",
        "winning_amount": "200000.00"
      },
      {
        "id": 5729,
        "user_id": 999,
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
| `checkId` | string | no | uuid; checkId from POST …/result/check (required while RESULT_PRECHECK_REQUIRED is on) |

Example:

```json
{
  "winningNumber": "4512",
  "officialReference": "Dear Lottery test draw 05-01-2001"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "drawId": 3110,
    "winningNumber": "4512",
    "settlement": {
      "settlementId": 653,
      "totalWinnings": "0.00",
      "totalAgentCommission": "0.00",
      "winningLines": 0,
      "winningUsers": 0,
      "shop": {
        "shopWinnings": "1200.00",
        "shopWinningLines": 2
      }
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
    "requestId": "86ac828c-cecc-4708-ba01-8fec64010793"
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
| `checkId` | string | no | uuid; checkId from POST …/result/check (required while RESULT_PRECHECK_REQUIRED is on) |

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
    "drawId": 3110,
    "winningNumber": "0000",
    "previousNumber": "4512",
    "reversal": {
      "reversed": true,
      "totalWinnings": "0.00",
      "usersAffected": 0,
      "negativeBalances": []
    },
    "settlement": {
      "settlementId": 654,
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
    "requestId": "0a6850ea-aa9b-4218-bb32-5831534dfcdc"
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
    "drawId": 3115,
    "deletedNumber": "9993",
    "reversal": {
      "reversed": true,
      "totalWinnings": "103500.00",
      "usersAffected": 2,
      "negativeBalances": [
        {
          "userId": 999,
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
    "drawId": 7783,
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
      "id": 662,
      "status": "settled",
      "totalWinnings": "300.00",
      "totalAgentCommission": "10.00",
      "winningLines": 2,
      "winningUsers": 2,
      "settledAt": "2099-12-31 10:25:00"
    },
    "winners": [
      {
        "id": 1058,
        "user_id": 998,
        "user_name": "Sample Name",
        "game_type": "kubera",
        "selected_position": "A",
        "number": "3",
        "count": 2,
        "amount": "26.00",
        "winning_amount": "200.00"
      },
      {
        "id": 1059,
        "user_id": 999,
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
| `checkId` | string | no | uuid; checkId from POST …/result/check (required while RESULT_PRECHECK_REQUIRED is on) |

Example:

```json
{
  "numbers": {
    "A": "6",
    "B": "3",
    "C": "9",
    "D": "5",
    "E": "0",
    "F": "3",
    "G": "9",
    "H": "1",
    "I": "1",
    "J": "9"
  }
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "drawId": 7759,
    "numbers": {
      "A": "6",
      "B": "3",
      "C": "9",
      "D": "5",
      "E": "0",
      "F": "3",
      "G": "9",
      "H": "1",
      "I": "1",
      "J": "9"
    },
    "settlement": {
      "settlementId": 652,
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
    "code": "RESULT_NOT_DRAWN",
    "message": "Draw the random number for this draw first; only it can be declared",
    "requestId": "f6ee4306-dfb8-4678-9303-252b4ae55a0c"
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
| `checkId` | string | no | uuid; checkId from POST …/result/check (required while RESULT_PRECHECK_REQUIRED is on) |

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
    "drawId": 7783,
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
      "settlementId": 663,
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
      "drawn": "A=0,B=2,C=2,D=7,E=5,F=6,G=2,H=9,I=6,J=8"
    },
    "requestId": "e310cbc9-5512-47cf-ba95-4b31bd3308fe"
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
    "drawId": 7783,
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
  "subCategoryId": 97,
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
    "id": 98,
    "subCategoryId": 97,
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
    "requestId": "92d1d682-96ba-487c-ac02-bc05a5f22d6d"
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
    "id": 98,
    "subCategoryId": 97,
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
    "id": 99,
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
      "id": 3051,
      "subCategoryId": 6,
      "subCategoryName": "kerala lottery",
      "drawDate": "2026-12-06",
      "startTime": "15:15:00",
      "endTime": "15:00:00",
      "drawTime": "15:10:00",
      "resultDeclared": false,
      "ticketsSold": 0
    },
    {
      "id": 3055,
      "subCategoryId": 8,
      "subCategoryName": "shurabi lottery ",
      "drawDate": "2026-12-05",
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
    "total": 1791,
    "totalPages": 90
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
  "subCategoryId": 97,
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
    "id": 3113,
    "subCategoryId": 97,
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
    "requestId": "586dbf08-bfd1-4082-80eb-51b73ea0a136"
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
    "id": 3113,
    "subCategoryId": 97,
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
    "id": 3112,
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
    "requestId": "4da8a2a6-ea6e-426f-8536-9c54258c8630"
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
      "id": 7761,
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
      "id": 7762,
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
    "requestId": "a252c05a-42d6-42ba-89ac-ff9719b3e850"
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
    "id": 7784,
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
    "id": 7785,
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
    "id": 51,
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
    "requestId": "82a43ae0-2c86-407d-a34d-27a6e7fe6443"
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
    "id": 51,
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
    "requestId": "6b006194-48e7-4581-ae8c-97f7aebb27f5"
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
    "id": 51,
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
    "requestId": "65f46f03-6bed-4f32-a0a2-9c67e59a0b5d"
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
      "id": 346,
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
      "createdAt": "2026-12-05 07:45:13"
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
    "requestId": "9b577b27-db63-45a9-a26d-d3f74a7774e8"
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
    "id": 348,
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
    "createdAt": "2026-12-05 07:45:14"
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
    "id": 346,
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
    "lastLoginAt": "2026-12-05 07:45:15",
    "createdAt": "2026-12-05 07:45:13"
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
      "id": 348,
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
      "lastLoginAt": "2026-12-05 07:45:27",
      "createdAt": "2026-12-05 07:45:14"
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
    "id": 137,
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
      "id": 6724,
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
      "createdAt": "2026-12-05 07:47:48"
    },
    {
      "id": 6723,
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
      "createdAt": "2026-12-05 07:47:48"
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

<a id="get-api-v1-admin-customers-id-history"></a>
### GET `/api/v1/admin/customers/:id/history`

A customer's account history: approval, deposits and withdrawals with who decided, and every transaction

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/customers/:id/history` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `customers.view` or `transactions.view` |
| Headers | `Authorization: Bearer <token>` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; First day; default 89 days before `to` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$`; Last day; default today |

**Response — HTTP 200**

Request: `GET /api/v1/admin/customers/1002/history?from=2000-01-01&to=2099-12-31`

```json
{
  "success": true,
  "data": {
    "from": "2000-01-01",
    "to": "2099-12-31",
    "events": [
      {
        "at": "2026-12-05 07:46:18",
        "kind": "deposit",
        "title": "Deposit by UPI",
        "amount": "250.00",
        "status": "rejected",
        "reference": "APPROVALS-1796436977800",
        "account": "Paid to sachin (greatkhali.123gk@okaxis) · credits the wallet",
        "decidedBy": "superadmin",
        "decidedAt": "2026-12-05 07:46:17"
      },
      {
        "at": "2026-12-01 10:00:00",
        "kind": "withdrawal",
        "title": "Withdrawal",
        "amount": "10.00",
        "status": "Completed",
        "reference": "TXNAPPROVALS1796436978193",
        "account": "Debits winnings, then wallet · paid to the bank account on file",
        "decidedBy": "superadmin",
        "decidedAt": "2026-12-05 07:46:18"
      }
    ]
  }
}
```

---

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
| `status` | enum | no | one of `pending`, `accepted`, `rejected`, `expired` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": [
    {
      "creditedTo": {
        "upiAccount": {
          "id": 6,
          "name": "Sample Name",
          "upiId": "sample@okaxis"
        },
        "wallet": "customer wallet"
      },
      "decision": {
        "note": "Decided in the old panel"
      },
      "id": 149,
      "userId": 655,
      "customerName": "Sample Name",
      "payerName": "Sample Name",
      "amount": "300.00",
      "upiTransactionId": "ppohg34556h",
      "accountId": 6,
      "hasProof": true,
      "status": "accepted",
      "createdAt": "2026-11-29 10:26:52",
      "expiresAt": "2026-11-30 10:26:52"
    },
    {
      "creditedTo": {
        "upiAccount": {
          "id": 6,
          "name": "Sample Name",
          "upiId": "sample@okaxis"
        },
        "wallet": "customer wallet"
      },
      "decision": {
        "note": "Decided in the old panel"
      },
      "id": 148,
      "userId": 654,
      "customerName": "Sample Name",
      "payerName": "Sample Name",
      "amount": "500.00",
      "upiTransactionId": "123456789",
      "accountId": 6,
      "hasProof": true,
      "status": "accepted",
      "createdAt": "2026-11-29 10:26:05",
      "expiresAt": "2026-11-30 10:26:05"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 45,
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
  "decision": "reject"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "id": 216,
    "userId": 1002,
    "status": 2,
    "credited": "0.00"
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
    "requestId": "fdfb0c84-e00c-47cc-9dbd-955edcf92c5f"
  }
}
```

---

<a id="patch-api-v1-admin-deposits-id-expiry"></a>
### PATCH `/api/v1/admin/deposits/:id/expiry`

Extend or override a pending deposit expiry (super admin only)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/deposits/:id/expiry` |
| Auth | Bearer token of an **admin-panel user** (admin or staff) with permission `deposits.review` |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `id` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `expiresAt` | string | yes | pattern `^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$` |

Example:

```json
{
  "expiresAt": "string"
}
```

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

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
      "debitedFrom": "customer winnings, then wallet",
      "paidTo": {
        "holder": "Test Customer",
        "accountMasked": "****9012",
        "ifsc": "SBIN0001234"
      },
      "decision": {
        "note": "Decided in the old panel"
      },
      "id": 1055,
      "reference": "TXN1A21CB16F71000402F12F",
      "userId": 599,
      "customerName": "Sample Name",
      "amount": "100.00",
      "status": "Failed",
      "date": "2026-11-27 16:38:40"
    },
    {
      "debitedFrom": "customer winnings, then wallet",
      "paidTo": {
        "holder": "Test Customer",
        "accountMasked": "****9012",
        "ifsc": "SBIN0001234"
      },
      "decision": {
        "note": "Decided in the old panel"
      },
      "id": 985,
      "reference": "TXN1A1F9422814000319CC05",
      "userId": 599,
      "customerName": "Sample Name",
      "amount": "100.00",
      "status": "Completed",
      "date": "2026-11-20 19:30:24"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 10,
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
    "id": 1400,
    "userId": 1002,
    "status": "Completed",
    "amount": "10.00",
    "balances": {
      "winnings": "0.00",
      "wallet": "90.00"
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
    "requestId": "37811652-b584-4eee-bfa6-1bc6cc802e1b"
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
    "requestId": "466c22d0-b623-4d2d-b776-9d7b385a8774"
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

Request: `GET /api/v1/agent/buyers?game=digits&from=2025-11-18&to=2026-11-18`

```json
{
  "success": true,
  "data": {
    "rows": [
      {
        "userId": 29,
        "customerName": "Sample Name",
        "customerMobile": "9876543210",
        "purchases": 1691,
        "tickets": 13309,
        "sales": "277045.00",
        "winnings": "412550.00",
        "balance": "-135505.00",
        "lastBoughtAt": "2026-10-09 06:33:58"
      },
      {
        "userId": 28,
        "customerName": "Sample Name",
        "customerMobile": "9876543210",
        "purchases": 700,
        "tickets": 6360,
        "sales": "116332.00",
        "winnings": "2138550.00",
        "balance": "-2022218.00",
        "lastBoughtAt": "2026-10-22 13:54:24"
      }
    ],
    "totals": {
      "buyers": 3,
      "tickets": 19673,
      "sales": "393657.00",
      "winnings": "2551100.00",
      "balance": "-2157443.00"
    }
  }
}
```

_Lists shortened to 2 entries._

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
    "requestId": "0fce4793-40f2-4ec9-a507-ad12181ab450"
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
      "id": 992,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": 218,
      "agentName": "Sample Name",
      "agentReferralCode": "81077484",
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
    "id": 480,
    "subCategoryId": 7,
    "subCategoryName": "Dear lottery",
    "agentId": 219,
    "price1d": "13",
    "win1d": "100",
    "price2d": "13",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 1002,
        "typeId": 8,
        "typeName": "3D Diamond",
        "label": "3d diamond",
        "ticketPrice": "70",
        "winAbc": "30000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 1003,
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
        "id": 484,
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
    "createdAt": "2026-12-05 07:46:06"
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
    "requestId": "82917e0e-87fe-49a5-8e41-bf030086bdc5"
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
      "id": 998,
      "typeId": 188,
      "ticketPrice": "75",
      "winAbc": "10000",
      "winBc": "400",
      "winC": "40"
    },
    {
      "id": 999,
      "typeId": 189,
      "ticketPrice": "40",
      "winAbc": "0",
      "winBc": "0",
      "winC": "0"
    }
  ],
  "tiers4d": [
    {
      "id": 482,
      "typeId": 190,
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
    "id": 478,
    "subCategoryId": 97,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 218,
    "price1d": "20",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 998,
        "typeId": 188,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "75",
        "winAbc": "10000",
        "winBc": "400",
        "winC": "40"
      },
      {
        "id": 999,
        "typeId": 189,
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
        "id": 482,
        "typeId": 190,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "200000",
        "winBcd": "2000",
        "winCd": "200",
        "winD": "20"
      }
    ],
    "createdAt": "2026-12-05 07:44:55"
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
    "requestId": "23d403c9-35b5-4b3b-ab72-adb669224658"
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
      "id": 46,
      "subCategoryId": 2,
      "agentId": 219,
      "ticketName": "A-J",
      "price": "15.00",
      "winAmount": "150.00",
      "createdAt": "2026-12-05 07:46:07",
      "updatedAt": "2026-12-05 07:46:08"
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
    "id": 46,
    "subCategoryId": 2,
    "agentId": 219,
    "ticketName": "A-J",
    "price": "15.00",
    "winAmount": "160.00",
    "createdAt": "2026-12-05 07:46:07",
    "updatedAt": "2026-12-05 07:46:08"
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
    "requestId": "f99181df-f794-4bdd-8db9-519c49f9fab5"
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
            "ruleId": 246,
            "priceSelectionId": 1002,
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
        "id": 92,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-12-05 07:46:09"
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
"{\"success\":true,\"data\":{\"filter\":{\"kind\":\"digits\",\"from\":\"2000-01-01\",\"agentId\":12,\"to\":\"2026-12-05\"},\"lines\":[{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":154,\"ticketCommission\":\"308.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":51,\"ticketCommission\":\"102.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":22,\"ticketCommission\":\"220.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":30,\"ticketCommission\":\"600.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":30,\"ticketCommission\":\"60.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":5,\"ticketCommission\":\"50.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":33,\"ticketCommission\":\"165.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":27,\"ticketCommission\":\"540.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":6,\"ticketCommission\":\"30.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"180.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"360.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":125,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":130,\"ticketCommission\":\"390.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":350,\"ticketCommission\":\"700.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":470,\"ticketCommission\":\"940.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":450,\"ticketCommission\":\"900.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":2,\"ticketCommission\":\"10.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":87,\"ticketCommission\":\"870.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":2,\"ticketCommission\":\"6.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":58,\"ticketCommission\":\"116.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"125.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":5,\"ticketCommission\":\"15.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":28,\"ticketCommission\":\"56.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"250.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":75,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":250,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":185,\"ticketCommission\":\"370.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":160,\"ticketCommission\":\"320.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":135,\"ticketCommission\":\"270.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":15,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":50,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\""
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
        "id": 223,
        "agentId": 218,
        "agentName": "Sample Name",
        "date": "2026-12-05",
        "time": "07:45:00",
        "amount": "20.00"
      },
      {
        "id": 222,
        "agentId": 218,
        "agentName": "Sample Name",
        "date": "2026-12-05",
        "time": "07:45:00",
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
      "id": 1407,
      "transactionId": "A2TX1012",
      "userId": 1012,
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

<a id="get-api-v1-agent-shops"></a>
### GET `/api/v1/agent/shops`

Shops assigned to me, with region, area and activity

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/shops` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

---

<a id="get-api-v1-agent-shop-reports-summary"></a>
### GET `/api/v1/agent/shop-reports/summary`

Sales, winnings and balance for my assigned shops or one selected shop

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/shop-reports/summary` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `shopId` | integer | no | — |
| `format` | enum | no | one of `json`, `csv`; default `"json"` |

**Response** — no recorded example yet (not exercised by the test suite); see the conventions above for the envelope.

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
  "user_id": "1002"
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
  "mobileNo": "9876543210"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Registered",
  "user_id": "1002",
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
      "id": "4",
      "bannerImage": "https://chakrayudha.in/uploads/banners/1795929418_seo.webp"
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
  "user_id": "1008"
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
  "user_id": "1008",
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
  "user_id": "1008",
  "ticket_id": "3"
}
```

**Response — HTTP 200**

```json
{
  "userId": "1008",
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
  "userId": "1008",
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
  "user_id": "1008",
  "ticket_id": "3"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "userId": "1008",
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
  "user_id": "1008"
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
          "id": "1062",
          "user_id": "1008",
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
          "id": "1063",
          "user_id": "1008",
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
  "user_id": "1008"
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
          "id": "1063",
          "user_id": "1008",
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
          "id": "1062",
          "user_id": "1008",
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
  "user_id": "1008"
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
          "id": "1062",
          "user_id": "1008",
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
  "user_id": "1008"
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
  "user_id": "1008"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Unread notifications retrieved successfully",
  "data": [
    {
      "id": "1635",
      "user_id": "1008",
      "title": "Hello",
      "message": "First",
      "read_status": "0",
      "sent_date": "2026-11-01 10:00:00"
    },
    {
      "id": "1636",
      "user_id": "1008",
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
  "user_id": "1008"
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

Request: `GET /chakra/admin/auth/markNotificationsasread?user_id=1008`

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
  "user_id": "1008",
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
  "userId": 994,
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
  "userId": 994,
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
  "userId": 994,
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
  "user_id": "1003"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Profile fetched successfully",
  "user_id": "1003",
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
  "user_id": "1003",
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
  "user_id": "1004"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully fetched transactions",
  "transaction_list": [
    {
      "id": "1401",
      "transaction_id": "TXN1A243FD3A2E00010534BB",
      "transaction_type": "Withdrawal",
      "amount": "500.00",
      "date": "2026-12-05 07:46:38",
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
  "user_id": "1003",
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
  "user_id": "1003",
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
  "user_id": "1003"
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
  "user_id": "1003",
  "name": "Sample Name",
  "amount": "500",
  "transactionId": "T80e47fed80154a44a0",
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
  "user_id": "1004",
  "amount": "500"
}
```

**Response — HTTP 200**

```json
{
  "status": "success",
  "message": "Withdrawal request received",
  "transaction_id": "TXN1A243FD3A2E00010534BB"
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
  "user_id": "135",
  "shop_name": "P4 Shop",
  "mobile": "9876543210",
  "unique_name": "ZQ9",
  "region_id": "135",
  "region_name": "P4 Test Region",
  "area_id": "96",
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
  "region_id": "135",
  "area_id": "96",
  "unique_name": "zq9"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Registered",
  "user_id": "135",
  "shop_name": "P4 Shop",
  "mobile": "9876543210",
  "unique_name": "ZQ9",
  "region_id": "135",
  "region_name": "P4 Test Region",
  "area_id": "96",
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
      "id": "85",
      "region_name": "Coimbatore"
    },
    {
      "id": "29",
      "region_name": "Dindugal"
    }
  ]
}
```

_Lists shortened to 2 entries._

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
  "region_id": "135"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Success",
  "data": [
    {
      "id": "96",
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
  "user_id": "135"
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
  "user_id": "135"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Retrieved",
  "digits_list": [
    {
      "ticket_id": "3111",
      "sub_category_id": "7",
      "category_name": "Dear lottery",
      "time": "12:55",
      "start_time": "08:00",
      "end_time": "13:05",
      "date": "06-01-2001",
      "region_id": "135"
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
  "id": "3110",
  "user_id": "135"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Successfully Retrieved",
  "game_details": [
    {
      "game_id": "3110",
      "sub_category_id": "7",
      "category_name": "Dear lottery",
      "1D": {
        "ticket_price": "13.00",
        "win_amount": "100"
      },
      "2D": {
        "ticket_price": "13.00",
        "win_amount": "1000"
      },
      "3D": [
        {
          "3d_id": "9",
          "name": "Sample Name",
          "ticket_price": "70.00",
          "winning_amounts": {
            "C": "100",
            "BC": "1000",
            "ABC": "30000"
          }
        },
        {
          "3d_id": "10",
          "name": "Sample Name",
          "ticket_price": "35.00",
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
          "ticket_price": "25.00",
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
  "user_id": "135"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "message": "Kubera games fetched successfully!",
  "data": [
    {
      "id": "7759",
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
  "user_id": "135",
  "sub_category": "7"
}
```

**Response — HTTP 200**

```json
{
  "status": 1,
  "message": "Tickets fetched sucessfully",
  "user_id": "135",
  "draw_date": "05-01-2001",
  "sub_category": "Dear lottery",
  "total_count": 4,
  "total_amount": 109,
  "total_winning": 1200,
  "tickets": {
    "08:00 AM - 01:05 PM": [
      {
        "game_id": "3110",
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
        "game_id": "3110",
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
  "user_id": "135"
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
      "total_winning": 0,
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
            "total_winning": "0.00",
            "status": "Lost"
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
  "user_id": "135",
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
          "winning": "0.00",
          "balance": "65.00"
        }
      ],
      "total_sales": "174.00",
      "total_winning": "1200.00",
      "balance": "-1026.00"
    }
  ],
  "overall_total": {
    "sales": "174.00",
    "winning": "1200.00",
    "balance": "-1026.00"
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
      "id": "239",
      "game_name": "7759",
      "draw_date": "2001-01-05",
      "winning_numbers_a": "6",
      "winning_numbers_b": "3",
      "winning_numbers_c": "9",
      "winning_numbers_d": "5",
      "winning_numbers_e": "0",
      "winning_numbers_f": "3",
      "winning_numbers_g": "9",
      "winning_numbers_h": "1",
      "winning_numbers_i": "1",
      "winning_numbers_j": "9"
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
  "user_id": "135"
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
  "user_id": "135"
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
  "userId": 135,
  "game_id": 3110,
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
  "userId": 135,
  "game_id": 7759,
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
  "userId": 135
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
  "userId": 135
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
  "uptimeSeconds": 4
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
    "latencyMs": 26.9691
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
process_cpu_user_seconds_total{app="chakra-api",instance="0"} 2.407

# HELP process_cpu_system_seconds_total Total system CPU time spent in seconds.
# TYPE process_cpu_system_seconds_total counter
process_cpu_system_seconds_total{app="chakra-api",instance="0"} 0.422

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

