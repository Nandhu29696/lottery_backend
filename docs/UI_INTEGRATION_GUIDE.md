# UI integration guide — Chakrayudha Lottery API

For the UI team building the customer app, the admin panel, the agent panel and the shop app on the Node.js backend. Read this first; the per-endpoint details (every field, rule and a real request/response) are in `API_REFERENCE.docx` and the Postman collection.

## 1. What you receive

| File | What it is |
| --- | --- |
| `UI_INTEGRATION_GUIDE.docx` | This guide: how to log in, call, buy, pay and handle errors |
| `API_REFERENCE.docx` | All endpoints (v1, customer-app legacy and shop-app legacy): URL, headers, request body with rules, response and error examples |
| `chakra-api.postman_collection.json` | Every endpoint ready to run; login requests save the tokens automatically |
| `chakra-api-mobile-changes.postman_collection.json` | For the Android team: only the requests behind `MOBILE_APP_CHANGES.docx`, in its sections |
| `chakra-local.postman_environment.json` | Postman variables (`baseUrl`, tokens, ids) — change `baseUrl` per server |
| `{baseUrl}/docs` | Swagger UI of the v1 API (try requests in the browser) |
| `{baseUrl}/docs/openapi.json` | OpenAPI 3 document — use it to generate a typed API client and TypeScript types |

## 2. Status

| Area | Status |
| --- | --- |
| Customer API (login, games, buying, tickets, results, wallet, profile, notifications) | Ready, automated tests pass |
| Admin API (dashboard, results and payouts, deposits and withdrawals, reports, games, draws, prices, agents, customers, banners, UPI accounts, notifications, support) | Ready, automated tests pass |
| Agent API (dashboard, own customers, their tickets and buyers, own prices with the payback limit, commission, payouts and commission withdrawals) | Ready, automated tests pass |
| Results from the official draw or a recorded random draw; exposure per number; payback and profit (plan P2, P3) | Ready, automated tests pass. The exposure limit only reports until the owner switches it on |
| Shop API: shop sign-in, bills, sales, today's tickets, account report; admin shops, regions and areas, shop sales (plan P4) | Ready, automated tests pass. Old shop data is not imported yet |
| Shared server for the UI team (staging URL) | **Not yet** — deployment is the next backend phase. Until then the API runs on the backend developer's machine |
| SMS for OTP | Not connected on development/staging: the OTP is written to the server log, and the fixed test code below works |
| Online payment gateway | None: deposits are a UPI transfer plus an uploaded screenshot, approved by an admin (same as today) |
| Sri Chakra shop app (installed version) | Its 20 PHP endpoints are served at `/admin/auth/…` by default with the same shapes; set `SHOP_LEGACY_ROUTES_ENABLED=false` to disable them. A new shop app version should use the v1 shop API (section 6) |

## 3. Which API to use

| | v1 API — use this | Legacy API — do not use for new screens |
| --- | --- | --- |
| Path | `/api/v1/…` | `/chakra/admin/auth/…` (customer app), `/admin/auth/…` (shop app) |
| For | All new UI: customer app, admin panel, agent panel, shop app | Only the Android apps already installed (they keep working unchanged) |
| Security | Login token on every call | No token (old PHP behaviour) |
| Format | JSON, standard success/error envelope, real HTTP status codes | Form fields, always HTTP 200 |

## 4. Servers and setup

| | Value |
| --- | --- |
| Local | `http://localhost:4000` |
| Staging | To be provided after deployment |
| Production | To be provided after deployment |
| CORS | Browser apps must be on the allowed list. Send your origins (for example `http://localhost:3000`, `http://localhost:5173`, the staging web URL) to the backend team; requests from other origins are blocked by the browser |
| Test OTP | On local and staging, OTP `000000` is accepted for any customer. It never works in production |
| Test admin | The backend team creates named admin and agent accounts for you — do not share them |

