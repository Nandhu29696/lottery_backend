# Admin roles plan — super admin, manager, finance

Status: **decisions taken 2026-11-17 (section 7)**; build plan in `ADMIN_PANEL_PLAN.md` (project root), phase A1. Written 2026-11-17 after checking both PHP admin panels.

## 1. What the PHP panels have today

Both PHP panels (customer platform `_public_html chakrayudra/chakra/admin`, shop platform `admin/`) have the same model.

| Item               | Today                                                                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin accounts     | Table `admin`: `username`, MD5 `password`, `role`. Live data has 2 rows: `superadmin` (role 1) and `admin` (role 2)                                                                                       |
| Roles              | Only two admin types: **1 = super admin**, **2 = "admin"**. No manager or finance role exists. Agents are a separate login (table `agents`)                                                               |
| Dashboard          | One dashboard, the same for both admin types. Customer panel: customers, lotteries, prizes, transactions, admin earned. Shop panel: shops, digit and Kubera lotteries, prizes, transactions, admin earned |
| What role 2 sees   | Only the Dashboard menu. Every other menu (users, agents, accounts, games, results, notifications, support, banners, UPI, deposits, withdrawals) is hidden unless role is 1                               |
| How it is enforced | **Only by hiding menu items** (`views/layouts/sidebar.php`). The controllers check nothing; the login hook (`hooks/Auth_check.php`) only checks that someone is logged in                                 |

Security findings (PHP, not changed — reported for the owner):

- **Role 2 can use every super admin screen** by typing its URL (for example `Upi/withdraw_request_list`), because only the menu is hidden.
- **A logged-in agent can open admin screens** in the customer panel by URL: the agent login also sets `user_id`, which is all the hook checks.
- Admin ids and agent ids share the same session field, so an admin opening `Agent/…` pages sees the data of the agent with the same id.
- `phpinfo.php` is publicly reachable and shows the server configuration; it should be deleted from the live server.
- The "Add UPI details" menu tests `$role == 2`, but `role` holds the text `admin`, so that condition never matches (harmless, menu shown to role 1 only).

### 1.1 How the PHP admin is configured (`_public_html chakrayudra/chakra/admin`)

One CodeIgniter 3 application serves the admin panel, the agent panel, the customer app API (`Auth.php`) and leftover template pages (`Web.php`: car booking, not used). Compared with the Node backend:

| Setting                             | PHP admin today                                                                                                                                                                                       | Node backend                                                                                                                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login                               | One form; `admin` table first (unsalted MD5), then active `agents` (bcrypt)                                                                                                                           | Same order and same password checks (`POST /api/v1/auth/staff/login`)                                                                                                                                                 |
| Session                             | Server-side file session, cookie `ci_session`, 2 hours; `cookie_httponly` and `cookie_secure` off; session id not regenerated on login                                                                | Access token 15 min + single-use refresh token 30 days; no cookies                                                                                                                                                    |
| Who is logged in                    | `user_id` in the session holds **either** an admin id **or** an agent id; `role` = `admin`/`agent`, `admin_type` = 1/2                                                                                | Token carries type (admin/staff/agent/customer), id and role. Admin-panel permissions are re-read for every admin request (cached ≤ 10 s); agents and customers are re-checked when the token is refreshed (≤ 15 min) |
| Access check                        | Hook allows any logged-in session to every controller; roles only hide menu items. Agent pages load the `agents` row by `user_id`, so an admin who opens an agent URL sees the agent with the same id | Every route checks the role on the server; agents only see their own data                                                                                                                                             |
| Brute force                         | No limit on login attempts                                                                                                                                                                            | Rate limits per IP and per username, same error for every failure                                                                                                                                                     |
| CSRF                                | Off (`csrf_protection = FALSE`)                                                                                                                                                                       | Not applicable (bearer token, no cookies)                                                                                                                                                                             |
| Change own password / manage admins | Not available — admins exist only as rows added in the database                                                                                                                                       | Only the `create-admin` script today; staff management API in this plan                                                                                                                                               |
| Audit                               | None; admin earnings always written to `admin` id 1                                                                                                                                                   | Audit log of every admin change (who, what, before/after)                                                                                                                                                             |
| Error logging                       | `log_threshold` set twice in `config.php`; the second (`0`) wins — nothing logged; PHP `error_log` file inside the web folder                                                                         | Structured logs of every request, activity and SQL (`docs/LOGGING.md`)                                                                                                                                                |
| Secrets                             | Database user and password written in `config/database.php`; `encryption_key` empty                                                                                                                   | Environment variables (`.env`), checked at start-up                                                                                                                                                                   |
| Files in the web root               | `phpinfo.php` (shows full server configuration), `test.php`, `default.php`, `cron_kubera.log`                                                                                                         | —                                                                                                                                                                                                                     |

