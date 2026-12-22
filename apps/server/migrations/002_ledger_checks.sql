-- OLD is a PL/pgSQL trigger record. Use a distinct SQL alias for the original posting.
CREATE OR REPLACE FUNCTION check_ledger_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE tid uuid; entry_count integer; net numeric; tx ledger_transactions%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME='ledger_transactions' THEN tid:=NEW.id; ELSE tid:=NEW.transaction_id; END IF;
  SELECT * INTO tx FROM ledger_transactions WHERE id=tid;
  SELECT count(*),coalesce(sum(delta),0) INTO entry_count,net FROM ledger_entries WHERE transaction_id=tid;
  IF entry_count<>2 OR net<>0 THEN RAISE EXCEPTION 'LEDGER_IMBALANCE' USING ERRCODE='23514'; END IF;
  IF tx.kind='ROUND_RESULT' THEN
    IF EXISTS (
      SELECT 1 FROM ledger_entries e JOIN round_results r ON r.id=tx.round_result_id
      WHERE e.transaction_id=tid AND (r.outcome='PUSH' OR
        NOT ((e.user_id=r.player_user_id AND e.delta=CASE WHEN r.outcome='WIN' THEN r.wager ELSE -r.wager END)
          OR (e.user_id=r.dealer_user_id AND e.delta=CASE WHEN r.outcome='WIN' THEN -r.wager ELSE r.wager END)))
    ) THEN RAISE EXCEPTION 'RESULT_LEDGER_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM ledger_transactions WHERE id=tx.reverses_transaction_id AND kind='ROUND_RESULT' AND period_id=tx.period_id)
      OR EXISTS (SELECT 1 FROM ledger_entries e LEFT JOIN ledger_entries prior_entry
        ON prior_entry.transaction_id=tx.reverses_transaction_id AND prior_entry.user_id=e.user_id
        WHERE e.transaction_id=tid AND (prior_entry.id IS NULL OR e.delta<>-prior_entry.delta))
    THEN RAISE EXCEPTION 'INVALID_REVERSAL' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION check_balance_after() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actual bigint; expected numeric;
BEGIN
  SELECT balance INTO actual FROM accounts WHERE user_id=NEW.user_id;
  SELECT coalesce(sum(delta),0)+NEW.delta INTO expected FROM ledger_entries WHERE user_id=NEW.user_id;
  IF actual<>NEW.balance_after OR expected<>NEW.balance_after THEN
    RAISE EXCEPTION 'BALANCE_AFTER_MISMATCH' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_posting_balance BEFORE INSERT ON ledger_entries FOR EACH ROW EXECUTE FUNCTION check_balance_after();
