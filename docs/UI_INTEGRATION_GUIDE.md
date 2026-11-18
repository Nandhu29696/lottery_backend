# UI integration guide — Chakrayudha Lottery API

For the UI team building the customer app, the admin panel and the agent panel on the Node.js backend. Read this first; the per-endpoint details (every field, rule and a real request/response) are in `API_REFERENCE.docx` and the Postman collection.

## 1. What you receive

| File | What it is |
| --- | --- |
| `UI_INTEGRATION_GUIDE.docx` | This guide: how to log in, call, buy, pay and handle errors |
| `API_REFERENCE.docx` | All 171 endpoints: URL, headers, request body with rules, response and error examples |
| `chakra-api.postman_collection.json` | Every endpoint ready to run; login requests save the tokens automatically |
| `chakra-local.postman_environment.json` | Postman variables (`baseUrl`, tokens, ids) — change `baseUrl` per server |
| `{baseUrl}/docs` | Swagger UI of the v1 API (try requests in the browser) |
| `{baseUrl}/docs/openapi.json` | OpenAPI 3 document — use it to generate a typed API client and TypeScript types |

## 2. Status

| Area | Status |
| --- | --- |
| Customer API (login, games, buying, tickets, results, wallet, profile, notifications) | Ready, automated tests pass |
| Admin API (dashboard, results and payouts, deposits and withdrawals, reports, games, draws, prices, agents, customers, banners, UPI accounts, notifications, support) | Ready, automated tests pass |
| Agent API (dashboard, own customers, own prices, commission, payouts) | Ready, automated tests pass |
| Shared server for the UI team (staging URL) | **Not yet** — deployment is the next backend phase. Until then the API runs on the backend developer's machine |
| SMS for OTP | Not connected on development/staging: the OTP is written to the server log, and the fixed test code below works |
| Online payment gateway | None: deposits are a UPI transfer plus an uploaded screenshot, approved by an admin (same as today) |
| Sri Chakra shop app | Not part of this API |

## 3. Which API to use

| | v1 API — use this | Legacy API — do not use for new screens |
| --- | --- | --- |
| Path | `/api/v1/…` | `/chakra/admin/auth/…` |
| For | All new UI: customer app, admin panel, agent panel | Only the Android app already in the Play Store (it keeps working unchanged) |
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

### Admin and agent (username + password)

`POST /api/v1/auth/staff/login` `{ username, password }` returns the same tokens and `staff: { type, id, name, role, roles, permissions, mustChangePassword }`. `type` is `admin` or `staff` (admin panel) or `agent` (agent panel); inside the admin panel, build the menu from `permissions` (section 9).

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

### Errors to handle on the buy screen

| Code | Show / do |
| --- | --- |
| `INSUFFICIENT_BALANCE` (409) | "Not enough balance" + button to Add money |
| `BOOKING_CLOSED` (409) | "Booking for this draw has closed" — reload draws |
| `NOT_FOR_SALE` (409) | Game/draw no longer sold — reload |
| `PRICE_CHANGED` (409) | Reload prices, show the new total, ask to confirm |
| `VALIDATION_FAILED` (422) | Highlight the line from `details` |
| `PURCHASE_RATE_LIMITED` (429) | "Too many purchases, try again in a moment" — wait `Retry-After` seconds |
| `SERVICE_BUSY` (503) | Retry automatically after `Retry-After` seconds **with the same Idempotency-Key** |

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
| Games, game types, prices | `catalogue.manage` | super admin |
| Customers: view / edit / wallet / delete | `customers.view` / `customers.edit` / `customers.wallet` / `customers.delete` | all / super admin, manager / super admin, finance (needs approval) / super admin |
| Transactions | `transactions.view` | super admin, finance |
| Deposits / withdrawals / UPI accounts | `deposits.review` / `withdrawals.review` / `payment_accounts.manage` | super admin, finance |
| Agents: view / manage / pay out | `agents.view` / `agents.manage` / `agents.payout` | all / super admin / super admin, finance |
| Banners and notifications / support | `engagement.manage` / `support.manage` | super admin, manager |
| Account reports: tickets, history (`/admin/reports/digit-tickets`, `kubera-tickets`, `digit-history`, `kubera-history`) | `reports.accounts` | all |
| Account reports: payments, accounts, game-wise (`/admin/reports/payments`, `accounts`, `game-wise`); add `format=csv` to download | `reports.finance` | super admin, finance |
| Audit log (`/admin/audit-log`) | `audit.view` | super admin (all), finance (money actions) |
| Approvals (`/admin/approvals`) | everyone sees their own requests; `approvals.decide` approves | super admin decides |
| Staff, roles, permissions (`/admin/staff`, `/admin/roles`, `/admin/permissions`, `/admin/admins/{id}/roles`) | `staff.manage` | super admin |
| Background jobs | `jobs.manage` | super admin |