## 2. What the Node backend does today

| Role                         | Access                                                                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `super_admin` (admin.role 1) | Everything under `/api/v1/admin`                                                                                                                                         |
| `admin` (admin.role 2)       | Dashboard, results (declare / correct / delete), deposits, withdrawals, bidding and holds. Everything else returns `403` (open decision 7.1 in `PHP_VS_NODE_CHANGES.md`) |
| `agent`                      | Only `/api/v1/agent/…` and only their own data                                                                                                                           |

Roles are checked on the server on every request and re-read from the database, so a change takes effect immediately. `GET /api/v1/admin/dashboard` returns one set of counters for every admin.

## 3. Proposed model: permissions, with roles as bundles

- The server checks **permissions** (for example `deposits.review`), never role names. Every admin route declares the permission it needs.
- A **role is a named bundle of permissions**. Three built-in roles: super admin, manager, finance. A new role later (for example "support") is a new bundle, with no route changes.
- Login and `GET /api/v1/auth/session` return the role and the **list of permissions**. The admin UI builds its menu and buttons from that list; the server still refuses anything not allowed (`403 FORBIDDEN`).
- Role changes apply within seconds without a new login (permissions are re-read on every admin request); disabling an account or resetting its password ends its sessions at once.

## 4. Permission matrix (one open point: manager declaring results, section 7)

| Area             | Permission                                                                                                         | Super admin | Manager | Finance                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ | ----------- | ------- | ----------------------- |
| Dashboard        | `dashboard.operations` — users, draws, tickets sold, results pending, support queue                                | ✅          | ✅      | ✅                      |
| Dashboard        | `dashboard.finance` — money in/out, pending amounts, earnings, commission payable                                  | ✅          | —       | ✅                      |
| Draws            | `schedule.manage` — draw templates, draws, Kubera draws                                                            | ✅          | ✅      | —                       |
| Results          | `results.declare` — declare a result (pays winners)                                                                | ✅          | ✅      | —                       |
| Results          | `results.correct` — correct or delete a result (reverses payouts)                                                  | ✅          | —       | —                       |
| Reports          | `reports.bidding` — bidding per draw, CSV                                                                          | ✅          | ✅      | ✅                      |
| Reports          | `reports.accounts` — customer digit / Kubera tickets and history (PHP "Accounts" menu)                             | ✅          | ✅      | ✅                      |
| Reports          | `reports.finance` — payments, accounts (sales, winnings, balance), game-wise                                       | ✅          | —       | ✅                      |
| Reports          | `holds.manage` — hold tickets of a draw                                                                            | ✅          | ✅      | —                       |
| Games and prices | `catalogue.manage` — categories, game types, price tables, Kubera prices                                           | ✅          | —       | —                       |
| Customers        | `customers.view` — list, detail, CSV                                                                               | ✅          | ✅      | ✅                      |
| Customers        | `customers.edit` — name, mobile, agent                                                                             | ✅          | ✅      | —                       |
| Customers        | `customers.wallet` — adjust wallet (reason required, audited); finance only **requests**, the super admin approves | ✅ (direct) | —       | ✅ (request)            |
| Approvals        | `approvals.decide` — approve or reject pending requests                                                            | ✅          | —       | —                       |
| Customers        | `customers.delete`                                                                                                 | ✅          | —       | —                       |
| Money            | `transactions.view` — all wallet transactions                                                                      | ✅          | —       | ✅                      |
| Money            | `deposits.review` — accept / reject deposits, view proofs                                                          | ✅          | —       | ✅                      |
| Money            | `withdrawals.review` — complete / fail withdrawals                                                                 | ✅          | —       | ✅                      |
| Money            | `payment_accounts.manage` — UPI accounts for deposits                                                              | ✅          | —       | ✅                      |
| Agents           | `agents.view` — agents, their customers, commission report                                                         | ✅          | ✅      | ✅                      |
| Agents           | `agents.manage` — create, edit, delete, commission rules                                                           | ✅          | —       | —                       |
| Agents           | `agents.payout` — pay out commission                                                                               | ✅          | —       | ✅                      |
| Content          | `engagement.manage` — banners, notifications                                                                       | ✅          | ✅      | —                       |
| Content          | `support.manage` — customer support requests                                                                       | ✅          | ✅      | —                       |
| System           | `jobs.manage` — background jobs                                                                                    | ✅          | —       | —                       |
| System           | `staff.manage` — create staff, set roles, disable, reset passwords                                                 | ✅          | —       | —                       |
| System           | `audit.view` — audit log of every admin change                                                                     | ✅          | —       | ✅ (money actions only) |

