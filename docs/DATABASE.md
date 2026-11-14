# Database Reference — `u146367552_chakra`

| Field | Value |
| --- | --- |
| Source | `u146367552_chakrayudha.sql` (phpMyAdmin 5.2.2 dump, generated 2026-10-30 10:21) |
| Server | MariaDB 11.8.9 · PHP 7.2 application |
| Tables | 57 (34 in use, 23 legacy/empty) · no views, triggers, procedures or events |
| Foreign keys | 3, all on unused tables (`user_commissions`, `user_financials`, `user_history` → `users`) |
| Charsets | mixed: `utf8mb4` (most), `latin1` (tickets, schedule, users' bank data), `utf8mb3` (price tables, hold bids) |
| Dump time zone | `SET time_zone = "+00:00"`; the PHP app writes `DATETIME` values with `date()` in IST |

This is the single database the Node.js API connects to. The API never alters these tables; it only adds its own `api_*` tables.

---

## 1. Domain overview

```mermaid
flowchart LR
    subgraph Identity
        admin
        agents
        users
        bank_accounts
    end
    subgraph Catalogue
        ticket_category
        t3d4d[3d_4d_types]
        t3dl[3d_lottery]
        p3d[3d_price_selections]
        p4d[4d_price_selections]
        kubera_tickets
    end
    subgraph Schedule
        lotterydigitgames
        lotterygames
        kubera_lotterygames
    end
    subgraph Bets
        digits_prizeselection
        kubera_prizeselection
        hold_bids
    end
    subgraph Results
        draw_results
        kubera_draw_results
    end
    subgraph Money
        transactions
        recharge_request
        upi_details
        tbl_user_financial
    end
    subgraph Agents
        agent_commision
        agent_commission_kubera
        agent_commission_earned
        commission_earned
        agent_payouts
    end
    Catalogue --> Schedule --> Bets --> Results
    Identity --> Bets
    Identity --> Money
    Agents --> Identity
```

## 2. ER diagram (logical relationships)

The database declares no foreign keys for live tables. The relationships below are **logical**: taken from the PHP code joins and confirmed against the dump data (see §3 for orphan counts). Dashed lines mark references stored in a column whose name or type does not match the target (for example `transactions.user_name` holds `users.id`).

Mermaid attribute names cannot start with a digit, so columns such as `3d_id` are shown as `three_d_id` with the real name in quotes.

```mermaid
erDiagram
    agents ||--o{ users : "refers (users.agent_id)"
    users ||--o| bank_accounts : "has payout account"
    users ||--o{ digits_prizeselection : "buys digit lines"
    users ||--o{ kubera_prizeselection : "buys kubera lines"
    users ||--o{ recharge_request : "requests deposit"
    users ||..o{ transactions : "ledger (user_name = users.id)"
    users ||--o{ tbl_user_financial : "daily withdrawals"
    users ||..o{ notifications : "receives (varchar user_id)"
    users ||--o{ support_requests : "raises"
    upi_details ||--o{ recharge_request : "paid to (account_id)"

    ticket_category ||--o{ t3d_4d_types : "has 3D/4D tiers"
    ticket_category ||--o{ t3d_lottery : "1D/2D price per sub-category"
    agents |o--o{ t3d_lottery : "agent override (0 = admin)"
    t3d_lottery ||--o{ t3d_price_selections : "3D tier prices"
    t3d_lottery ||--o{ t4d_price_selections : "4D tier prices"
    t3d_4d_types ||--o{ t3d_price_selections : "tier (game_type 2)"
    t3d_4d_types ||--o{ t4d_price_selections : "tier (game_type 1)"
    ticket_category ||--o{ kubera_tickets : "kubera price (category)"
    agents |o--o{ kubera_tickets : "agent override (0 = admin)"

    ticket_category ||--o{ lotterydigitgames : "daily draw template"
    ticket_category ||--o{ lotterygames : "digit draws (sub_category)"
    ticket_category ||--o{ kubera_lotterygames : "kubera draws (sub_category)"

    lotterygames ||--o{ digits_prizeselection : "lines (ticket_id)"
    t3d_price_selections |o--o{ digits_prizeselection : "3D tier (3d_id)"
    t4d_price_selections |o--o{ digits_prizeselection : "4D tier (4d_id)"
    lotterygames ||..o| draw_results : "result (game_name = id)"
    kubera_lotterygames ||--o{ kubera_prizeselection : "lines (game_id)"
    kubera_lotterygames ||..o| kubera_draw_results : "result (game_name = id)"
    lotterygames ||--o{ hold_bids : "admin holds (ticket_id)"

    agents ||--o{ agent_commision : "digit commission rules"
    t3d_lottery ||--o{ agent_commision : "rule for lottery_id"
    t3d_price_selections |o--o{ agent_commision : "3D tier rule"
    t4d_price_selections |o--o{ agent_commision : "4D tier rule"
    agents ||--o{ agent_commission_kubera : "kubera commission rule"
    ticket_category ||--o{ agent_commission_kubera : "category_id"
    agents ||--o{ agent_commission_earned : "earned per bet line"
    users ||--o{ agent_commission_earned : "from user's bets"
    agents ||--o| commission_earned : "running totals"
    agents ||--o{ agent_payouts : "paid out"

    admin {
        int id PK
        varchar username
        varchar password "MD5"
        varchar Earned_amount "today's sales, reset 00:05"
        int role "1 super admin, 2 admin"
    }
    agents {
        int id PK
        varchar username UK
        varchar password "bcrypt"
        varchar referral_code
        enum status "active, inactive"
    }
    users {
        int id PK
        varchar user_name
        varchar mobileNo "not unique in schema"
        int agent_id FK
        decimal wallet "deposit balance"
        decimal amount "winnings balance"
        varchar profileImage
    }
    bank_accounts {
        int id PK
        int user_id FK
        varchar account_no
        varchar ifsc_code
        varchar upi_address
    }
    ticket_category {
        int id PK "sub-category id"
        varchar category "1 digits, 2 state, 3 kubera"
        varchar sub_category "display name"
    }
    t3d_4d_types["3d_4d_types"] {
        int id PK
        int category_id FK "ticket_category.id"
        int game_type "1 = 4D, 2 = 3D"
        varchar type_name "Diamond, Platinum, Silver"
    }
    t3d_lottery["3d_lottery"] {
        int id PK
        varchar category FK "ticket_category.id"
        int agent_id FK "0 = admin default"
        varchar one_d_price "1D_price"
        varchar two_d_price "2D_price"
        varchar one_d_amount "1D_amount (win)"
        varchar two_d_amount "2D_amount (win)"
    }
    t3d_price_selections["3d_price_selections"] {
        int id PK "sent by apps as 3d_id"
        varchar lottery_id FK "3d_lottery.id"
        int agent_id FK
        int type_id FK "3d_4d_types.id"
        varchar ticket_price
        varchar win_amount_abc
        varchar win_amount_bc
        varchar win_amount_c
    }
    t4d_price_selections["4d_price_selections"] {
        int id PK "sent by apps as 4d_id"
        int lottery_id FK "3d_lottery.id"
        int agent_id FK
        int type_id FK "3d_4d_types.id"
        varchar ticket_price
        varchar win_amount_abcd
        varchar win_amount_bcd
        varchar win_amount_cd
        varchar win_amount_d
    }
    kubera_tickets {
        int id PK
        int agent_id FK "0 = admin default"
        varchar category FK "ticket_category.id"
        decimal price_amount
        decimal win_amount
    }
    lotterydigitgames {
        int id PK
        varchar category
        varchar sub_category FK
        date start_date
        time start_time "booking opens"
        time end_time "booking closes"
        time draw_time
    }
    lotterygames {
        int id PK "draw id, apps call it ticket_id"
        varchar category "1"
        varchar sub_category FK
        date draw_date
        time start_time
        time end_time
        time draw_time
    }
    kubera_lotterygames {
        int id PK "apps call it game_id"
        varchar category "3"
        varchar sub_category FK
        date draw_date
        time start_time
        time end_time
        time draw_time
    }
    digits_prizeselection {
        int id PK
        int user_id FK
        int ticket_id FK "lotterygames.id"
        varchar draw_no
        varchar game_type "1D, 2D, 3D, 4D"
        varchar selected_position "A..C, AB, BC, AC, ABC, ABCD"
        varchar number
        int count
        decimal amount "unit price (digits flow)"
        decimal winning_amount
        int three_d_id FK "3d_id"
        int four_d_id FK "4d_id"
    }
    kubera_prizeselection {
        int id PK
        int user_id FK
        varchar game_id FK "kubera_lotterygames.id"
        varchar selected_position "A..J"
        varchar number "0-9"
        int count
        decimal amount "line total"
        decimal winning_amount
    }
    hold_bids {
        int id PK
        int ticket_id FK "lotterygames.id"
        int subcategory_id FK
        varchar position
        int count
        varchar type_id
        int three_d_id FK "3d_id"
        int four_d_id FK "4d_id"
        datetime draw_datetime
    }
    draw_results {
        int id PK
        text game_name FK "lotterygames.id"
        date draw_date
        varchar winning_numbers "4 digits"
    }
    kubera_draw_results {
        int id PK
        text game_name FK "kubera_lotterygames.id"
        date draw_date
        varchar winning_numbers_a "... through _j"
    }
    transactions {
        int id PK
        varchar transaction_id "TXN..."
        varchar user_name FK "users.id"
        varchar transaction_type "Ticket Purchase, Withdrawal, Recharge"
        decimal amount
        enum status "Completed, Pending, Failed"
    }
    recharge_request {
        int id PK
        int user_id FK
        int account_id FK "upi_details.id"
        varchar amount
        varchar transactionId "UPI ref, unique by code"
        varchar payment_proof
        int status "0 pending, 1 accepted, 2 rejected"
    }
    upi_details {
        int id PK
        varchar name
        varchar upi_id
        varchar time_slot
        varchar upi_qr_code
    }
    tbl_user_financial {
        int id PK
        int user_id FK
        decimal today_withdrawal
        date created_at "one row per user per day"
    }
    notifications {
        int id PK
        varchar user_id FK
        varchar title
        int read_status "0 unread, 1 read"
    }
    support_requests {
        int id PK
        int user_id FK
        text message
    }
    agent_commision {
        int id PK
        int agent_id FK
        int lottery_id FK "3d_lottery.id"
        int three_d_price_selection_id FK "3d_price_selection_id"
        int four_d_price_selection_id FK "4d_price_selection_id"
        varchar one_d_com "1d_com, 2d_com, 3d_com, 4d_com"
        varchar one_d_win_com "1d_win_com, 2d_win_com, win_amount_*_com"
    }
    agent_commission_kubera {
        int id PK
        int agent_id FK
        int category_id FK
        decimal ticket_commission
        decimal win_commission
    }
    agent_commission_earned {
        int id PK
        int agent_id FK
        int user_id FK
        int ticket_id "draw id"
        int sub_category FK
        varchar game_type
        decimal ticket_commission
        decimal win_commission
    }
    commission_earned {
        int id PK
        int agent_id FK
        decimal total_sales
        decimal commission_earned
    }
    agent_payouts {
        int id PK
        int agent_id FK
        date date
        decimal payout_amount
    }
```

## 3. Relationship verification against the dump

Orphans are references whose target row no longer exists (deleted users/agents, or prices created before the current `3d_lottery` rows). Because there are no FK constraints, the API must tolerate them: use `LEFT JOIN`, never assume the parent exists, and never add constraints that would reject this data.

| Reference | Rows referencing | Orphans | Orphan values |
| --- | --- | --- | --- |
| `users.agent_id` → `agents.id` | 8 | 0 | — |
| `3d_lottery.category` → `ticket_category.id` | 21 | 0 | — |
| `3d_lottery.agent_id` → `agents.id` | 18 | 4 | agents 5, 10 |
| `3d_price_selections.lottery_id` → `3d_lottery.id` | 46 | 5 | 1–5 |
| `3d_price_selections.type_id` → `3d_4d_types.id` | 33 | 0 | — |
| `4d_price_selections.lottery_id` → `3d_lottery.id` | 26 | 5 | 1–5 |
| `4d_price_selections.type_id` → `3d_4d_types.id` | 17 | 0 | — |
| `3d_4d_types.category_id` → `ticket_category.id` | 14 | 0 | — |
| `kubera_tickets.category` → `ticket_category.id` | 2 | 0 | — |
| `lotterygames.sub_category` → `ticket_category.id` | 1,699 | 0 | — |
| `kubera_lotterygames.sub_category` → `ticket_category.id` | 4,537 | 0 | — |
| `lotterydigitgames.sub_category` → `ticket_category.id` | 9 | 0 | — |
| `digits_prizeselection.ticket_id` → `lotterygames.id` | 3,832 | 0 | — |
| `digits_prizeselection.user_id` → `users.id` | 3,832 | 128 | user 14 |
| `digits_prizeselection.3d_id` → `3d_price_selections.id` | 1,095 | 8 | 12, 14 |
| `digits_prizeselection.4d_id` → `4d_price_selections.id` | 1,489 | 4 | 10 |
| `kubera_prizeselection.game_id` → `kubera_lotterygames.id` | 199 | 0 | — |
| `kubera_prizeselection.user_id` → `users.id` | 199 | 76 | users 2, 5–8, 14 |
| `draw_results.game_name` → `lotterygames.id` | 34 | 0 | — (one result per draw) |
| `kubera_draw_results.game_name` → `kubera_lotterygames.id` | 12 | 0 | — |
| `hold_bids.ticket_id` → `lotterygames.id` | 56 | 0 | — |
| `transactions.user_name` → `users.id` | 366 | 59 | users 10, 11, 14 |
| `recharge_request.user_id` → `users.id` | 40 | 12 | users 2, 4, 6–8, 14 |
| `recharge_request.account_id` → `upi_details.id` | 8 (32 rows use 0) | 2 | 4 |
| `bank_accounts.user_id` → `users.id` | 6 | 3 | users 2, 4, 14 |
| `notifications.user_id` → `users.id` | 11 | 11 | users 1–4 |
| `support_requests.user_id` → `users.id` | 5 | 5 | users 2, 4 |
| `tbl_user_financial.user_id` → `users.id` | 6 | 2 | user 2 |
| `agent_commision.agent_id` → `agents.id` | 50 | 23 | agents 3–7, 10 |
| `agent_commision.lottery_id` → `3d_lottery.id` | 50 | 0 | — |
| `agent_commission_kubera.agent_id` → `agents.id` | 4 | 3 | agents 3, 4, 6 |
| `agent_commission_earned.agent_id` → `agents.id` | 2,548 | 641 | agents 5, 10 |
| `agent_commission_earned.user_id` → `users.id` | 2,548 | 52 | user 14 |
| `commission_earned.agent_id` → `agents.id` | 8 | 5 | agents 3–6, 10 |
| `agent_payouts.agent_id` → `agents.id` | 7 | 4 | agents 3, 6 |

## 4. Data facts that affect the API

- **Reference data in the dump**
  - `ticket_category`: 2 = Kubera Win Win (category 3); 6 = Kerala lottery, 7 = Dear lottery, 8 = Shurabi lottery (category 1).
  - `lotterygames.category` is always `1` (1,699 draws); `kubera_lotterygames.category` is always `3` (4,537 draws). State-lottery data (category 2) does not exist.
  - Admin default prices are rows with `agent_id = 0`; agent overrides exist for agents 5, 8–13.
- **Enumerations stored as numbers or strings**: `recharge_request.status` (0/1/2), `notifications.read_status` (0/1), `admin.role` (1/2), `3d_4d_types.game_type` (1 = 4D, 2 = 3D), `banners.status` (`active`), `transactions.status` (`Completed`/`Pending`/`Failed`), `transactions.transaction_type` (`Ticket Purchase`, `Withdrawal`, `Recharge`), `agent_commission_earned.game_type` (`1D`, `2D`, `3D`, `4D`, `kubera`).
- **Uniqueness the schema does not enforce**: `users.mobileNo` (mobile `9500551239` appears twice), one bank account per user, one result per draw, one `tbl_user_financial` row per user per day, `recharge_request.transactionId`. The API enforces these in code exactly as PHP does, and must handle the existing duplicate mobile (PHP picks the first row).
- **Money columns are mixed types**: `varchar` for `admin.Earned_amount`, `recharge_request.amount`, all `3d_lottery`/`3d_price_selections`/`4d_price_selections` prices and `agent_commision` rates; `decimal` elsewhere. Read as strings, compute with decimal arithmetic.
- **IDs in text columns**: `transactions.user_name`, `notifications.user_id`, `kubera_prizeselection.game_id`, `draw_results.game_name`, `kubera_draw_results.game_name`, `3d_price_selections.lottery_id`, `3d_lottery.category`, `kubera_tickets.category`. Compare as strings or cast explicitly.
- **Zero dates** occur (`0000-00-00`, `0000-00-00 00:00:00`) in `banners`, `agent_commission_earned.date`, `digits_prizeselection.created_at`. Connect with `dateStrings` so they are not converted.
- **Mixed charsets**: connect with `utf8mb4`; MariaDB converts per column. Names in `latin1` tables (e.g. `bank_accounts.name_in_book`) cannot store characters outside Latin-1.
- **Missing indexes**: only primary keys plus `agents.username` (unique) and a few `user_id` keys on small tables. Frequent filters (`digits_prizeselection.ticket_id`/`user_id`, `kubera_prizeselection.game_id`/`user_id`, `transactions.user_name`, `lotterygames.sub_category + draw_date`) scan the whole table; adding indexes needs approval (plan Phase 12).
- `sales_history` has no primary key.

## 5. Table dictionary

Generated from the `CREATE TABLE` and `ALTER TABLE` statements in the dump. Row counts are from the dump's `INSERT` statements.

### Identity and accounts

#### `admin`

Rows in dump: **2** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 3

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `username` | `varchar(500)` | NO |  |  |
| `password` | `varchar(1000)` | NO |  |  |
| `Earned_amount` | `varchar(10)` | NO | `'0'` |  |
| `role` | `int(10)` | NO |  | 1-super admin,2-admin |

#### `agents`

Rows in dump: **5** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 14 · Other keys: unique key `user_name`(username)

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `name` | `varchar(255)` | NO |  |  |
| `phone` | `varchar(255)` | NO |  |  |
| `email` | `varchar(255)` | NO |  |  |
| `username` | `varchar(255)` | NO |  |  |
| `password` | `varchar(255)` | NO |  |  |
| `commission` | `decimal(5,2)` | YES | `0.00` |  |
| `referral_code` | `varchar(255)` | NO |  |  |
| `status` | `enum('active','inactive')` | YES | `'active'` |  |
| `created_at` | `datetime` | NO | `current_timestamp()` |  |

#### `users`

Rows in dump: **26** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 39

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_name` | `varchar(255)` | NO |  |  |
| `amount` | `decimal(10,2)` | YES | `NULL` |  |
| `agent_id` | `int(11)` | YES | `NULL` |  |
| `mobileNo` | `varchar(60)` | NO |  |  |
| `referralCode` | `varchar(100)` | YES | `NULL` |  |
| `wallet` | `decimal(20,2)` | YES | `0.00` |  |
| `profileImage` | `varchar(500)` | NO |  |  |
| `updated_at` | `varchar(100)` | NO |  |  |

#### `bank_accounts`

Rows in dump: **6** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 7

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `name_in_book` | `varchar(100)` | NO |  |  |
| `account_no` | `varchar(500)` | NO |  |  |
| `ifsc_code` | `varchar(500)` | NO |  |  |
| `upi_address` | `varchar(500)` | NO |  |  |
| `email_id` | `varchar(500)` | NO |  |  |

### Catalogue and pricing

#### `ticket_category`

Rows in dump: **4** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 9

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `category` | `varchar(30)` | NO |  |  |
| `sub_category` | `varchar(100)` | NO |  |  |

#### `3d_4d_types`

Rows in dump: **14** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 15

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `category_id` | `int(11)` | NO |  |  |
| `game_type` | `int(11)` | NO |  | 1-4D, 2-3D |
| `type_name` | `varchar(100)` | NO |  |  |
| `created_at` | `datetime` | NO | `current_timestamp()` |  |

#### `3d_lottery`

Rows in dump: **21** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 27

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(10)` | NO |  |  |
| `category` | `varchar(100)` | NO |  |  |
| `agent_id` | `int(11)` | NO |  |  |
| `1D_price` | `varchar(100)` | NO |  |  |
| `2D_price` | `varchar(100)` | NO |  |  |
| `3D_price` | `varchar(100)` | NO |  |  |
| `1D_amount` | `varchar(100)` | NO |  |  |
| `2D_amount` | `varchar(100)` | NO |  |  |
| `3D_amount` | `varchar(100)` | NO |  |  |
| `created_at` | `datetime` | NO |  |  |

#### `3d_price_selections`

Rows in dump: **46** · Charset: `utf8mb3` · PK: id · Next AUTO_INCREMENT: 52

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(10)` | NO |  |  |
| `agent_id` | `int(11)` | NO |  |  |
| `lottery_id` | `varchar(10)` | NO |  |  |
| `type_id` | `int(11)` | NO |  |  |
| `type_name` | `varchar(500)` | NO |  |  |
| `ticket_price` | `varchar(10)` | NO |  |  |
| `win_amount_abc` | `varchar(10)` | NO | `'0'` |  |
| `win_amount_bc` | `varchar(10)` | NO | `'0'` |  |
| `win_amount_c` | `varchar(10)` | NO | `'0'` |  |

#### `4d_price_selections`

Rows in dump: **26** · Charset: `utf8mb3` · PK: id · Next AUTO_INCREMENT: 30

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(10)` | NO |  |  |
| `agent_id` | `int(11)` | NO |  |  |
| `lottery_id` | `int(10)` | NO |  |  |
| `type_id` | `int(11)` | NO |  |  |
| `type_name` | `varchar(500)` | NO |  |  |
| `ticket_price` | `varchar(10)` | NO |  |  |
| `win_amount_abcd` | `varchar(10)` | NO | `'0'` |  |
| `win_amount_bcd` | `varchar(10)` | NO | `'0'` |  |
| `win_amount_cd` | `varchar(10)` | NO | `'0'` |  |
| `win_amount_d` | `varchar(10)` | NO | `'0'` |  |

#### `kubera_tickets`

Rows in dump: **2** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 3

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `agent_id` | `int(11)` | NO |  |  |
| `ticket_name` | `varchar(5)` | NO |  |  |
| `price_amount` | `decimal(10,2)` | NO |  |  |
| `win_amount` | `decimal(10,2)` | NO |  |  |
| `category` | `varchar(255)` | NO |  |  |
| `created_at` | `timestamp` | NO | `current_timestamp()` |  |
| `updated_at` | `timestamp` | NO | `current_timestamp() ON UPDATE current_timestamp()` |  |

#### `statelottery`

Rows in dump: **0** · Charset: `latin1` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `category` | `varchar(40)` | NO |  |  |
| `min_bit_amount` | `varchar(60)` | NO |  |  |
| `max_bit_1d` | `varchar(70)` | NO |  |  |
| `max_bit_2d` | `varchar(80)` | NO |  |  |
| `max_bit_3d` | `varchar(90)` | NO |  |  |
| `max_bit_4d` | `varchar(100)` | NO |  |  |

### Draw schedule

#### `lotterydigitgames`

Rows in dump: **9** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 10

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `category` | `varchar(40)` | NO |  |  |
| `sub_category` | `varchar(100)` | NO |  |  |
| `start_date` | `date` | NO |  |  |
| `draw_time` | `time` | NO |  |  |
| `start_time` | `time` | NO |  |  |
| `end_time` | `time` | NO |  |  |
| `created_at` | `datetime` | NO |  |  |

#### `lotterygames`

Rows in dump: **1699** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 1730

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `category` | `varchar(40)` | NO |  |  |
| `sub_category` | `varchar(100)` | NO |  |  |
| `draw_date` | `date` | NO |  |  |
| `draw_time` | `time` | NO |  |  |
| `start_time` | `time` | NO |  |  |
| `end_time` | `time` | NO |  |  |
| `created_at` | `datetime` | NO |  |  |

#### `kubera_lotterygames`

Rows in dump: **4537** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 4538

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `category` | `varchar(40)` | NO |  |  |
| `sub_category` | `varchar(100)` | NO |  |  |
| `draw_date` | `date` | NO |  |  |
| `draw_time` | `time` | NO |  |  |
| `start_time` | `time` | NO |  |  |
| `end_time` | `time` | NO |  |  |
| `created_at` | `datetime` | NO |  |  |

### Tickets (bets)

#### `digits_prizeselection`

Rows in dump: **3832** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 3916

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `ticket_id` | `int(10)` | NO |  |  |
| `draw_no` | `varchar(100)` | NO |  |  |
| `game_type` | `varchar(100)` | NO |  |  |
| `selected_position` | `varchar(100)` | NO |  |  |
| `number` | `varchar(100)` | NO |  |  |
| `count` | `int(100)` | NO | `1` |  |
| `amount` | `decimal(20,2)` | YES | `0.00` |  |
| `winning_amount` | `decimal(10,2)` | NO |  |  |
| `3d_id` | `int(10)` | YES | `0` |  |
| `4d_id` | `int(10)` | YES | `0` |  |
| `created_at` | `datetime` | NO | `current_timestamp()` |  |

#### `kubera_prizeselection`

Rows in dump: **199** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 200

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `ticket_id` | `int(10)` | NO |  |  |
| `draw_no` | `varchar(100)` | NO |  |  |
| `game_id` | `varchar(100)` | NO |  |  |
| `game_type` | `varchar(100)` | NO |  |  |
| `selected_position` | `varchar(100)` | NO |  |  |
| `number` | `varchar(100)` | NO |  |  |
| `count` | `int(100)` | NO | `1` |  |
| `amount` | `decimal(20,2)` | YES | `0.00` |  |
| `winning_amount` | `decimal(20,2)` | NO |  |  |
| `created_at` | `datetime` | NO | `current_timestamp()` |  |

#### `hold_bids`

Rows in dump: **56** · Charset: `utf8mb3` · PK: id · Next AUTO_INCREMENT: 118

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `position` | `varchar(5)` | NO |  |  |
| `count` | `int(11)` | NO |  |  |
| `subcategory_id` | `int(11)` | NO |  |  |
| `ticket_id` | `int(10)` | NO |  |  |
| `type_id` | `varchar(50)` | NO |  |  |
| `3d_id` | `int(10)` | YES | `NULL` |  |
| `4d_id` | `int(10)` | YES | `NULL` |  |
| `draw_datetime` | `datetime` | NO |  |  |
| `created_at` | `timestamp` | NO | `current_timestamp()` |  |

### Results

#### `draw_results`

Rows in dump: **34** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 40

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `game_name` | `text` | YES | `NULL` |  |
| `draw_date` | `date` | NO |  |  |
| `winning_numbers` | `varchar(255)` | NO |  |  |

#### `kubera_draw_results`

Rows in dump: **12** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 18

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `game_name` | `text` | YES | `NULL` |  |
| `draw_date` | `date` | NO | `current_timestamp()` |  |
| `winning_numbers_a` | `varchar(255)` | NO |  |  |
| `winning_numbers_b` | `varchar(255)` | NO |  |  |
| `winning_numbers_c` | `varchar(255)` | NO |  |  |
| `winning_numbers_d` | `varchar(255)` | NO |  |  |
| `winning_numbers_e` | `varchar(255)` | NO |  |  |
| `winning_numbers_f` | `varchar(255)` | NO |  |  |
| `winning_numbers_g` | `varchar(255)` | NO |  |  |
| `winning_numbers_h` | `varchar(255)` | NO |  |  |
| `winning_numbers_i` | `varchar(255)` | NO |  |  |
| `winning_numbers_j` | `varchar(255)` | NO |  |  |

### Wallet and payments

#### `transactions`

Rows in dump: **366** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 367

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `transaction_id` | `varchar(50)` | NO |  |  |
| `user_name` | `varchar(255)` | NO |  |  |
| `transaction_type` | `varchar(255)` | NO |  |  |
| `amount` | `decimal(10,2)` | NO |  |  |
| `date` | `datetime` | NO | `current_timestamp()` |  |
| `status` | `enum('Completed','Pending','Failed')` | NO |  |  |
| `created_at` | `timestamp` | NO | `current_timestamp()` |  |
| `updated_at` | `timestamp` | NO | `current_timestamp() ON UPDATE current_timestamp()` |  |

#### `recharge_request`

Rows in dump: **40** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 41

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(10)` | NO |  |  |
| `user_id` | `int(10)` | NO |  |  |
| `name` | `varchar(500)` | NO |  |  |
| `amount` | `varchar(10)` | NO |  |  |
| `account_id` | `int(11)` | NO |  |  |
| `transactionId` | `varchar(255)` | NO |  |  |
| `payment_proof` | `varchar(255)` | NO |  |  |
| `status` | `int(10)` | NO |  |  |
| `is_read` | `int(11)` | NO |  |  |
| `created_at` | `datetime` | NO | `current_timestamp()` |  |

#### `upi_details`

Rows in dump: **1** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 7

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(10)` | NO |  |  |
| `name` | `varchar(500)` | NO |  |  |
| `upi_id` | `varchar(500)` | NO |  |  |
| `time_slot` | `varchar(50)` | NO |  |  |
| `upi_qr_code` | `varchar(255)` | NO |  |  |

#### `tbl_user_financial`

Rows in dump: **6** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 7 · Other keys: key `user_id`(user_id)

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `today_withdrawal` | `decimal(10,2)` | YES | `0.00` |  |
| `created_at` | `date` | NO |  |  |

### Agent commissions

#### `agent_commision`

Rows in dump: **50** · Charset: `utf8mb3` · PK: id · Next AUTO_INCREMENT: 72

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(10)` | NO |  |  |
| `agent_id` | `int(10)` | NO |  |  |
| `lottery_id` | `int(10)` | NO |  |  |
| `1d_com` | `varchar(10)` | NO |  |  |
| `2d_com` | `varchar(10)` | NO |  |  |
| `3d_price_selection_id` | `int(10)` | NO |  |  |
| `4d_price_selection_id` | `int(10)` | NO |  |  |
| `3d_com` | `varchar(10)` | NO |  |  |
| `4d_com` | `varchar(10)` | NO |  |  |
| `1d_win_com` | `varchar(10)` | NO |  |  |
| `2d_win_com` | `varchar(10)` | NO |  |  |
| `win_amount_c_com` | `int(10)` | NO |  |  |
| `win_amount_abc_com` | `int(10)` | NO |  |  |
| `win_amount_bc_com` | `int(10)` | NO |  |  |
| `win_amount_abcd_com` | `int(10)` | NO |  |  |
| `win_amount_bcd_com` | `int(10)` | NO |  |  |
| `win_amount_cd_com` | `int(10)` | NO |  |  |
| `win_amount_d_com` | `int(10)` | NO |  |  |
| `created_at` | `date` | NO |  |  |

#### `agent_commission_kubera`

Rows in dump: **4** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 6

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `agent_id` | `int(11)` | NO |  |  |
| `category_id` | `int(11)` | NO |  |  |
| `ticket_commission` | `decimal(10,2)` | NO |  |  |
| `win_commission` | `decimal(10,2)` | NO |  |  |
| `created_at` | `datetime` | NO | `current_timestamp()` |  |

#### `agent_commission_earned`

Rows in dump: **2548** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 2600

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(20)` | NO |  |  |
| `agent_id` | `int(20)` | NO |  |  |
| `user_id` | `int(20)` | NO |  |  |
| `ticket_id` | `int(20)` | NO |  |  |
| `category` | `int(20)` | NO |  |  |
| `sub_category` | `int(20)` | NO |  |  |
| `game_type` | `varchar(50)` | NO |  |  |
| `selected_position` | `varchar(50)` | NO |  |  |
| `number` | `int(20)` | NO |  |  |
| `count` | `int(20)` | NO |  |  |
| `amount` | `decimal(10,2)` | NO |  |  |
| `3d_id` | `varchar(50)` | NO |  |  |
| `4d_id` | `varchar(50)` | NO |  |  |
| `ticket_commission` | `decimal(10,2)` | NO |  |  |
| `win_commission` | `decimal(10,2)` | NO |  |  |
| `date` | `date` | NO |  |  |

#### `commission_earned`

Rows in dump: **8** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 15

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `agent_id` | `int(11)` | NO |  |  |
| `total_sales` | `decimal(10,2)` | NO | `0.00` |  |
| `commission_earned` | `decimal(10,2)` | NO | `0.00` |  |
| `commission_rate` | `decimal(5,2)` | NO | `0.00` |  |

#### `agent_payouts`

Rows in dump: **7** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 8

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `agent_id` | `int(11)` | NO |  |  |
| `date` | `date` | NO |  |  |
| `time` | `time` | NO |  |  |
| `payout_amount` | `decimal(10,2)` | NO |  |  |
| `created_at` | `datetime` | NO | `current_timestamp()` |  |

### Engagement and support

#### `banners`

Rows in dump: **4** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 7

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `title` | `varchar(100)` | NO |  |  |
| `image` | `varchar(200)` | NO |  |  |
| `description` | `text` | NO |  |  |
| `start_date` | `date` | NO |  |  |
| `end_date` | `date` | NO |  |  |
| `status` | `varchar(30)` | NO |  |  |
| `created_at` | `datetime` | NO | `current_timestamp()` |  |
| `updated_at` | `datetime` | NO | `current_timestamp()` |  |

#### `notifications`

Rows in dump: **11** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 24

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `varchar(255)` | NO |  |  |
| `title` | `varchar(500)` | NO |  |  |
| `message` | `text` | NO |  |  |
| `read_status` | `int(10)` | NO |  | 0-not read,1- read |
| `sent_date` | `datetime` | YES | `current_timestamp()` |  |

#### `alerts`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `alert_type` | `varchar(255)` | NO |  |  |
| `message` | `text` | NO |  |  |
| `date` | `date` | NO |  |  |

#### `support_requests`

Rows in dump: **5** · Charset: `utf8mb4` · PK: id · Next AUTO_INCREMENT: 6 · Other keys: key `user_id`(user_id)

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `message` | `text` | NO |  |  |
| `created_at` | `timestamp` | NO | `current_timestamp()` |  |
| `is_read` | `varchar(30)` | NO | `'0'` |  |

#### `contact_messages`

Rows in dump: **164** · Charset: `latin1` · PK: id · Next AUTO_INCREMENT: 165

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(10)` | NO |  |  |
| `email` | `varchar(500)` | NO |  |  |
| `subject` | `longtext` | NO |  |  |
| `message` | `longtext` | NO |  |  |
| `name` | `varchar(255)` | NO |  |  |
| `created_at` | `date` | NO |  |  |

#### `disputes`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `booking_id` | `varchar(255)` | NO |  |  |
| `customer_email` | `varchar(255)` | NO |  |  |
| `issue` | `text` | NO |  |  |
| `reported_date` | `date` | NO |  |  |
| `admin_response` | `text` | YES | `NULL` |  |
| `resolution_status` | `enum('Pending','Resolved')` | NO |  |  |

### Legacy / unused tables

Present in the schema but empty and not used by the live API. Kept untouched.

#### `agent_levels`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump · Other keys: key `user_id`(user_id)

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `level` | `varchar(50)` | NO |  |  |
| `teamMembers` | `int(11)` | NO |  |  |
| `teamRecharge` | `decimal(10,2)` | NO |  |  |
| `teamBetting` | `decimal(10,2)` | NO |  |  |

#### `commission_levels`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump · Other keys: key `user_id`(user_id)

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `level` | `int(11)` | NO |  |  |
| `tire_1` | `decimal(5,2)` | NO |  |  |
| `tire_2` | `decimal(5,2)` | NO |  |  |
| `tire_3` | `decimal(5,2)` | NO |  |  |
| `tire_4` | `decimal(5,2)` | NO |  |  |

#### `dealer_details`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump · Other keys: key `user_id`(user_id)

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `level` | `int(11)` | NO |  |  |
| `teamMembers` | `int(11)` | NO |  |  |
| `teamRecharge` | `decimal(10,2)` | NO |  |  |
| `teamBetting` | `decimal(12,2)` | NO |  |  |
| `commission` | `decimal(5,2)` | NO |  |  |

#### `digits`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `title` | `varchar(255)` | NO |  |  |
| `time` | `time` | NO |  |  |
| `price` | `varchar(50)` | NO |  |  |
| `pricePerTicket` | `varchar(50)` | NO |  |  |
| `bannerImage` | `varchar(255)` | NO |  |  |

#### `digits_game_result_history`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `title` | `varchar(255)` | NO |  |  |
| `time` | `time` | NO |  |  |
| `imageId` | `varchar(255)` | NO |  |  |
| `firstPriceNo` | `varchar(100)` | NO |  |  |

#### `digit_game`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `title` | `varchar(255)` | NO |  |  |
| `time` | `time` | NO |  |  |
| `imageId` | `varchar(255)` | NO |  |  |
| `ticketRateSingleDigit` | `decimal(10,2)` | NO |  |  |
| `ticketRatedoubleDigit` | `decimal(10,2)` | NO |  |  |
| `ticketRateTripleDigit` | `decimal(10,2)` | NO |  |  |
| `prizeAmountSingleDigit` | `decimal(10,2)` | NO |  |  |
| `prizeAmountDoubleDigit` | `decimal(10,2)` | NO |  |  |
| `prizeAmountTripleDigit` | `decimal(10,2)` | NO |  |  |

#### `lotteryticket_purchase`

Rows in dump: **0** · Charset: `latin1` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `ticket_number` | `varchar(30)` | NO |  |  |
| `purchase_date` | `date` | NO |  |  |
| `count` | `varchar(30)` | NO |  |  |
| `amount` | `varchar(50)` | NO |  |  |

#### `lottery_games`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `game_name` | `varchar(255)` | NO |  |  |
| `ticket_price` | `decimal(10,2)` | NO |  |  |
| `prizes` | `text` | NO |  |  |
| `draw_date_time` | `datetime` | NO |  |  |
| `game_rules` | `text` | NO |  |  |
| `created_at` | `timestamp` | NO | `current_timestamp()` |  |
| `starttime` | `datetime` | YES | `NULL` |  |
| `endtime` | `datetime` | YES | `NULL` |  |
| `type` | `varchar(100)` | NO |  |  |
| `ticket_count` | `int(11)` | NO |  |  |

#### `lottery_games_list`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `game_name` | `varchar(255)` | NO |  |  |
| `ticket_price` | `decimal(10,2)` | NO |  |  |
| `draw_date` | `date` | NO |  |  |
| `draw_time` | `time` | NO |  |  |
| `status` | `enum('Ongoing','Completed','Upcoming')` | NO | `'Upcoming'` |  |

#### `lottery_results`

Rows in dump: **0** · Charset: `latin1` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `category` | `varchar(90)` | NO |  |  |
| `sub_category` | `varchar(90)` | NO |  |  |
| `datetime` | `datetime` | NO |  |  |
| `lottery_number` | `varchar(40)` | NO |  |  |

#### `payouts`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `winner_name` | `varchar(255)` | NO |  |  |
| `prize_amount` | `decimal(10,2)` | NO |  |  |
| `game_name` | `varchar(255)` | NO |  |  |
| `payout_status` | `enum('Paid','Pending')` | NO | `'Pending'` |  |

#### `prizes`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `winner_name` | `varchar(255)` | NO |  |  |
| `game_name` | `varchar(255)` | NO |  |  |
| `winning_numbers` | `varchar(255)` | NO |  |  |
| `prize_amount` | `decimal(15,2)` | NO |  |  |
| `date` | `date` | NO |  |  |

#### `prize_distribution`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `game_name` | `varchar(255)` | NO |  |  |
| `winning_numbers` | `varchar(255)` | NO |  |  |
| `winner_name` | `varchar(255)` | NO |  |  |
| `prize_amount` | `decimal(10,2)` | NO |  |  |
| `distribution_type` | `enum('Fixed` | NO |  |  |

#### `sales_history`

Rows in dump: **0** · Charset: `utf8mb4` · PK: **none**

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `agent_id` | `int(11)` | NO |  |  |
| `sale_date` | `datetime` | NO |  |  |
| `amount` | `decimal(10,2)` | NO |  |  |
| `ticket_number` | `varchar(50)` | NO |  |  |
| `sale_type` | `enum('lottery','bonus')` | NO |  |  |
| `status` | `enum('pending','completed','cancelled')` | YES | `'pending'` |  |

#### `state_lottery`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `title` | `varchar(255)` | NO |  |  |
| `time` | `time` | NO |  |  |
| `price` | `varchar(100)` | NO |  |  |
| `bannerImage` | `varchar(255)` | NO |  |  |

#### `state_lottery_game`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `title` | `varchar(255)` | NO |  |  |
| `drawnNo` | `varchar(255)` | NO |  |  |
| `time` | `time` | NO |  |  |
| `winAmount` | `varchar(100)` | NO |  |  |
| `firstPrizeNo` | `varchar(255)` | NO |  |  |
| `secondPrizeNo` | `varchar(255)` | NO |  |  |
| `ticketRate` | `varchar(100)` | NO |  |  |

#### `state_lottery_result_history`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `title` | `varchar(255)` | NO |  |  |
| `time` | `time` | NO |  |  |
| `imageId` | `varchar(255)` | NO |  |  |
| `firstPriceNo` | `varchar(255)` | NO |  |  |
| `secondPriceNo` | `varchar(255)` | NO |  |  |

#### `suppliers`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `supplier_name` | `varchar(255)` | NO |  |  |
| `supplier_contact` | `varchar(255)` | NO |  |  |
| `supplier_email` | `varchar(255)` | NO |  |  |
| `supplier_address` | `text` | YES | `NULL` |  |
| `phone_number` | `varchar(20)` | YES | `NULL` |  |
| `status` | `enum('active','inactive')` | YES | `'active'` |  |
| `created_at` | `timestamp` | NO | `current_timestamp()` |  |

#### `support`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `name` | `varchar(80)` | NO |  |  |
| `message` | `text` | NO |  |  |

#### `user_commissions`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump · Other keys: key `user_id`(user_id), constraint `user_commissions_ibfk_1`(user_id)

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `title` | `varchar(255)` | NO |  |  |
| `bonusAmount` | `decimal(10,2)` | NO |  |  |
| `invitesNo` | `int(11)` | NO |  |  |
| `rechargeAmount` | `decimal(10,2)` | NO |  |  |
| `progressInvites` | `int(11)` | NO |  |  |

#### `user_financials`

Rows in dump: **0** · Charset: `utf8mb4` · PK: user_id · AUTO_INCREMENT: not set in dump · Other keys: constraint `user_financials_ibfk_1`(user_id)

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `user_id` | `int(11)` | NO |  |  |
| `profile_image` | `varchar(255)` | NO |  |  |
| `balance` | `decimal(10,2)` | NO |  |  |
| `total_withdrawal` | `decimal(10,2)` | NO |  |  |
| `today_withdrawal` | `decimal(10,2)` | NO |  |  |

#### `user_history`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump · Other keys: key `user_id`(user_id), constraint `user_history_ibfk_1`(user_id)

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `user_id` | `int(11)` | NO |  |  |
| `date` | `date` | NO |  |  |
| `drawnNo` | `varchar(255)` | NO |  |  |
| `WinningAmount` | `decimal(10,2)` | NO |  |  |

#### `user_lotteries`

Rows in dump: **0** · Charset: `utf8mb4` · PK: id · AUTO_INCREMENT: not set in dump

| Column | Type | Null | Default | Comment |
|---|---|---|---|---|
| `id` | `int(11)` | NO |  |  |
| `title` | `varchar(255)` | NO |  |  |
| `drawnNo` | `varchar(255)` | NO |  |  |
| `drawnTime` | `datetime` | NO |  |  |
| `balance` | `decimal(10,2)` | NO |  |  |
| `payment` | `decimal(10,2)` | NO |  |  |
| `result` | `varchar(255)` | NO |  |  |
