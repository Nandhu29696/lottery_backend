# Sri Chakra shop app — coverage by the Node.js backend

Checked 2026-11-07 against `SRI_CHAKRA-ANDROID-PROJECT-DOC/` (API documentation, business-logic specification, project documentation, implementation report) and the shop app's PHP backend (`admin/application/controllers/Auth.php`).

## 1. Verdict

**Not covered: 0 of the 20 endpoints the shop app calls exist in `backend-node`.** This is the result of the scope decision recorded in the plan ("Scope update — single DB"): the Node backend serves only the customer platform (database `u146367552_chakrayudha`, Chakrayudha app); the shop / POS platform (database `u726773703_lottery`, Sri Chakra app, PHP in `admin/`) was deferred.

| | Customer app (Chakrayudha) | Shop app (Sri Chakra) |
| --- | --- | --- |
| Database | `u146367552_chakrayudha` (in the workspace) | `u726773703_lottery` (**dump not in the workspace**) |
| PHP backend | `_public_html chakrayudra/chakra/admin` | `admin/` |
| App base URL | `…/chakra/admin/auth/` | `https://chakraassociates.in/admin/auth/` |
| Node coverage | 38 legacy + 130 v1 endpoints | **none** |

Six endpoint **names** exist in both apps (`getDigitGames`, `get_kubera_active_games`, `get_digitgame_details`, `add_kubera_tickets`, `get_draw_results_by_date`, `get_kubera_today_tickets`). The Node versions answer the **customer** app: `user_id` means a customer, prices come from the customer/agent tables, purchases debit a wallet. They are **not** usable by the shop app, whose `user_id` is a shop, which has no wallet, buys in bulk with bill numbers and expects different response shapes.

## 2. Endpoint matrix

PHP line numbers refer to `admin/application/controllers/Auth.php`. "Reusable" = Node code that already implements the same rule for customers.

| # | Endpoint (app → PHP) | Purpose | PHP | Node | Reusable in Node |
| --- | --- | --- | --- | --- | --- |
| 1 | `POST shop_login` | Login with mobile + 6-char device id; refuses inactive shops | 7014 | ❌ | Staff-login pattern, rate limits |
| 2 | `POST register_shop` | Register a shop (name, mobile, region, area, 3-letter unique name) | 6910 | ❌ | Validation layer |
| 3 | `GET get_regions` | Region list | 7082 | ❌ | — |
| 4 | `POST get_areas` | Areas of a region | 7106 | ❌ | — |
| 5 | `POST getDigitGames` | Digit games on sale for the shop | 776 | ❌ (customer version only) | Catalogue service, booking window, cache |
| 6 | `POST get_kubera_active_games` | Kubera draw on sale + price | 6366 | ❌ (customer version only) | Kubera window (D15 fix) |
| 7 | `POST get_digitgame_details` | 1D/2D prices, 3D/4D tiers of a draw | 2027 | ❌ (customer version only) | Price-table service |
| 8 | `POST add_digit_tickets` | Single digit sale — **unused by the app** | 2826 | ❌ | — |
| 9 | `POST add_digit_bulk_tickets` | Bulk digit sale with `bill_no` (JSON) | 2972 | ❌ | Order pipeline, server pricing, row locks, idempotency |
| 10 | `POST add_kubera_tickets` | Single Kubera sale — **unused by the app** | 5953 | ❌ (customer version only) | — |
| 11 | `POST add_kubera_bulk_tickets` | Bulk Kubera sale with `bill_no` (JSON) | 6066 | ❌ | Kubera order pipeline |
| 12 | `POST check_shop_status` | Is the shop active (`"0"` forces logout) | 7142 | ❌ | — |
| 13 | `POST generate_bill_no` | Next bill number `YYMMDD` + unique name + 4-digit serial | 7298 | ❌ | — |
| 14 | `POST generate_bill_no_kubera` | Same for Kubera | 7353 | ❌ | — |
| 15 | `POST get_shop_account_report` | Sales, winnings, balance per date and game | 7431 | ❌ | Report queries, money helpers |
| 16 | `POST get_draw_results_by_date` | Digit results of a date | 5775 | ❌ (customer version only) | Results repository |
| 17 | `POST get_draw_results_kubera_by_date` | Kubera results of a date | 5829 | ❌ | Results repository |
| 18 | `GET get_digits_sub_category` | Digit sub-categories (report tabs) | 7272 | ❌ | Catalogue repository |
| 19 | `POST get_digits_today_tickets` | Today's digit tickets of the shop, grouped by time range | 7170 | ❌ | History repository patterns |
| 20 | `POST get_kubera_today_tickets` | Today's Kubera tickets of the shop, grouped by time range | 6724 | ❌ (customer version only) | History repository patterns |

