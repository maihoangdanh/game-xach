\set ON_ERROR_STOP on
BEGIN READ ONLY;

SELECT state, active_round_id, current_period_id, version FROM game_table WHERE id=1;
SELECT count(*) AS open_periods FROM periods WHERE status='OPEN';
SELECT count(*) AS pending_outbox_events, min(created_at) AS oldest_pending
FROM outbox_events WHERE published_at IS NULL;
SELECT coalesce(sum(balance),0) AS total_balance FROM accounts;

SELECT count(*) AS accounts_with_ledger_mismatch
FROM accounts a
LEFT JOIN (
  SELECT user_id,sum(delta) AS total FROM ledger_entries GROUP BY user_id
) e ON e.user_id=a.user_id
WHERE a.balance<>coalesce(e.total,0);

SELECT count(*) AS completed_rounds FROM rounds WHERE phase='COMPLETED';
SELECT count(*) AS closed_periods FROM settlements;
SELECT count(*) AS unbalanced_transactions
FROM (
  SELECT transaction_id FROM ledger_entries GROUP BY transaction_id HAVING sum(delta)<>0
) totals;
COMMIT;
