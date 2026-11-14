# API reference — Chakrayudha Lottery (Node.js backend)

Generated 2026-11-07 by `npm run docs:api` from the code (OpenAPI), the legacy route list and **real request/response examples recorded while the test suite runs**. Personal data in the examples is replaced by placeholders. Do not edit by hand — regenerate. Postman: `postman/chakra-api.postman_collection.json` (+ `postman/chakra-local.postman_environment.json`).

## Conventions

| | |
| --- | --- |
| Base URL | `http://localhost:4000` locally; production URL set at deployment |
| v1 API | `/api/v1/…` — JSON in, JSON out |
| Legacy API | `/chakra/admin/auth/…` — the routes the current Android app calls, same request fields and response bodies as PHP; form fields (`application/x-www-form-urlencoded` or multipart); always HTTP 200 with `status` in the body (except 5xx) |
| Authentication (v1) | `Authorization: Bearer <accessToken>`. Customers: `POST /api/v1/auth/customer/otp` → `POST /api/v1/auth/customer/otp/verify`. Admins and agents: `POST /api/v1/auth/staff/login`. Access tokens last 15 min; renew with `POST /api/v1/auth/refresh` (refresh tokens are single-use, 30 days) |
| Authentication (legacy) | None — the app sends `user_id` (PHP behaviour, see security review) |
| Success (v1) | `{ "success": true, "data": …, "meta": { "page", "limit", "total", "totalPages" } }` (`meta` on paginated lists) |
| Error (v1) | `{ "success": false, "error": { "code", "message", "details", "requestId" } }` with HTTP 400/401/403/404/409/422/429/503 |
| Pagination | `?page=1&limit=20` (max 100) |
| Idempotency | Money-moving POSTs need `Idempotency-Key: <uuid>` (new per user action). A retry with the same key returns the first answer (`Idempotent-Replayed: true`) |
| Rate limits | Per IP (all routes), OTP, login, purchases and deposits/withdrawals per customer → `429` + `Retry-After` |
| Busy | `503 SERVICE_BUSY` + `Retry-After` when the server is overloaded — safe to retry |
| Money | Decimal strings with 2 decimals, e.g. `"1250.00"`; times are IST |
| Request id | Every response has `X-Request-Id`; quote it when reporting a problem |

### Common error codes

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `BAD_REQUEST`, `IDEMPOTENCY_KEY_REQUIRED` | Malformed request / missing Idempotency-Key |
| 401 | `UNAUTHORIZED`, `TOKEN_EXPIRED` | No or invalid token — log in or refresh |
| 403 | `FORBIDDEN` | Your role may not use this endpoint |
| 404 | `NOT_FOUND` | Unknown id |
| 409 | e.g. `INSUFFICIENT_BALANCE`, `BOOKING_CLOSED`, `RESULT_EXISTS`, `*_IN_USE`, `*_EXISTS` | Business rule refused the action |
| 413 | `FILE_TOO_LARGE` | Upload above 5 MB |
| 422 | `VALIDATION_FAILED` (`details`: field + message), `INVALID_FILE` | Input not valid |
| 429 | `RATE_LIMITED`, `OTP_RATE_LIMITED`, `LOGIN_RATE_LIMITED`, `PURCHASE_RATE_LIMITED`, `WALLET_RATE_LIMITED` | Too many requests |
| 503 | `SERVICE_BUSY` | Overloaded; retry after `Retry-After` seconds |

## Contents

