-- =============================================================================
-- OPTIONAL performance indexes (plan PERF-11)  —  NOT APPLIED. NEEDS WRITTEN APPROVAL.
--
-- Adds secondary indexes only: no row, column or table is changed, the PHP code
-- keeps working unchanged. Every table today has only its PRIMARY KEY, so each
-- lookup below reads the whole table (see docs/INDEXES.md for the EXPLAIN output).
--
-- Target: MariaDB 11.x (production). Online: the table stays readable and
-- writable while the index is built (ALGORITHM=INPLACE, LOCK=NONE).
-- Run in a quiet hour, after a backup, one statement at a time:
--     mariadb -u <admin> -p <database> < sql/optional/perf-indexes.sql
-- Undo: sql/optional/perf-indexes-rollback.sql
-- (MySQL 8 has no "IF NOT EXISTS" for indexes: remove those two words there.)
-- =============================================================================

-- Tickets: settlement, bidding report, holds (by draw) and "my tickets" (by customer)
ALTER TABLE digits_prizeselection ADD INDEX IF NOT EXISTS idx_dp_ticket (ticket_id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE digits_prizeselection ADD INDEX IF NOT EXISTS idx_dp_user_ticket (user_id, ticket_id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE kubera_prizeselection ADD INDEX IF NOT EXISTS idx_kp_game (game_id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE kubera_prizeselection ADD INDEX IF NOT EXISTS idx_kp_user (user_id), ALGORITHM=INPLACE, LOCK=NONE;

-- Draw lists (catalogue, admin) and results by draw
ALTER TABLE lotterygames ADD INDEX IF NOT EXISTS idx_lg_sub_date (sub_category, draw_date), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE kubera_lotterygames ADD INDEX IF NOT EXISTS idx_klg_date_sub (draw_date, sub_category), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE draw_results ADD INDEX IF NOT EXISTS idx_dr_game (game_name(20)), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE kubera_draw_results ADD INDEX IF NOT EXISTS idx_kdr_game (game_name(20)), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE hold_bids ADD INDEX IF NOT EXISTS idx_hb_ticket (ticket_id), ALGORITHM=INPLACE, LOCK=NONE;

-- Wallet: customer ledger, pending withdrawal check, dashboard sums, deposits
ALTER TABLE transactions ADD INDEX IF NOT EXISTS idx_tx_user_type_status (user_name, transaction_type, status), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE transactions ADD INDEX IF NOT EXISTS idx_tx_type_date (transaction_type, date), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE recharge_request ADD INDEX IF NOT EXISTS idx_rr_txn (transactionId), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE recharge_request ADD INDEX IF NOT EXISTS idx_rr_user_status (user_id, status), ALGORITHM=INPLACE, LOCK=NONE;

-- Customers: login by mobile (every OTP request), agent's customers; unread notifications (every app start)
ALTER TABLE users ADD INDEX IF NOT EXISTS idx_users_mobile (mobileNo), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE users ADD INDEX IF NOT EXISTS idx_users_agent (agent_id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE notifications ADD INDEX IF NOT EXISTS idx_notif_user_read (user_id, read_status), ALGORITHM=INPLACE, LOCK=NONE;

-- Agents: commission rows (purchase and settlement), commission report, running totals
ALTER TABLE agent_commission_earned ADD INDEX IF NOT EXISTS idx_ace_agent_ticket (agent_id, ticket_id), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE agent_commission_earned ADD INDEX IF NOT EXISTS idx_ace_agent_date (agent_id, date), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE commission_earned ADD INDEX IF NOT EXISTS idx_ce_agent (agent_id), ALGORITHM=INPLACE, LOCK=NONE;
