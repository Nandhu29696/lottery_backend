-- Removes the optional PERF-11 indexes (sql/optional/perf-indexes.sql). No data is touched.
ALTER TABLE digits_prizeselection DROP INDEX IF EXISTS idx_dp_ticket, DROP INDEX IF EXISTS idx_dp_user_ticket;
ALTER TABLE kubera_prizeselection DROP INDEX IF EXISTS idx_kp_game, DROP INDEX IF EXISTS idx_kp_user;
ALTER TABLE lotterygames DROP INDEX IF EXISTS idx_lg_sub_date;
ALTER TABLE kubera_lotterygames DROP INDEX IF EXISTS idx_klg_date_sub;
ALTER TABLE draw_results DROP INDEX IF EXISTS idx_dr_game;
ALTER TABLE kubera_draw_results DROP INDEX IF EXISTS idx_kdr_game;
ALTER TABLE hold_bids DROP INDEX IF EXISTS idx_hb_ticket;
ALTER TABLE transactions DROP INDEX IF EXISTS idx_tx_user_type_status, DROP INDEX IF EXISTS idx_tx_type_date;
ALTER TABLE recharge_request DROP INDEX IF EXISTS idx_rr_txn, DROP INDEX IF EXISTS idx_rr_user_status;
ALTER TABLE users DROP INDEX IF EXISTS idx_users_mobile, DROP INDEX IF EXISTS idx_users_agent;
ALTER TABLE notifications DROP INDEX IF EXISTS idx_notif_user_read;
ALTER TABLE agent_commission_earned DROP INDEX IF EXISTS idx_ace_agent_ticket, DROP INDEX IF EXISTS idx_ace_agent_date;
ALTER TABLE commission_earned DROP INDEX IF EXISTS idx_ce_agent;