- **Auth**
  - [`POST /api/v1/auth/customer/signup`](#post-api-v1-auth-customer-signup) — Register a customer and send a signup OTP
  - [`POST /api/v1/auth/customer/otp`](#post-api-v1-auth-customer-otp) — Send a login OTP to an existing customer
  - [`POST /api/v1/auth/customer/otp/verify`](#post-api-v1-auth-customer-otp-verify) — Verify the OTP and receive tokens
  - [`POST /api/v1/auth/staff/login`](#post-api-v1-auth-staff-login) — Admin or agent login with username and password
  - [`POST /api/v1/auth/refresh`](#post-api-v1-auth-refresh) — Exchange a refresh token for a new token pair (rotation)
  - [`POST /api/v1/auth/logout`](#post-api-v1-auth-logout) — Revoke a refresh token
  - [`GET /api/v1/auth/session`](#get-api-v1-auth-session) — Identity of the current access token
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
- **Results**
  - [`GET /api/v1/results/digits`](#get-api-v1-results-digits) — Digit results of a day (null number = not declared yet)
  - [`GET /api/v1/results/kubera`](#get-api-v1-results-kubera) — Kubera results of a day
  - [`GET /api/v1/results/digits/history`](#get-api-v1-results-digits-history) — Latest declared results of a lottery
- **Wallet**
  - [`GET /api/v1/payment-accounts/current`](#get-api-v1-payment-accounts-current) — UPI account to pay a deposit into (rotates by time slot)
  - [`GET /api/v1/me/deposits`](#get-api-v1-me-deposits) — My deposit requests
  - [`POST /api/v1/me/deposits`](#post-api-v1-me-deposits) — Submit a deposit (UPI payment proof, multipart)
  - [`GET /api/v1/me/withdrawals`](#get-api-v1-me-withdrawals) — My withdrawal requests
  - [`POST /api/v1/me/withdrawals`](#post-api-v1-me-withdrawals) — Request a withdrawal (Idempotency-Key header required)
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
  - [`PATCH /api/v1/admin/users/:id`](#patch-api-v1-admin-users-id) — Edit name, mobile, agent or wallet (wallet needs a reason; audited)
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
- **Admin: jobs**
  - [`GET /api/v1/admin/jobs`](#get-api-v1-admin-jobs) — Job schedule, mode and recent runs
  - [`POST /api/v1/admin/jobs/:name/run`](#post-api-v1-admin-jobs-name-run) — Run a job now (shadow = check only, live = do the work)
- **Admin: reports**
  - [`GET /api/v1/admin/dashboard`](#get-api-v1-admin-dashboard) — Admin dashboard counters, earnings and work queues
  - [`GET /api/v1/agent/dashboard`](#get-api-v1-agent-dashboard) — Agent dashboard: own customers and commission
  - [`GET /api/v1/admin/draws/:drawId/bidding`](#get-api-v1-admin-draws-drawid-bidding) — Tickets sold per number/position/tier, with holds
  - [`GET /api/v1/admin/draws/:drawId/bidding.csv`](#get-api-v1-admin-draws-drawid-bidding-csv) — Bidding report as CSV
  - [`PUT /api/v1/admin/draws/:drawId/holds`](#put-api-v1-admin-draws-drawid-holds) — Hold tickets of a position/tier (0 removes; max = tickets sold)
  - [`GET /api/v1/admin/kubera-draws/:drawId/bidding`](#get-api-v1-admin-kubera-draws-drawid-bidding) — Kubera tickets sold per position and number
- **Admin: results**
  - [`GET /api/v1/admin/draws/:drawId/result`](#get-api-v1-admin-draws-drawid-result) — Result, payout summary and winners of a digit draw
  - [`POST /api/v1/admin/draws/:drawId/result`](#post-api-v1-admin-draws-drawid-result) — Declare a digit result and pay the winners
  - [`PUT /api/v1/admin/draws/:drawId/result`](#put-api-v1-admin-draws-drawid-result) — Correct a digit result: reverses the previous payout and pays the new winners
  - [`DELETE /api/v1/admin/draws/:drawId/result`](#delete-api-v1-admin-draws-drawid-result) — Delete a digit result and reverse its payout
  - [`GET /api/v1/admin/kubera-draws/:drawId/result`](#get-api-v1-admin-kubera-draws-drawid-result) — Result, payout summary and winners of a Kubera draw
  - [`POST /api/v1/admin/kubera-draws/:drawId/result`](#post-api-v1-admin-kubera-draws-drawid-result) — Declare a Kubera result and pay the winners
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
- **Admin: wallet**
  - [`GET /api/v1/admin/deposits`](#get-api-v1-admin-deposits) — Deposit requests
  - [`PUT /api/v1/admin/deposits/:id`](#put-api-v1-admin-deposits-id) — Accept (credits the stored amount) or reject a pending deposit
  - [`GET /api/v1/admin/deposits/:id/proof`](#get-api-v1-admin-deposits-id-proof) — Download the payment proof of a deposit
  - [`GET /api/v1/admin/withdrawals`](#get-api-v1-admin-withdrawals) — Withdrawal requests
  - [`PUT /api/v1/admin/withdrawals/:id`](#put-api-v1-admin-withdrawals-id) — Complete (deducts winnings first, then wallet) or fail a pending withdrawal
- **Agent**
  - [`GET /api/v1/agent/users`](#get-api-v1-agent-users) — My customers
  - [`GET /api/v1/agent/price-tables`](#get-api-v1-agent-price-tables) — My digit price tables
  - [`GET /api/v1/agent/price-tables/:id`](#get-api-v1-agent-price-tables-id) — One of my digit price tables
  - [`PUT /api/v1/agent/price-tables/:id`](#put-api-v1-agent-price-tables-id) — Edit my prices and tiers
  - [`GET /api/v1/agent/kubera-prices`](#get-api-v1-agent-kubera-prices) — My Kubera prices
  - [`PATCH /api/v1/agent/kubera-prices/:id`](#patch-api-v1-agent-kubera-prices-id) — Edit my Kubera price
  - [`GET /api/v1/agent/commissions`](#get-api-v1-agent-commissions) — My commission rules (set by the admin)
  - [`GET /api/v1/agent/commission-report`](#get-api-v1-agent-commission-report) — My commission per draw/position/tier
  - [`GET /api/v1/agent/payouts`](#get-api-v1-agent-payouts) — My payouts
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
    "userId": 6410,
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
    "requestId": "472e69ab-9b41-4002-8eb4-951f5774f9d1"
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
    "requestId": "b56d2f9d-454b-46f7-95e7-fe772ee06f63"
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
      "id": 6410,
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
    "requestId": "9d4c233c-2d2d-4959-84d9-fa47228db147"
  }
}
```

---

<a id="post-api-v1-auth-staff-login"></a>
### POST `/api/v1/auth/staff/login`

Admin or agent login with username and password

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
      "id": 103,
      "name": "Sample Name",
      "role": "agent"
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
    "requestId": "5ecb6479-27fd-4c88-a3e5-20f8c6b69225"
  }
}
```

---

<a id="post-api-v1-auth-refresh"></a>
### POST `/api/v1/auth/refresh`

Exchange a refresh token for a new token pair (rotation)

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
    "requestId": "263610bd-a0df-482e-8f66-f1feae186ffd"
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

Identity of the current access token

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
    "type": "customer",
    "id": 12,
    "role": "customer"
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
    "requestId": "89b73c3c-1278-41d5-9d75-744af8c6e18b"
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
    "requestId": "714b1fd6-c54f-4f42-a91a-618a09292060"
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
    "requestId": "3c23ff66-2caa-427c-9bdc-fbdc3419eed6"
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
    "requestId": "d72f75ef-f0fb-4ec9-a5fe-de3a8d6214db"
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
    "requestId": "3ec7cef1-1163-4924-8813-063fed9560e9"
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
    "id": 6415,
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
    "requestId": "bec5f648-bba7-4035-8b0d-74b66c86e59c"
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
      "id": 2679,
      "reference": "TXN1A1B413EB160001F2B277",
      "type": "Withdrawal",
      "amount": "500.00",
      "status": "Failed",
      "date": "2026-11-07 09:06:06"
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
    "requestId": "75e4c9a4-4cce-465c-a22c-5eca9131f534"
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
        "id": 8266,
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
        "id": 8267,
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
    "requestId": "40790225-ba0c-41a6-ad4c-5fcfa6f8c8c3"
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
      "id": 628,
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
      "id": 627,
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
      "id": 4730,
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
    "id": 86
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
    "transactionId": "TXN1A1B41331460007750592",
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
    "requestId": "d6923fa3-cd34-406a-a5b6-c9e787145a3b"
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
    "transactionId": "TXN1A1B41335C000091AE2D9",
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
    "requestId": "2114c44a-7670-4952-8b31-1521aba62888"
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
    "requestId": "e2a2ba5c-5576-48ba-b1c7-90751bfd4c3b"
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
    "requestId": "5cdc7ddb-215a-478d-83b9-bac415364ee1"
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
      "id": 135,
      "amount": "250.50",
      "upiTransactionId": "UPI7f34c2c9-d29",
      "accountId": 6,
      "status": "pending",
      "createdAt": "2026-11-07 09:06:07"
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
  "upiTransactionId": "UPI7f34c2c9-d29",
  "accountId": "6"
}
```

Files: `proof` (image/webp)

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 135,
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
    "requestId": "3493bd31-33e1-4317-90e5-d21d237f1d72"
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
    "id": 2682,
    "reference": "TXN1A1B413EFF80003CBD97A",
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
    "requestId": "61022ae5-3d8b-495a-af75-24621b949fa4"
  }
}
```

---

## Admin: agents

<a id="get-api-v1-admin-agents"></a>
### GET `/api/v1/admin/agents`

Agents with customers and commission totals

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/agents` |
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
    "id": 103,
    "name": "Sample Name",
    "phone": "9876543210",
    "email": "user@example.com",
    "username": "Sample Name",
    "referralCode": "A2812590",
    "status": "active",
    "createdAt": "2026-11-07 09:05:04",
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
    "requestId": "85b9817f-1985-47a7-9a51-855674be5b59"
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
| Auth | Bearer token of the **super admin** |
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
    "referralCode": "711F36CC",
    "status": "active",
    "createdAt": "2026-11-07 09:05:57",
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
| Auth | Bearer token of the **super admin** |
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
    "referralCode": "711F36CC",
    "status": "active",
    "createdAt": "2026-11-07 09:05:57",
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
| Auth | Bearer token of the **super admin** |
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
    "id": 103,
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
    "requestId": "012b737c-4410-46a6-a820-10028dae0a30"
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
| Auth | Bearer token of the **super admin** |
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
      "id": 6404,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": 103,
      "agentName": "Sample Name",
      "agentReferralCode": "A2812590",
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
| Auth | Bearer token of the **super admin** |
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
            "ruleId": 136,
            "priceSelectionId": 312,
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
        "id": 34,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-11-07 09:05:58"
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
| Auth | Bearer token of the **super admin** |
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
      "priceSelectionId": 308,
      "ticketCom": "5",
      "winAbcCom": 50,
      "winBcCom": 10,
      "winCCom": 1
    }
  ],
  "tiers4d": [
    {
      "priceSelectionId": 149,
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
        "subCategoryId": 36,
        "lotteryId": 142,
        "com1d": "1",
        "com2d": "2",
        "winCom1d": "3",
        "winCom2d": "4",
        "tiers3d": [
          {
            "ruleId": 133,
            "priceSelectionId": 308,
            "label": "P9 Diamond",
            "ticketCom": "5",
            "winAbcCom": 50,
            "winBcCom": 10,
            "winCCom": 1
          }
        ],
        "tiers4d": [
          {
            "ruleId": 134,
            "priceSelectionId": 149,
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
    "requestId": "e2a9be5c-712a-4927-ad2b-4f04e2bb5e97"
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
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
        "subCategoryId": 36,
        "lotteryId": 142,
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
        "id": 33,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-11-07 09:05:05"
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
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
    "id": 108,
    "agent_id": 103,
    "date": "2026-11-07",
    "time": "09:05:06",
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
    "requestId": "1148a7d3-40d1-4d8d-a80b-1f5c94cfd8e1"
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
| Auth | Bearer token of the **super admin** |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `from` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `to` | string | no | pattern `^\d{4}-\d{2}-\d{2}$` |
| `agentId` | integer | no | — |

**Response — HTTP 200**

Request: `GET /api/v1/admin/agent-payouts?agentId=103`

```json
{
  "success": true,
  "data": {
    "payouts": [
      {
        "id": 111,
        "agentId": 103,
        "agentName": "Sample Name",
        "date": "2026-11-07",
        "time": "09:05:07",
        "amount": "20.00"
      },
      {
        "id": 110,
        "agentId": 103,
        "agentName": "Sample Name",
        "date": "2026-11-07",
        "time": "09:05:07",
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
| Auth | Bearer token of the **super admin** |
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
"{\"success\":true,\"data\":{\"filter\":{\"kind\":\"digits\",\"agentId\":12,\"from\":\"2000-01-01\",\"to\":\"2099-12-31\"},\"lines\":[{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":154,\"ticketCommission\":\"308.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":51,\"ticketCommission\":\"102.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":22,\"ticketCommission\":\"220.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":30,\"ticketCommission\":\"600.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":30,\"ticketCommission\":\"60.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":5,\"ticketCommission\":\"50.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":33,\"ticketCommission\":\"165.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":27,\"ticketCommission\":\"540.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":6,\"ticketCommission\":\"30.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"360.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"180.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":125,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":130,\"ticketCommission\":\"390.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":350,\"ticketCommission\":\"700.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":470,\"ticketCommission\":\"940.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":450,\"ticketCommission\":\"900.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":87,\"ticketCommission\":\"870.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":2,\"ticketCommission\":\"10.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":2,\"ticketCommission\":\"6.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":58,\"ticketCommission\":\"116.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"125.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":5,\"ticketCommission\":\"15.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":28,\"ticketCommission\":\"56.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"250.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":75,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":250,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":185,\"ticketCommission\":\"370.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":160,\"ticketCommission\":\"320.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":135,\"ticketCommission\":\"270.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":50,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":15,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\""
```

---

## Admin: catalogue

<a id="get-api-v1-admin-categories"></a>
### GET `/api/v1/admin/categories`

Game sub-categories

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/categories` |
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
    "id": 36,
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
    "requestId": "f031e7ba-ef81-4a91-a456-e777f9824114"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 37,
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
| Auth | Bearer token of the **super admin** |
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
    "id": 36,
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
    "requestId": "5be86e3e-8f39-4c19-bacb-f9b737a564c6"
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
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
  "subCategoryId": 36,
  "gameType": "3D",
  "name": "Sample Name"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "id": 76,
    "subCategoryId": 36,
    "gameType": "3D",
    "name": "Sample Name",
    "createdAt": "2026-11-07 09:05:02"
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
    "requestId": "68ec0ac1-b912-49f0-8972-78cbfcbebf38"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 79,
    "subCategoryId": 37,
    "gameType": "3D",
    "name": "Sample Name",
    "createdAt": "2026-11-07 09:05:57"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 76,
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
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
  "subCategoryId": 36,
  "agentId": 0,
  "price1d": "10",
  "win1d": "100",
  "price2d": 20,
  "win2d": "1000",
  "tiers3d": [
    {
      "typeId": 76,
      "ticketPrice": "70",
      "winAbc": "25000",
      "winBc": "1000",
      "winC": "100"
    },
    {
      "typeId": 77,
      "ticketPrice": "35",
      "winAbc": "10000",
      "winBc": "500",
      "winC": "50"
    }
  ],
  "tiers4d": [
    {
      "typeId": 78,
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
    "id": 142,
    "subCategoryId": 36,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 299,
        "typeId": 76,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "70",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 300,
        "typeId": 77,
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
        "id": 145,
        "typeId": 78,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-07 09:05:03"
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
    "requestId": "34be2f12-195a-443a-8450-0f4a74ebdf13"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 142,
    "subCategoryId": 36,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 299,
        "typeId": 76,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "70",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 300,
        "typeId": 77,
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
        "id": 145,
        "typeId": 78,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-07 09:05:03"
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
| Auth | Bearer token of the **super admin** |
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
      "id": 299,
      "typeId": 76,
      "ticketPrice": "75",
      "winAbc": "25000",
      "winBc": "1000",
      "winC": "100"
    },
    {
      "typeId": 77,
      "ticketPrice": "40"
    }
  ],
  "tiers4d": [
    {
      "id": 145,
      "typeId": 78,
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
    "id": 142,
    "subCategoryId": 36,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 0,
    "price1d": "10",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 299,
        "typeId": 76,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "75",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 301,
        "typeId": 77,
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
        "id": 145,
        "typeId": 78,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-07 09:05:03"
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
        300
      ],
      "tiers4d": [],
      "openTickets": 1
    },
    "requestId": "8a93a9d4-d43b-408a-a403-8828e250bea3"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 142,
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
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
    "id": 13,
    "subCategoryId": 2,
    "agentId": 106,
    "ticketName": "A-J",
    "price": "14.00",
    "winAmount": "150.00",
    "createdAt": "2026-11-07 09:05:58",
    "updatedAt": "2026-11-07 09:05:58"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 13,
    "subCategoryId": 2,
    "agentId": 106,
    "ticketName": "A-J",
    "price": "15.00",
    "winAmount": "150.00",
    "createdAt": "2026-11-07 09:05:58",
    "updatedAt": "2026-11-07 09:05:58"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 13,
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
| Auth | Bearer token of the **super admin** |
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
      "id": 6404,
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
      "id": 6403,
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
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
    "id": 6413,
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

Edit name, mobile, agent or wallet (wallet needs a reason; audited)

| | |
| --- | --- |
| Endpoint | `PATCH {baseUrl}/api/v1/admin/users/:id` |
| Auth | Bearer token of the **super admin** |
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
    "id": 6403,
    "name": "Sample Name",
    "mobile": "9876543210",
    "wallet": "500.00",
    "winnings": "0.00",
    "agentId": null,
    "agentName": null,
    "agentReferralCode": null,
    "referralCode": null,
    "profileImageUrl": null,
    "updatedAt": "2026-11-07 09:05:07",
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
    "requestId": "3c3cbfea-2a5d-4c36-b436-bff5913bb42d"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 6403,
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
    "requestId": "d65e1beb-0729-4124-b135-7cf75bb17cc8"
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
| Auth | Bearer token of the **super admin** |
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

Request: `GET /api/v1/admin/transactions?limit=2`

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
    "limit": 2,
    "total": 366,
    "totalPages": 183
  }
}
```

---

## Admin: engagement

<a id="get-api-v1-admin-banners"></a>
### GET `/api/v1/admin/banners`

All banners

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/banners` |
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
    "id": 24,
    "title": "Phase9 test banner",
    "description": "",
    "imageUrl": "http://localhost:4000/uploads/banners/1794022508_promoone.png",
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
    "requestId": "225b072d-8bbc-4b84-bb38-661139ac3da9"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 24,
    "title": "Phase9 test banner",
    "description": "",
    "imageUrl": "http://localhost:4000/uploads/banners/1794022508_promoone.png",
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
| Auth | Bearer token of the **super admin** |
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
    "id": 24,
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
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
    "id": 34,
    "name": "Sample Name",
    "upiId": "sample@okaxis",
    "timeSlot": "06:00 AM - 09:00 AM",
    "qrCodeUrl": "http://localhost:4000/uploads/qr_image/a538b2892b09cae68c32b296b4bb4e9a.png"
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
    "requestId": "9e9264e3-d987-4d12-97b1-924d8502fb97"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 35,
    "name": "Sample Name",
    "upiId": "sample@okaxis",
    "timeSlot": "09:00 AM - 12:00 PM",
    "qrCodeUrl": "http://localhost:4000/uploads/qr_image/f24f485997f396187ad0774eaa648c35.png"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 34,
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
| Auth | Bearer token of the **super admin** |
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
      "id": 4696,
      "title": "phase9-test-5232ea43",
      "message": "hello all",
      "sentDate": "2026-11-07 09:05:09",
      "recipients": 27,
      "read": 0
    },
    {
      "id": 4695,
      "title": "phase9-test-5232ea43",
      "message": "hello one",
      "sentDate": "2026-11-07 09:05:09",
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
| Auth | Bearer token of the **super admin** |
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
  "title": "phase9-test-5232ea43",
  "message": "hello one",
  "userId": 6404
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "title": "phase9-test-5232ea43",
    "message": "hello one",
    "sentDate": "2026-11-07 09:05:09",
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
| Auth | Bearer token of the **super admin** |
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
    "id": 4727,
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
| Auth | Bearer token of the **super admin** |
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
    "id": 4696,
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
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `ids` | integer[] | no | max 500 items |

Example:

```json
{
  "ids": [
    84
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

## Admin: jobs

<a id="get-api-v1-admin-jobs"></a>
### GET `/api/v1/admin/jobs`

Job schedule, mode and recent runs

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/jobs` |
| Auth | Bearer token of the **super admin** |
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
        "id": "386",
        "job": "digit-draws",
        "runKey": "manual-20990203002200-d1a6b5",
        "status": "succeeded",
        "startedAt": "2099-02-03 00:22:00",
        "finishedAt": "2099-02-03 00:22:00",
        "error": null,
        "details": {
          "mode": "live",
          "created": 9,
          "expected": 9,
          "createdDraws": [
            {
              "category": "1",
              "end_time": "15:00:00",
              "draw_date": "2099-02-04",
              "draw_time": "15:10:00",
              "start_time": "15:15:00",
              "templateId": 1,
              "sub_category": "6"
            },
            {
              "category": "1",
              "end_time": "12:55:00",
              "draw_date": "2099-02-03",
              "draw_time": "13:05:00",
              "start_time": "08:00:00",
              "templateId": 2,
              "sub_category": "7"
            }
          ]
        }
      },
      {
        "id": "380",
        "job": "digit-draws",
        "runKey": "2099-02-03",
        "status": "succeeded",
        "startedAt": "2099-02-03 00:53:00",
        "finishedAt": "2099-02-03 00:53:00",
        "error": null,
        "details": {
          "mode": "shadow",
          "missing": [],
          "expected": 9,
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
| Auth | Bearer token of the **super admin** |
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
    "runKey": "manual-20261107090534-bebf08",
    "mode": "shadow",
    "status": "succeeded",
    "runId": 393,
    "details": {
      "drawDate": "2099-02-02",
      "subCategories": 1,
      "draws": 21,
      "problems": []
    },
    "durationMs": 171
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
    "requestId": "744859d0-c384-4622-b591-e4d490131c52"
  }
}
```

---

## Admin: reports

<a id="get-api-v1-admin-dashboard"></a>
### GET `/api/v1/admin/dashboard`

Admin dashboard counters, earnings and work queues

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/dashboard` |
| Auth | Bearer token of an **admin** (super admin or admin) |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "users": 27,
    "draws": 1699,
    "results": 34,
    "transactions": 366,
    "earnedToday": "0.00",
    "pendingDeposits": 8,
    "pendingWithdrawals": 1,
    "ticketSalesToday": "0.00"
  }
}
```

---

<a id="get-api-v1-agent-dashboard"></a>
### GET `/api/v1/agent/dashboard`

Agent dashboard: own customers and commission

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/agent/dashboard` |
| Auth | Bearer token of an **agent** |
| Headers | `Authorization: Bearer <token>` |

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "customers": 2,
    "draws": 1699,
    "results": 34,
    "commissionEarned": "511.00",
    "totalSales": "2440.00"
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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

Request: `GET /api/v1/admin/draws/3/bidding?userId=6417`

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
| Auth | Bearer token of an **admin** (super admin or admin) |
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

Request: `GET /api/v1/admin/draws/3/bidding.csv?userId=6417`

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
| Auth | Bearer token of an **admin** (super admin or admin) |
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
    "requestId": "eb7d8fb4-0102-423d-a245-c4b3053110e8"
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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

Request: `GET /api/v1/admin/kubera-draws/50/bidding?userId=6417`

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

## Admin: results

<a id="get-api-v1-admin-draws-drawid-result"></a>
### GET `/api/v1/admin/draws/:drawId/result`

Result, payout summary and winners of a digit draw

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws/:drawId/result` |
| Auth | Bearer token of an **admin** (super admin or admin) |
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

Request: `GET /api/v1/admin/draws/2097/result?limit=3`

```json
{
  "success": true,
  "data": {
    "drawId": 2097,
    "result": {
      "winningNumber": "4123"
    },
    "settlement": {
      "id": 126,
      "status": "settled",
      "totalWinnings": "232400.00",
      "totalAgentCommission": "250.00",
      "winningLines": 7,
      "winningUsers": 2,
      "settledAt": "2099-12-31 13:10:00"
    },
    "winners": [
      {
        "id": 8264,
        "user_id": 6412,
        "user_name": "Sample Name",
        "game_type": "4D",
        "selected_position": "ABCD",
        "number": "4123",
        "count": 2,
        "amount": "13.00",
        "winning_amount": "200000.00"
      },
      {
        "id": 8262,
        "user_id": 6412,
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

Declare a digit result and pay the winners

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/draws/:drawId/result` |
| Auth | Bearer token of an **admin** (super admin or admin) |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `winningNumber` | string | yes | pattern `^\d{4}$` |

Example:

```json
{
  "winningNumber": "4123"
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "drawId": 2097,
    "winningNumber": "4123",
    "settlement": {
      "settlementId": 126,
      "totalWinnings": "232400.00",
      "totalAgentCommission": "250.00",
      "winningLines": 7,
      "winningUsers": 2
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
        "path": "winningNumber",
        "message": "The winning number has 4 digits"
      }
    ],
    "requestId": "a7c985a8-76bd-4692-8547-663d7f5339f0"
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
| Auth | Bearer token of an **admin** (super admin or admin) |
| Headers | `Authorization: Bearer <token>`<br>`Content-Type: application/json` |

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `drawId` | integer | id |

**Request body** (JSON)

| Field | Type | Required | Rules |
| --- | --- | --- | --- |
| `winningNumber` | string | yes | pattern `^\d{4}$` |

Example:

```json
{
  "winningNumber": "9993"
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 2097,
    "winningNumber": "9993",
    "previousNumber": "4123",
    "reversal": {
      "reversed": true,
      "totalWinnings": "232400.00",
      "usersAffected": 2,
      "negativeBalances": []
    },
    "settlement": {
      "settlementId": 127,
      "totalWinnings": "103500.00",
      "totalAgentCommission": "60.00",
      "winningLines": 6,
      "winningUsers": 2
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
    "requestId": "865077fe-4689-467b-b1f8-37139568e24e"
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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
    "drawId": 2097,
    "deletedNumber": "9993",
    "reversal": {
      "reversed": true,
      "totalWinnings": "103500.00",
      "usersAffected": 2,
      "negativeBalances": [
        {
          "userId": 6412,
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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
    "drawId": 5473,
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
      "id": 130,
      "status": "settled",
      "totalWinnings": "300.00",
      "totalAgentCommission": "10.00",
      "winningLines": 2,
      "winningUsers": 2,
      "settledAt": "2099-12-31 10:25:00"
    },
    "winners": [
      {
        "id": 624,
        "user_id": 6411,
        "user_name": "Sample Name",
        "game_type": "kubera",
        "selected_position": "A",
        "number": "3",
        "count": 2,
        "amount": "26.00",
        "winning_amount": "200.00"
      },
      {
        "id": 625,
        "user_id": 6412,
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

Declare a Kubera result and pay the winners

| | |
| --- | --- |
| Endpoint | `POST {baseUrl}/api/v1/admin/kubera-draws/:drawId/result` |
| Auth | Bearer token of an **admin** (super admin or admin) |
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

Example:

```json
{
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
}
```

**Response — HTTP 201**

```json
{
  "success": true,
  "data": {
    "drawId": 5473,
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
    },
    "settlement": {
      "settlementId": 130,
      "totalWinnings": "300.00",
      "totalAgentCommission": "10.00",
      "winningLines": 2,
      "winningUsers": 2
    }
  }
}
```

**Error example — HTTP 409**

```json
{
  "success": false,
  "error": {
    "code": "DRAW_NOT_FINISHED",
    "message": "Results can only be declared after the draw time",
    "details": {
      "drawAt": "2099-12-31 10:20:00"
    },
    "requestId": "3543136f-7bab-4e2c-a972-741eaaa1a067"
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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
  }
}
```

**Response — HTTP 200**

```json
{
  "success": true,
  "data": {
    "drawId": 5473,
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
      "settlementId": 131,
      "totalWinnings": "700.00",
      "totalAgentCommission": "50.00",
      "winningLines": 3,
      "winningUsers": 2
    }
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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
    "drawId": 5473,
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
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
  "subCategoryId": 36,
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
    "id": 37,
    "subCategoryId": 36,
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
    "requestId": "ac5c2897-e9cd-42ee-8f62-d7dbcf98e786"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 37,
    "subCategoryId": 36,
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
| Auth | Bearer token of the **super admin** |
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

<a id="get-api-v1-admin-draws"></a>
### GET `/api/v1/admin/draws`

Digit draws with result status and tickets sold

| | |
| --- | --- |
| Endpoint | `GET {baseUrl}/api/v1/admin/draws` |
| Auth | Bearer token of the **super admin** |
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
| Auth | Bearer token of the **super admin** |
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
  "subCategoryId": 36,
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
    "id": 2078,
    "subCategoryId": 36,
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
    "requestId": "85b8df8f-75ec-48c8-bc8a-f338ccae3679"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 2078,
    "subCategoryId": 36,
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
| Auth | Bearer token of the **super admin** |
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
    "id": 2077,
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
    "requestId": "a57f5d95-107f-44b3-9eac-de200e486f63"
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
| Auth | Bearer token of the **super admin** |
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
      "id": 5431,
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
      "id": 5432,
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
| Auth | Bearer token of the **super admin** |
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
    "requestId": "11f64fbf-65f0-46cc-8e7a-4489e26c6da0"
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
| Auth | Bearer token of the **super admin** |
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
    "id": 5474,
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
| Auth | Bearer token of the **super admin** |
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
    "id": 5475,
    "deleted": true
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
| Auth | Bearer token of an **admin** (super admin or admin) |
| Headers | `Authorization: Bearer <token>` |

**Query parameters**

| Name | Type | Required | Rules |
| --- | --- | --- | --- |
| `page` | integer | no | min 1; default `1` |
| `limit` | integer | no | min 1; max 100; default `20` |
| `status` | enum | no | one of `pending`, `accepted`, `rejected` |

**Response — HTTP 200**

Request: `GET /api/v1/admin/deposits?status=pending&limit=100`

```json
{
  "success": true,
  "data": [
    {
      "id": 134,
      "userId": 6414,
      "customerName": "Sample Name",
      "payerName": "Sample Name",
      "amount": "300",
      "upiTransactionId": "Ta510b289849b45b9bc",
      "accountId": 6,
      "hasProof": false,
      "status": "pending",
      "createdAt": "2026-11-07 09:06:06"
    },
    {
      "id": 133,
      "userId": 6414,
      "customerName": "Sample Name",
      "payerName": "Sample Name",
      "amount": "500",
      "upiTransactionId": "Tb4d61b99fbc046ef96",
      "accountId": 6,
      "hasProof": true,
      "status": "pending",
      "createdAt": "2026-11-07 09:06:06"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 100,
    "total": 10,
    "totalPages": 1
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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
    "id": 133,
    "userId": 6414,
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
    "requestId": "603635c3-3a22-4ac9-8314-64f9e0074767"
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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
| Auth | Bearer token of an **admin** (super admin or admin) |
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
    "id": 2680,
    "userId": 6414,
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
    "requestId": "871f10fc-b058-47a1-9799-7dd6eb36a932"
  }
}
```

---

## Agent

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
      "id": 6404,
      "name": "Sample Name",
      "mobile": "9876543210",
      "wallet": "0.00",
      "winnings": "0.00",
      "agentId": 103,
      "agentName": "Sample Name",
      "agentReferralCode": "A2812590",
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
    "id": 148,
    "subCategoryId": 7,
    "subCategoryName": "Dear lottery",
    "agentId": 106,
    "price1d": "13",
    "win1d": "100",
    "price2d": "13",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 312,
        "typeId": 8,
        "typeName": "3D Diamond",
        "label": "3d diamond",
        "ticketPrice": "70",
        "winAbc": "30000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 313,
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
        "id": 151,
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
    "createdAt": "2026-11-07 09:05:57"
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
    "requestId": "3a0c52c2-2d9c-41ed-9ac1-f91b43e40557"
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
  "price1d": "12",
  "win1d": "100",
  "price2d": "20",
  "win2d": "1000",
  "tiers3d": [
    {
      "id": 308,
      "typeId": 76,
      "ticketPrice": "75",
      "winAbc": "25000",
      "winBc": "1000",
      "winC": "100"
    },
    {
      "id": 309,
      "typeId": 77,
      "ticketPrice": "40",
      "winAbc": "0",
      "winBc": "0",
      "winC": "0"
    }
  ],
  "tiers4d": [
    {
      "id": 149,
      "typeId": 78,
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
    "id": 146,
    "subCategoryId": 36,
    "subCategoryName": "Node Phase9 Test Lottery",
    "agentId": 103,
    "price1d": "12",
    "win1d": "100",
    "price2d": "20",
    "win2d": "1000",
    "tiers3d": [
      {
        "id": 308,
        "typeId": 76,
        "typeName": "P9 Diamond",
        "label": "P9 Diamond",
        "ticketPrice": "75",
        "winAbc": "25000",
        "winBc": "1000",
        "winC": "100"
      },
      {
        "id": 309,
        "typeId": 77,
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
        "id": 149,
        "typeId": 78,
        "typeName": "P9 4D Gold",
        "label": "P9 4D Gold",
        "ticketPrice": "100",
        "winAbcd": "500000",
        "winBcd": "5000",
        "winCd": "500",
        "winD": "50"
      }
    ],
    "createdAt": "2026-11-07 09:05:04"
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
    "requestId": "b720760e-1af9-4008-b7a9-30d37ed4f871"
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
      "id": 13,
      "subCategoryId": 2,
      "agentId": 106,
      "ticketName": "A-J",
      "price": "15.00",
      "winAmount": "150.00",
      "createdAt": "2026-11-07 09:05:58",
      "updatedAt": "2026-11-07 09:05:58"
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
    "id": 13,
    "subCategoryId": 2,
    "agentId": 106,
    "ticketName": "A-J",
    "price": "15.00",
    "winAmount": "160.00",
    "createdAt": "2026-11-07 09:05:58",
    "updatedAt": "2026-11-07 09:05:58"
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
            "ruleId": 136,
            "priceSelectionId": 312,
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
        "id": 34,
        "subCategoryId": 2,
        "ticketCommission": "2.00",
        "winCommission": "5.00",
        "createdAt": "2026-11-07 09:05:58"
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
"{\"success\":true,\"data\":{\"filter\":{\"kind\":\"digits\",\"from\":\"2000-01-01\",\"agentId\":12,\"to\":\"2026-11-07\"},\"lines\":[{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":154,\"ticketCommission\":\"308.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":255,\"ticketCommission\":\"510.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":51,\"ticketCommission\":\"102.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":152,\"ticketCommission\":\"304.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":22,\"ticketCommission\":\"220.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":830,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":30,\"ticketCommission\":\"600.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":60,\"ticketCommission\":\"120.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":30,\"ticketCommission\":\"60.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":5,\"ticketCommission\":\"50.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":33,\"ticketCommission\":\"165.00\",\"winCommission\":\"0.00\"},{\"drawId\":839,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":27,\"ticketCommission\":\"540.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":840,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":14,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":843,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":25,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":2,\"ticketCommission\":\"4.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":1,\"ticketCommission\":\"2.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":7,\"ticketCommission\":\"70.00\",\"winCommission\":\"0.00\"},{\"drawId\":845,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":6,\"ticketCommission\":\"30.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"360.00\",\"winCommission\":\"0.00\"},{\"drawId\":848,\"subCategoryId\":6,\"subCategoryName\":\"kerala lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":36,\"ticketCommission\":\"180.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":50,\"ticketCommission\":\"100.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":852,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":125,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":853,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":130,\"ticketCommission\":\"390.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":350,\"ticketCommission\":\"700.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":470,\"ticketCommission\":\"940.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":450,\"ticketCommission\":\"900.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":87,\"ticketCommission\":\"870.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":2,\"ticketCommission\":\"10.00\",\"winCommission\":\"0.00\"},{\"drawId\":854,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":2,\"ticketCommission\":\"6.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":863,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":30,\"ticketCommission\":\"150.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":120,\"ticketCommission\":\"240.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":70,\"ticketCommission\":\"140.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":83,\"ticketCommission\":\"166.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":58,\"ticketCommission\":\"116.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":35,\"ticketCommission\":\"350.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"125.00\",\"winCommission\":\"0.00\"},{\"drawId\":877,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\":5,\"ticketCommission\":\"15.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":150,\"ticketCommission\":\"300.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":100,\"ticketCommission\":\"200.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":28,\"ticketCommission\":\"56.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":25,\"ticketCommission\":\"250.00\",\"winCommission\":\"0.00\"},{\"drawId\":882,\"subCategoryId\":8,\"subCategoryName\":\"shurabi lottery \",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":75,\"ticketCommission\":\"375.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"A\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"B\",\"tickets\":250,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"1D\",\"tier\":\"Normal\",\"position\":\"C\",\"tickets\":200,\"ticketCommission\":\"400.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AB\",\"tickets\":185,\"ticketCommission\":\"370.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"AC\",\"tickets\":160,\"ticketCommission\":\"320.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"2D\",\"tier\":\"Normal\",\"position\":\"BC\",\"tickets\":135,\"ticketCommission\":\"270.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"3d diamond\",\"position\":\"ABC\",\"tickets\":50,\"ticketCommission\":\"500.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"3D\",\"tier\":\"platinum\",\"position\":\"ABC\",\"tickets\":15,\"ticketCommission\":\"75.00\",\"winCommission\":\"0.00\"},{\"drawId\":886,\"subCategoryId\":7,\"subCategoryName\":\"Dear lottery\",\"gameType\":\"4D\",\"tier\":\"4d diamond\",\"position\":\"ABCD\",\"tickets\""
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
        "id": 111,
        "agentId": 103,
        "agentName": "Sample Name",
        "date": "2026-11-07",
        "time": "09:05:07",
        "amount": "20.00"
      },
      {
        "id": 110,
        "agentId": 103,
        "agentName": "Sample Name",
        "date": "2026-11-07",
        "time": "09:05:07",
        "amount": "20.00"
      }
    ],
    "total": "90.00"
  }
}
```

_Lists shortened to 2 entries._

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
  "user_id": "6417",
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
  "user_id": "6417",
  "ticket_id": "3"
}
```

**Response — HTTP 200**

```json
{
  "userId": "6417",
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
  "user_id": "6417",
  "ticket_id": "3"
}
```

**Response — HTTP 200**

```json
{
  "status": true,
  "userId": "6417",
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
  "user_id": "6417"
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
          "id": "627",
          "user_id": "6417",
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
          "id": "628",
          "user_id": "6417",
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
  "user_id": "6417"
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
          "id": "627",
          "user_id": "6417",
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
        },
        {
          "id": "628",
          "user_id": "6417",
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
  "user_id": "6417"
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
          "id": "627",
          "user_id": "6417",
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
  "user_id": "6417"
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
  "user_id": "6417"
}
```

**Response — HTTP 200**

```json
{
  "status": "1",
  "message": "Unread notifications retrieved successfully",
  "data": [
    {
      "id": "4728",
      "user_id": "6417",
      "title": "Hello",
      "message": "First",
      "read_status": "0",
      "sent_date": "2026-11-01 10:00:00"
    },
    {
      "id": "4729",
      "user_id": "6417",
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
  "user_id": "6417"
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

Request: `GET /chakra/admin/auth/markNotificationsasread?user_id=6417`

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
  "user_id": "6417"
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
  "userId": 6405,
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
  "userId": 6405,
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
  "user_id": "6414",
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
  "user_id": "6416"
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
  "user_id": "6414",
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
  "user_id": "6414",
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
  "user_id": "6414"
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
  "user_id": "6414"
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
  "user_id": "6415"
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
    "latencyMs": 0.7932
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
process_cpu_user_seconds_total{app="chakra-api",instance="0"} 1.844

# HELP process_cpu_system_seconds_total Total system CPU time spent in seconds.
# TYPE process_cpu_system_seconds_total counter
process_cpu_system_seconds_total{app="chakra-api",instance="0"} 0.407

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