The server refuses anything else with `403 FORBIDDEN`. Permissions are re-read on every request, so after a role change the same login gets the new menus — refresh the session (`GET /api/v1/auth/session`) when the app regains focus. `401 ACCOUNT_INACTIVE` means the account was disabled: go to the login page. When `staff.mustChangePassword` is `true` after login, send the user to a "choose your password" screen (`POST /api/v1/auth/staff/password`).

**Approvals.** A result declaration by someone without `approvals.decide` (a manager) and a wallet change by finance are **not done at once**: the server answers `202` with `{ approvalRequired: true, approval: { id, status: "pending", … } }`. Show "Sent for approval" — not "Done". The super admin sees pending requests on the dashboard (`approvals.pending`) and approves or rejects them (`POST /admin/approvals/{id}/approve` / `/reject` with a `note`). The requester can withdraw a pending request (`/cancel`). `409 APPROVAL_PENDING`: a request for the same draw or customer is already waiting. A wallet change waiting for approval must be sent on its own (no name or mobile in the same request).

Admin actions that change money ask for confirmation in the UI: declaring, correcting or deleting a result (pays or reverses winners), accepting deposits, completing withdrawals, agent payouts (needs an `Idempotency-Key`), editing a customer's wallet (needs a `reason`), approving a request. CSV downloads: `/admin/users.csv`, `/admin/draws/{id}/bidding.csv`.

### Agent panel

| Screen | Endpoints |
| --- | --- |
| Dashboard | `GET /api/v1/agent/dashboard` |
| My customers | `GET /api/v1/agent/users` |
| My prices | `GET` / `PUT /api/v1/agent/price-tables/{id}`, `GET` / `PATCH /api/v1/agent/kubera-prices/{id}` |
| Commission | `GET /api/v1/agent/commissions`, `GET /api/v1/agent/commission-report` |
| Payouts | `GET /api/v1/agent/payouts` |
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
| 404 | `NOT_FOUND`, `USER_NOT_FOUND` | "Not found" — go back or reload the list |
| 409 | Business rules (`INSUFFICIENT_BALANCE`, `BOOKING_CLOSED`, `PRICE_CHANGED`, `*_EXISTS`, `*_IN_USE`, `RESULT_EXISTS`, `ALREADY_PROCESSED`, …) | Show `message`; the reference lists the codes per endpoint |
| 413 | `FILE_TOO_LARGE`, `PAYLOAD_TOO_LARGE` | "File too large (max 5 MB)" |
| 422 | `VALIDATION_FAILED` | Show `details` next to the fields |
| 429 | `RATE_LIMITED`, `OTP_RATE_LIMITED`, `OTP_COOLDOWN`, `LOGIN_RATE_LIMITED`, `PURCHASE_RATE_LIMITED`, `WALLET_RATE_LIMITED` | Wait `Retry-After` seconds; disable the button with a countdown |
| 503 | `SERVICE_BUSY` | Retry after `Retry-After` seconds (same Idempotency-Key for purchases) |
| 500 | `INTERNAL_ERROR` | "Something went wrong" + request id |

## 11. Getting started in Postman

- Import both Postman files and select the **Chakrayudha local** environment; set `baseUrl` to the server you were given.
- Run the staff login request (admin or agent) or the customer OTP and verify requests in the **Auth** folder (OTP `000000`). The token is saved into the collection variables and used by every other request.
- Every request has a saved example response to compare with.

## 12. Contact

Report API problems to the backend team with: the endpoint, the request body (without tokens or passwords), the HTTP status, `error.code` and the `X-Request-Id`.