Principle behind the split: **manager runs the game** (draws, results, customers, content), **finance moves money** (deposits, withdrawals, wallet adjustments, payouts, UPI accounts), **only the super admin changes prices and commissions, corrects results and manages staff**.

## 5. Dashboard per role

`GET /api/v1/admin/dashboard` returns only the sections the caller may see:

| Section      | Contents                                                                                                                                                                                        | Roles                |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `operations` | Customers (total, new today), today's draws and how many still need a result, tickets sold today (count), unread support requests                                                               | All three            |
| `finance`    | Sales today, winnings paid today, admin earned, deposits pending (count and amount), withdrawals pending (count and amount), deposits and withdrawals completed today, agent commission payable | Super admin, finance |

The current fields stay in the response for compatibility.

## 6. Build plan (new phase, about 1–1.5 weeks)

| Step                  | Work                                                                                                                                                                                                                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staff accounts        | Roles in `api_roles` + `api_role_permissions`; new staff in `api_staff_users` (bcrypt); roles of every person in `api_staff_roles` (several per person, by `role_id`). Same `POST /api/v1/auth/staff/login`. `admin` table unchanged: id 1 → Super admin, id 2 → Manager + Finance (table design: `ADMIN_PANEL_PLAN.md` A1) |
| Roles and permissions | Defined in code (three bundles above); the role of each staff member stored in the database. All admin routes switch from role checks to permission checks                                                                                                                                                                  |
| Staff management API  | `GET/POST /api/v1/admin/staff`, `PATCH /api/v1/admin/staff/{id}` (name, role, active), `POST /api/v1/admin/staff/{id}/reset-password`, `POST /api/v1/auth/staff/password` (change own password). Super admin only; audited                                                                                                  |
| Login and session     | Return `role` and `permissions`; changing role or disabling ends sessions                                                                                                                                                                                                                                                   |
| Dashboard             | Split into `operations` and `finance` sections                                                                                                                                                                                                                                                                              |
| Audit log             | `GET /api/v1/admin/audit-log` (filter by staff, action, date)                                                                                                                                                                                                                                                               |
| Tests and docs        | Permission tests for every admin route and role; API reference, Postman and UI guide regenerated                                                                                                                                                                                                                            |

Why a new table instead of more rows in `admin`: the PHP panel lets **any** `admin` row open every screen by URL (section 1). A manager or finance account added to `admin` could do everything in PHP. Accounts in `api_staff_users` cannot log in to PHP at all, and get bcrypt passwords instead of MD5. The cost: these staff need the new admin UI, not the PHP panel.

## 7. Decisions

Taken 2026-11-17:

1. **Wallet adjustments by finance need super admin approval** (approval requests).
2. **The existing `admin` account (role 2) becomes Manager + Finance**; a person may hold several roles.
3. **New tables** for roles, permissions, staff and role links; the `admin` table and its data stay unchanged.
4. UI: Ant Design, built by the backend team, served on the API server at `/` (`ADMIN_PANEL_PLAN.md`).

Still open:

1. **Manager declaring results** without approval (as in the matrix) — confirm.
2. **Shop platform:** the same roles for the shop admin panel once platform B is in scope?
3. **PHP security holes** (section 1): someone must fix or restrict the PHP panel, or move staff to the new UI quickly — the Node work cannot protect PHP.