## 3. Business logic (server side)

The client documents list what the app **assumes** the server does (SA-01…06). What the PHP shop backend actually does, and where Node stands:

| Rule | App assumes | PHP shop backend today | Node |
| --- | --- | --- | --- |
| SA-01 Validate user, numbers, positions, counts | yes | Shop must exist; number length = position length, digits only. Count and position values not checked | ❌ for shops (✅ for customers: positions, digits, count 1–9999, ≤ 1000 lines) |
| SA-02 Server recomputes the total | yes | ❌ **Charges `count × amount` sent by the app** (same defect as D3) | ❌ for shops (✅ server pricing for customers, v1) |
| SA-03 `bill_no` unique, duplicate rejected | yes | ❌ No uniqueness check; `generate_bill_no` only *calculates* the next number, so two parallel calls get the **same** number | ❌ (plan: `api_bill_sequences`, not built) |
| SA-04 No sale after cut-off | yes | Digits ✅ refused at `draw_date + end_time`. Kubera ⚠️ compares the **time of day only** (`current_time > end_time`), not the date — same defect as D15 in the customer app | ❌ for shops (✅ booking window for customers, D15 fixed in v1) |
| SA-05 `check_shop_status` controls trading | yes | ⚠️ Checked at login/status only; **purchases do not check the shop status**, so a deactivated shop that is still logged in can keep selling | ❌ |
| SA-06 `3d_id`/`4d_id` identify a price row | yes | Stored as sent, not checked | ❌ for shops (✅ tier ownership for customers) |
| `created_at` from the device (BR-40) | server should use its own clock | ❌ Stores the device's `created_at` | ❌ |
| Concurrency | — | One DB transaction, but `admin.Earned_amount` and `shops.sales` are read-then-written: parallel sales can lose updates | ❌ for shops (✅ in-place updates + row locks for customers) |
| Shop settlement (winnings) | — | Credits `shops.winning_amount`; zero-padding rule for shop numbers (plan §1.4) | ❌ (settlement engine is customer-only) |
| Account report: balance | BQ-10 asks | `balance = sales − winning`, **digit tickets only** (Kubera sales not included) | ❌ |
| Login security (BQ-09) | — | Mobile + first 6 characters of `ANDROID_ID`, no OTP/password/token | ❌ |

Client-side rules BR-01…BR-45 (ticket entry, BOX/SET/ALL BOARD expansion, cart merging, printing, receipts) are implemented in the app and need no backend work, except that the backend must accept the lines the app expands (one line per BOX permutation, `ABC`/`ABCD` positions, `null` groups in the bulk map).

## 4. Admin side of the shop platform (also not covered)

PHP `admin/` controllers with no Node equivalent: `Shop_Management.php` (shop tickets digits/Kubera, payments, accounts, game-wise report, history, activate/deactivate), `Region.php` (regions, areas, region logins), plus the shop parts of `Lottery_games.php` (results and settlement for shop tickets). Listed in the plan §3.2 / §3.3 as "Shops (B)" and "Geography (B)".

## 5. What it takes to cover it

1. **Decision:** bring platform B into scope (it was deferred).
2. **Input:** the `u726773703_lottery` database dump (schema of `shops`, `region`, `area`, shop columns of `digits_prizeselection` such as `bill_no`) — needed to build and test against real data; not in the workspace.
3. **Build** (estimate 2–3 weeks, reusing the customer modules): second DB connection or separate deployment; legacy routes for the 20 endpoints with PHP-identical bodies; bill-number service with real reservation and a unique `bill_no` per sale; bulk digit/Kubera orders with server pricing, shop-status check and server clock; shop settlement; the three shop reports; admin API for shops, regions and areas; tests and the same recorded documentation.
4. **Fix decisions** for the PHP defects above (server pricing, bill uniqueness, status check on sale, server clock), using the same "legacy keeps PHP behaviour unless a switch is on" approach as the customer app.