## 5. Request and response format

Every v1 call sends and receives JSON (uploads are multipart, see section 8).

Success:

```json
{
  "success": true,
  "data": { "id": 6415, "name": "Sample Name" },
  "meta": { "page": 1, "limit": 20, "total": 57, "totalPages": 3 }
}
```

`meta` is present only on paginated lists.

Error:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed",
    "details": [{ "path": "mobile", "message": "Invalid mobile number" }],
    "requestId": "3493bd31-33e1-4317-90e5-d21d237f1d72"
  }
}
```

Rules for the UI:

- **Decide by the error code.** Use `error.code`, never `message`: messages are for display and may change; codes are stable.
- `details` (on 422) lists the field (`path`) and problem — show it next to the form field.
- **Money is a string** with 2 decimals, for example `"1250.00"`. Do not convert to a JavaScript number for calculations; display it as received. Send amounts as strings too (`"250.50"`).
- **Times are India time (IST).** Dates are `YYYY-MM-DD`, times `HH:mm:ss`.
- **Pagination:** `?page=1&limit=20` (limit at most 100).
- **Request id:** every response carries an `X-Request-Id` header (and `requestId` in errors). Show it in error screens or log it; quote it when reporting a bug and the backend team can find the exact request in the logs.

## 6. Login and tokens

### Customer (mobile + OTP)

| Step | Call | Notes |
| --- | --- | --- |
| New customer | `POST /api/v1/auth/customer/signup` `{ name, mobile, referralCode? }` | Sends the OTP. `409 MOBILE_EXISTS` → go to login |
| Existing customer | `POST /api/v1/auth/customer/otp` `{ mobile }` | Sends the OTP. Response has `expiresInSeconds` and `resendAfterSeconds` — drive the resend timer from it |
| Verify | `POST /api/v1/auth/customer/otp/verify` `{ mobile, otp, deviceId? }` | Returns `accessToken`, `refreshToken`, `expiresIn` (seconds) and `user` |

On test servers with `API_RETURN_OTP=true`, signup and OTP responses also contain the OTP as `code` (for testing without SMS). It is never present in production — do not build the login screen on it.

**No account approval.** A new customer signs in right after the OTP (customer approval was removed on 2026-12-04). There is no waiting state to show.

### Admin and agent (username + password)

`POST /api/v1/auth/staff/login` `{ username, password }` returns the same tokens and `staff: { type, id, name, role, roles, permissions, mustChangePassword }`. `type` is `admin` or `staff` (admin panel) or `agent` (agent panel); inside the admin panel, build the menu from `permissions` (section 9).

### Shop (mobile + device id)

`POST /api/v1/auth/shop/login` `{ mobile, deviceId }` returns the same tokens and `shop: { id, shopName, mobile, uniqueName, regionId, regionName, areaId, areaName, active }`. Only **active** shops can sign in (`403 SHOP_INACTIVE`: "waiting for activation"). The device id is the one the shop registered with; after a phone change the admin sets the new one. A deactivated shop's refresh token stops working — go to the login screen.

**Registration (no token):** `POST /api/v1/shop/register` `{ name, mobile, deviceId, regionId, areaId, uniqueName }` → `201` with the shop and `active: false`, no tokens. The rules and messages are those of the old `register_shop`: 10-digit mobile, 3-character code (letters and digits, stored upper case), an active region and area (lists: `GET /api/v1/admin/shop-regions`, `GET /api/v1/admin/shop-areas?regionId=`, both public), `409 MOBILE_EXISTS` / `409 UNIQUE_NAME_EXISTS`. The shop signs in after the admin activates it.

**Support:** `POST /api/v1/shop/support-requests` `{ message }` (1–1000 characters) and `GET /api/v1/shop/support-requests` (own messages, `read` once the admin marks them). Agents: the same under `/api/v1/agent/support-requests`. The old `submit_support_request` is for customers only.

### Using and renewing the token

- Send `Authorization: Bearer <accessToken>` on every call except signup, OTP, login, refresh and logout, and the public calls `GET /api/v1/categories`, `/banners`, `/content/{page}` and `/results/…`. Games, draws and prices need the customer's token because prices depend on the customer's agent.
- The access token lasts **15 minutes**; the refresh token **30 days**.
- On `401 TOKEN_EXPIRED`: call `POST /api/v1/auth/refresh` `{ refreshToken }`, store **both** new tokens, repeat the original request once.
- **A refresh token works only once.** If several requests fail at the same moment, run a single refresh and let the others wait for it. Sending an already-used refresh token returns `401 TOKEN_REUSED` and ends the session on every device — go to the login screen.
- `401 UNAUTHORIZED` or `INVALID_TOKEN` (not expired): go to the login screen.
- Logout: `POST /api/v1/auth/logout` `{ refreshToken }`, then delete both tokens.
- `GET /api/v1/auth/session` tells who the current token belongs to (useful at app start).
- Store tokens securely (Android Keystore / EncryptedSharedPreferences). Never log them.
- **Browser apps on the same domain as the API** (like the admin panel at `/`): send `X-Session-Mode: cookie` on login, refresh, logout and password change. The refresh token then comes as an HttpOnly cookie (scripts cannot read it) and is left out of the JSON; call `POST /api/v1/auth/refresh` with no body to renew. Keep the access token in memory only — never in `localStorage`.
- Refresh calls have their own, generous rate limit (`RATE_LIMIT_REFRESH_MAX`, default 120 per minute per IP); login attempts stay at 10 per minute.

## 7. Buying tickets

### Digit games (1D / 2D / 3D / 4D)

| Step | Call |
| --- | --- |
| Lottery tabs | `GET /api/v1/categories` |
| Games and prices for this customer | `GET /api/v1/digit-games` (prices depend on the customer's agent — always take them from here) |
| Draw times open for booking | `GET /api/v1/digit-games/{subCategoryId}/draws` |
| Buy | `POST /api/v1/orders/digits` |

```json
{
  "drawId": 1722,
  "lines": [
    { "type": "1D", "position": "A", "number": "5", "count": 2 },
    { "type": "3D", "position": "ABC", "number": "123", "count": 1, "priceId": 10 }
  ],
  "expectedTotal": "124"
}
```

- `priceId` is the 3D/4D tier the customer picked (from the digit-games response).
- Up to 1000 lines per order; `count` 1–9999. The whole order succeeds or fails together.
- The server calculates the price itself. Send `expectedTotal` = the total shown on screen: if prices changed in the meantime the order is refused with `409 PRICE_CHANGED` instead of charging a different amount — reload prices and ask the customer again.
- The response has the `transactionId`, the `total`, wallet balance `before`/`after` and the priced lines — use it for the receipt screen.

### Kubera

`GET /api/v1/kubera-games/active` (next draw open for booking, or `null`), then `POST /api/v1/orders/kubera` with `{ drawId, lines: [{ position: "A"–"J", number: "0"–"9", count }], expectedTotal }`.

### Idempotency-Key — required on every purchase and withdrawal

Send a header `Idempotency-Key: <new UUID v4>`.

- Create **one key when the customer taps Buy**, and reuse the **same** key if you retry that same order (timeout, no network, app restarted during the request).
- If the first attempt already succeeded, the retry returns the original result (header `Idempotent-Replayed: true`) — the customer is never charged twice.
- A new purchase needs a new key. Reusing a key with a different body returns `422 IDEMPOTENCY_KEY_REUSED`.
- `409 IDEMPOTENCY_IN_PROGRESS`: the first attempt is still running — wait a second and retry with the same key.

### Exposure limit (all purchases)

When the owner switches `EXPOSURE_LIMIT_MODE` to `enforce`, a number that has reached its limit for a draw cannot be sold any more: the order is refused with `409 NUMBER_LIMIT_REACHED`, and `details` lists each number with `ticketsStillAvailable`. Show it on the line ("only 3 more tickets of 1D A 5 can be sold for this draw", or "sold out for this draw"). Until then nothing is refused.

### Errors to handle on the buy screen

| Code | Show / do |
| --- | --- |
| `INSUFFICIENT_BALANCE` (409) | "Not enough balance" + button to Add money |
| `BOOKING_CLOSED` (409) | "Booking for this draw has closed" — reload draws |
| `NOT_FOR_SALE` (409) | Game/draw no longer sold — reload |
| `NUMBER_LIMIT_REACHED` (409) | Mark the lines from `details`; offer the tickets still available |
| `PRICE_CHANGED` (409) | Reload prices, show the new total, ask to confirm |
| `VALIDATION_FAILED` (422) | Highlight the line from `details` |
| `PURCHASE_RATE_LIMITED` (429) | "Too many purchases, try again in a moment" — wait `Retry-After` seconds |
| `SERVICE_BUSY` (503) | Retry automatically after `Retry-After` seconds **with the same Idempotency-Key** |

### Shop sales (v1 shop API)

| Step | Call |
| --- | --- |
| Draws on sale (digit draws, one per lottery, and the Kubera draw with price and prize) | `GET /api/v1/shop/games` |
| Prices and prizes of a digit draw (1D, 2D, 3D / 4D tiers with `priceId`) | `GET /api/v1/shop/games/digits/{drawId}` |
| Take a bill number (print it on the receipt) | `POST /api/v1/shop/bills` `{ game: "digits" \| "kubera" }` → `{ billNo }` |
| Sell the bill | `POST /api/v1/shop/sales/digits` `{ drawId, billNo, lines: [{ game, position, number, count, priceId?, unitPrice? }] }` or `POST /api/v1/shop/sales/kubera` `{ drawId, billNo, lines: [{ position, number, count, unitPrice? }] }` |
| Today's tickets | `GET /api/v1/shop/tickets/today?game=digits&subCategory=7` or `?game=kubera` |
| Account (sales, winnings paid, balance owed, per day and draw) | `GET /api/v1/shop/account-report?from=&to=` (includes tickets sold on the old shop system, merged into the same day and draw rows) |

- Shops have no wallet: the player pays cash at the counter, and the shop pays winners at the counter.
- A bill number can be sold **once**. On a timeout, check `GET /api/v1/shop/tickets/today` before retrying; `409 BILL_ALREADY_SOLD` means the sale went through (its `details` has the total).
- The server prices every line. Send `unitPrice` = the price shown: if it changed, the sale is refused with `409 PRICE_CHANGED` (`details[].serverPrice`) — reload the draw.
- Codes: `SHOP_INACTIVE` (403, sign out), `BILL_UNKNOWN` / `BILL_ALREADY_SOLD` (409, take a new bill number), `BOOKING_CLOSED` / `BOOKING_NOT_OPEN` (409), `PRICE_CHANGED` (409), `NUMBER_LIMIT_REACHED` (409), `INVALID_TICKET` (422, the line is in `details[].path`).

## 8. Wallet, uploads and images

### Add money (deposit)

| Step | Call |
| --- | --- |
| UPI account to pay into (shows QR image and UPI id) | `GET /api/v1/payment-accounts/current` |
| Customer pays in their UPI app, then uploads the screenshot | `POST /api/v1/me/deposits` — **multipart/form-data**: `amount`, `payerName`, `upiTransactionId`, `accountId`, file `proof` |
| Status list (pending / accepted / rejected) | `GET /api/v1/me/deposits` |

The wallet is credited only when an admin accepts the deposit. `409 DUPLICATE_TRANSACTION_ID` means that UPI reference was already submitted.

### Withdraw

Needs a bank account first: `GET` / `PUT /api/v1/me/bank-account`. Then `POST /api/v1/me/withdrawals` with an `Idempotency-Key`. Show `GET /api/v1/me` → `balances.withdrawable` as the maximum. Codes: `NO_BANK_ACCOUNT`, `PENDING_WITHDRAWAL` (one at a time), `INSUFFICIENT_BALANCE`, `WALLET_RATE_LIMITED`.

### History and result messages

- `GET /api/v1/me/history?from=&to=` (answer `{ from, to, events }`) lists everything on the account, newest first: the account approval, each deposit and withdrawal with who decided and when, and every other transaction (default the last 90 days).
- `GET` / `PUT /api/v1/me/notifications/whatsapp` `{ whatsappResults: true | false }`: whether the customer receives published results on WhatsApp at their mobile number. Ask before turning it on.

### Uploads and images

- Uploads are `multipart/form-data`, up to **5 MB**. Images: jpg, jpeg, png, gif, webp; deposit proofs also pdf. Errors: `413 FILE_TOO_LARGE`, `422 INVALID_FILE`.
- Image URLs in responses (profile picture, banners, UPI QR codes) are complete URLs — use them as they are.
- Deposit proofs are private: the admin panel downloads them with the admin token from `GET /api/v1/admin/deposits/{id}/proof`.

## 9. Screens and endpoints

### Customer app

| Screen | Endpoints |
| --- | --- |
| Splash / session check | `GET /api/v1/auth/session`, `POST /api/v1/auth/refresh` |
| Sign up, login, OTP | section 6 |
| Home | `GET /api/v1/banners`, `GET /api/v1/categories`, `GET /api/v1/me`, `GET /api/v1/me/notifications/unread-count` |
| Digit game and cart | `GET /api/v1/digit-games`, `GET /api/v1/digit-games/{subCategoryId}/draws`, `POST /api/v1/orders/digits` |
| Kubera | `GET /api/v1/kubera-games/active`, `POST /api/v1/orders/kubera` |
| My tickets | `GET /api/v1/me/tickets/digits`, `GET /api/v1/me/tickets/digits/{drawId}`, `GET /api/v1/me/tickets/kubera?scope=all/today/winning` |
| Results | `GET /api/v1/results/digits?date=`, `GET /api/v1/results/kubera?date=`, `GET /api/v1/results/digits/history` |
| Wallet and history | `GET /api/v1/me`, `GET /api/v1/me/transactions`, deposits and withdrawals (section 8) |
| Profile | `GET` / `PATCH /api/v1/me` (multipart: `name`, `profileImage`), bank account |
| Notifications | `GET /api/v1/me/notifications`, `POST /api/v1/me/notifications/read-all` |
| Support | `POST /api/v1/me/support-requests` |
| Terms, privacy, legal | `GET /api/v1/content/{page}` (returns HTML to show in a web view) |

There is no push notification service; refresh the unread count when the app opens or returns to the foreground.

### Admin panel — build menus from permissions

Admin-panel users are the super admin, managers, finance staff and any custom role the super admin creates. One person can have several roles. **Do not check role names in the UI** — use the `permissions` list from the login response or `GET /api/v1/auth/session`, and show a menu or button only when its permission is in the list:

| Menu | Permission (any one) | Default roles |
| --- | --- | --- |
| Dashboard (`/admin/dashboard`: shows the `operations`, `finance`, `approvals` sections the caller may see) | `dashboard.operations`, `dashboard.finance` | all |
| Draws and schedules (`/admin/draw-templates`, `/admin/draws`, `/admin/kubera-draws`) | `schedule.manage` | super admin, manager |
| Bidding (`…/bidding`, CSV) / holds | `reports.bidding` / `holds.manage` | all / super admin, manager |
| Results: view / declare / correct or delete | `results.view` / `results.declare` / `results.correct` | super admin, manager / super admin, manager (needs approval) / super admin |
| Result sources (`/admin/result-sources`; per draw `…/result/source`, `…/result/random-draw`) | view: `results.view`, `results.declare`; change: `catalogue.manage` | all / super admin |
| Exposure per number of a draw (`/admin/draws/{id}/exposure`, `/admin/kubera-draws/{id}/exposure`) | `results.view`, `results.declare`, `reports.bidding`, `holds.manage` | all |
| Payback target, prize review, payback & profit (`/admin/payback/target`, `review`, `actual`) | `catalogue.manage`, `dashboard.finance`, `reports.finance` (`actual`: finance only) | super admin, finance |
| Shops, regions and areas (`/admin/shops`, `/admin/shop-regions`, `/admin/shop-areas`): view / change | `shops.view`, `reports.finance` / `shops.manage` | super admin, finance (view) / super admin |
| Shop sales (`/admin/shop-reports/summary`, `tickets`, `bills`; `format=csv`) | `shops.view`, `reports.finance` | super admin, finance |
| Games, game types, prices | `catalogue.manage` | super admin |
| Customers: view / edit / wallet / delete | `customers.view` / `customers.edit` / `customers.wallet` / `customers.delete` | all / super admin, manager / super admin, finance (needs approval) / super admin |
| Transactions | `transactions.view` | super admin, finance |
| Deposits / withdrawals / UPI accounts | `deposits.review` / `withdrawals.review` / `payment_accounts.manage` | super admin, finance |
| Agents: view / manage / pay out | `agents.view` / `agents.manage` / `agents.payout` | all / super admin / super admin, finance |
| Banners and notifications / support | `engagement.manage` / `support.manage` | super admin, manager |
| Account reports: tickets, history (`/admin/reports/digit-tickets`, `kubera-tickets`, `digit-history`, `kubera-history`) | `reports.accounts` | all |
| Account reports: payments, accounts, game-wise (`/admin/reports/payments`, `accounts`, `game-wise`); add `format=csv` to download | `reports.finance` | super admin, finance |
| Shop approvals (`/admin/account-approvals`, shops) | `shops.view` / `shops.manage` | super admin |
| A customer's history (`/admin/customers/{id}/history`) | `customers.view` | all / super admin, manager |
| Payback setting 70/30 or 60/40 (`GET` / `PUT /admin/payback/target`) | change: `catalogue.manage` | super admin |
| Kubera buying and selling (`/admin/reports/kubera-activity`, `format=csv`) | `reports.accounts`, `shops.view`, `reports.finance` | all |
| Result messages (`/admin/notifications/…`: status, groups, owner list, messages sent, send again) | view: `results.view`; send: `results.declare`; settings: `engagement.manage` | all / super admin, manager |
| Audit log (`/admin/audit-log`) | `audit.view` | super admin (all), finance (money actions) |
| Approvals (`/admin/approvals`) | everyone sees their own requests; `approvals.decide` approves | super admin decides |
| Staff, roles, permissions (`/admin/staff`, `/admin/roles`, `/admin/permissions`, `/admin/admins/{id}/roles`) | `staff.manage` | super admin |
| Background jobs | `jobs.manage` | super admin |

The server refuses anything else with `403 FORBIDDEN`. Permissions are re-read on every request, so after a role change the same login gets the new menus — refresh the session (`GET /api/v1/auth/session`) when the app regains focus. `401 ACCOUNT_INACTIVE` means the account was disabled: go to the login page. When `staff.mustChangePassword` is `true` after login, send the user to a "choose your password" screen (`POST /api/v1/auth/staff/password`).

**Declaring a result** depends on the lottery's result source (`GET …/result/source`). **Official** (state lotteries): send `officialReference` (the official draw: name, number, date — 3 to 200 characters) with the number; without it `422 VALIDATION_FAILED` on `officialReference`. **Random** (house games such as Kubera): after the draw time press "Draw the number" (`POST …/result/random-draw`; calling it again returns the same number), then declare exactly that number — another number is refused with `409 RESULT_NOT_FROM_DRAW`, declaring before drawing with `409 RESULT_NOT_DRAWN`. Once declared, the **super admin** may correct it to another number (`PUT …/result`) with the reason in `officialReference` (missing: `422`; anyone else: `403`); the drawn number stays in `recorded.value`. A random draw on an official lottery answers `409 RESULT_SOURCE_OFFICIAL`. The declare / correct response's `settlement.shop` shows what shop tickets won.

**Publishing a result needs a check first.** Call `POST …/result/check` with the number (and `officialReference`, and `action: "correct"` for a correction). It runs every rule and returns the payout to customers and shops and a `checkId`. Show those figures, then publish with `POST` (declare) or `PUT` (correct) `…/result` including the `checkId`. A check works once, for 10 minutes, for that number only, and not after more tickets were sold: `409 RESULT_CHECK_STALE` — check again. `422 RESULT_CHECK_REQUIRED`: the `checkId` is missing.

**Approvals.** A result declaration by someone without `approvals.decide` (a manager) and a wallet change by finance are **not done at once**: the server answers `202` with `{ approvalRequired: true, approval: { id, status: "pending", … } }`. Show "Sent for approval" — not "Done". The super admin sees pending requests on the dashboard (`approvals.pending`) and approves or rejects them (`POST /admin/approvals/{id}/approve` / `/reject` with a `note`). The requester can withdraw a pending request (`/cancel`). `409 APPROVAL_PENDING`: a request for the same draw or customer is already waiting. A wallet change waiting for approval must be sent on its own (no name or mobile in the same request).

Admin actions that change money ask for confirmation in the UI: declaring, correcting or deleting a result (pays or reverses winners), accepting deposits, completing withdrawals, agent payouts (needs an `Idempotency-Key`), editing a customer's wallet (needs a `reason`), approving a request. CSV downloads: `/admin/users.csv`, `/admin/draws/{id}/bidding.csv`.

### Agent panel

| Screen | Endpoints |
| --- | --- |
| Dashboard | `GET /api/v1/agent/dashboard` |
| Digit-game catalogue | `GET /api/v1/digit-games` (agent tokens see each category's earliest-closing draw while booking is open, priced with the agent's overrides) |
| My customers | `GET /api/v1/agent/users` |
| Sell for a customer | `POST /api/v1/agent/sales/digits` or `/api/v1/agent/sales/kubera` with the selected assigned customer's `userId` and an `Idempotency-Key`; the customer's wallet is charged and ticket/commission records are stored atomically |
| Tickets of my customers / who bought | `GET /api/v1/agent/tickets?game=digits\|kubera`, `GET /api/v1/agent/buyers?game=all\|digits\|kubera` (`format=csv` to download) |
| My prices | `GET` / `PUT /api/v1/agent/price-tables/{id}`, `GET` / `PATCH /api/v1/agent/kubera-prices/{id}`; the payback limit and the admin prizes for the editor: `GET /api/v1/agent/payback/target`. A price that pays back more than the target is refused with `422 PAYBACK_ABOVE_TARGET` |
| Commission | `GET /api/v1/agent/commissions`, `GET /api/v1/agent/commission-report` |
| Commission wallet | `GET /api/v1/agent/wallet` (earned commission, pending withdrawals, available balance and paid-out total); this is not a top-up wallet and agents have no deposit endpoint |
| Bank account | `GET` / `PUT /api/v1/agent/bank-account`; PUT body: `{ accountHolderName, accountNumber, ifsc, upiId, email }`. GET masks the account number. Bank details cannot change while a withdrawal is pending |
| Withdrawals and payouts | `POST /api/v1/agent/withdrawals` `{ amount }` with `Idempotency-Key` submits a pending commission withdrawal; `GET /api/v1/agent/withdrawals` lists its status. Admin reviews at `GET /api/v1/admin/agent-withdrawals` and `PUT /api/v1/admin/agent-withdrawals/{id}` `{ decision: "approve" \| "reject", note? }`. Admin transfers funds manually, then approves to record the payout and deduct commission; rejection releases the reserved amount. `GET /api/v1/agent/payouts` remains payout history |
| My customers' transactions | `GET /api/v1/agent/transactions` |

## 10. Error codes for every screen

| HTTP | Code | UI action |
| --- | --- | --- |
| 400 | `BAD_REQUEST`, `INVALID_JSON`, `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_INVALID` | Bug in the app — log with the request id |
| 401 | `TOKEN_EXPIRED` | Refresh and retry (section 6) |
| 401 | `UNAUTHORIZED`, `INVALID_TOKEN`, `TOKEN_REUSED` | Go to login |
| 401 | `INVALID_OTP`, `OTP_EXPIRED`, `OTP_LOCKED`, `INVALID_CREDENTIALS` | Show on the login form (`OTP_EXPIRED` / `OTP_LOCKED`: offer "Send a new OTP") |
| 401 | `ACCOUNT_INACTIVE` | "Account disabled, contact support" — back to login |
| 403 | `FORBIDDEN` | "You don't have access" |
| 403 | `SHOP_INACTIVE` | Shop app: "Shop not activated" — sign out |
| 404 | `NOT_FOUND`, `USER_NOT_FOUND` | "Not found" — go back or reload the list |
| 409 | Business rules (`INSUFFICIENT_BALANCE`, `BOOKING_CLOSED`, `BOOKING_NOT_OPEN`, `PRICE_CHANGED`, `NUMBER_LIMIT_REACHED`, `*_EXISTS`, `*_IN_USE`, `RESULT_EXISTS`, `RESULT_NOT_DRAWN`, `RESULT_NOT_FROM_DRAW`, `RESULT_SOURCE_OFFICIAL`, `RESULT_CHECK_STALE`, `BILL_UNKNOWN`, `BILL_ALREADY_SOLD`, `ALREADY_PROCESSED`, …) | Show `message`; the reference lists the codes per endpoint |
| 413 | `FILE_TOO_LARGE`, `PAYLOAD_TOO_LARGE` | "File too large (max 5 MB)" |
| 422 | `VALIDATION_FAILED`, `INVALID_TICKET`, `PAYBACK_ABOVE_TARGET`, `RESULT_CHECK_REQUIRED` | Show `details` next to the fields (or the ticket line) |
| 429 | `RATE_LIMITED`, `OTP_RATE_LIMITED`, `OTP_COOLDOWN`, `LOGIN_RATE_LIMITED`, `PURCHASE_RATE_LIMITED`, `WALLET_RATE_LIMITED` | Wait `Retry-After` seconds; disable the button with a countdown |
| 503 | `SERVICE_BUSY` | Retry after `Retry-After` seconds (same Idempotency-Key for purchases) |
| 500 | `INTERNAL_ERROR` | "Something went wrong" + request id |

## 11. Getting started in Postman

- Import both Postman files and select the **Chakrayudha local** environment; set `baseUrl` to the server you were given.
- Run the staff login request (admin or agent) or the customer OTP and verify requests in the **Auth** folder (OTP `000000`). For the shop API set `shopMobile` and `shopDeviceId` (an active shop) and run **Shop app → Shop sign-in**. The token is saved into the collection variables and used by every other request.
- The **Legacy shop app** folders call `/admin/auth/…`; the routes are enabled by default and can be disabled with `SHOP_LEGACY_ROUTES_ENABLED=false`.
- Every request has a saved example response to compare with.

## 12. Contact

Report API problems to the backend team with: the endpoint, the request body (without tokens or passwords), the HTTP status, `error.code` and the `X-Request-Id`.
