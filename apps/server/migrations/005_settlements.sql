CREATE TABLE settlement_previews (
  id uuid PRIMARY KEY, admin_user_id uuid NOT NULL REFERENCES users(id),
  period_id uuid NOT NULL REFERENCES periods(id), ledger_version bigint NOT NULL,
  table_version bigint NOT NULL, snapshot jsonb NOT NULL, created_at timestamptz NOT NULL
);
CREATE TABLE settlements (
  id uuid PRIMARY KEY, period_id uuid NOT NULL UNIQUE REFERENCES periods(id),
  admin_user_id uuid NOT NULL REFERENCES users(id), command_id text NOT NULL,
  closed_at timestamptz NOT NULL, local_date date NOT NULL,
  daily_sequence integer NOT NULL CHECK (daily_sequence > 0), snapshot jsonb NOT NULL,
  UNIQUE(local_date,daily_sequence)
);
CREATE TABLE settlement_lines (
  settlement_id uuid NOT NULL REFERENCES settlements(id), user_id uuid NOT NULL REFERENCES users(id),
  username_snapshot text NOT NULL, display_name_snapshot text NOT NULL, net_before_reset bigint NOT NULL,
  gross_wins numeric NOT NULL CHECK (gross_wins >= 0), gross_losses numeric NOT NULL CHECK (gross_losses >= 0),
  completed_round_count integer NOT NULL CHECK (completed_round_count >= 0),
  PRIMARY KEY(settlement_id,user_id), CHECK (gross_wins-gross_losses=net_before_reset)
);
CREATE INDEX settlement_lines_user ON settlement_lines(user_id,settlement_id);
CREATE TABLE settlement_transfers (
  settlement_id uuid NOT NULL REFERENCES settlements(id), sequence integer NOT NULL CHECK(sequence > 0),
  payer_user_id uuid NOT NULL, receiver_user_id uuid NOT NULL, amount numeric NOT NULL CHECK(amount > 0),
  PRIMARY KEY(settlement_id,sequence), CHECK(payer_user_id<>receiver_user_id),
  FOREIGN KEY(settlement_id,payer_user_id) REFERENCES settlement_lines(settlement_id,user_id),
  FOREIGN KEY(settlement_id,receiver_user_id) REFERENCES settlement_lines(settlement_id,user_id)
);
CREATE TRIGGER immutable_settlements BEFORE UPDATE OR DELETE ON settlements FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
CREATE TRIGGER immutable_settlement_lines BEFORE UPDATE OR DELETE ON settlement_lines FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
CREATE TRIGGER immutable_settlement_transfers BEFORE UPDATE OR DELETE ON settlement_transfers FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

ALTER TABLE ledger_transactions DROP CONSTRAINT ledger_transactions_kind_check, DROP CONSTRAINT ledger_transactions_check;
ALTER TABLE ledger_transactions ADD COLUMN settlement_id uuid UNIQUE REFERENCES settlements(id),
  ADD CONSTRAINT ledger_transaction_kind_refs CHECK (
    (kind='ROUND_RESULT' AND round_result_id IS NOT NULL AND reverses_transaction_id IS NULL AND settlement_id IS NULL)
    OR (kind='ROUND_REVERSAL' AND round_result_id IS NULL AND reverses_transaction_id IS NOT NULL AND settlement_id IS NULL)
    OR (kind='PERIOD_CLOSE' AND round_result_id IS NULL AND reverses_transaction_id IS NULL AND settlement_id IS NOT NULL)
  );

CREATE OR REPLACE FUNCTION check_ledger_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE tid uuid; entry_count integer; net numeric; tx ledger_transactions%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME='ledger_transactions' THEN tid:=NEW.id; ELSE tid:=NEW.transaction_id; END IF;
  SELECT * INTO tx FROM ledger_transactions WHERE id=tid;
  SELECT count(*),coalesce(sum(delta),0) INTO entry_count,net FROM ledger_entries WHERE transaction_id=tid;
  IF tx.kind='PERIOD_CLOSE' THEN
    IF net<>0 OR NOT EXISTS (SELECT 1 FROM settlements WHERE id=tx.settlement_id AND period_id=tx.period_id)
      OR entry_count<>(SELECT count(*) FROM settlement_lines WHERE settlement_id=tx.settlement_id AND net_before_reset<>0)
      OR EXISTS (
        SELECT 1 FROM ledger_entries e LEFT JOIN settlement_lines l
          ON l.settlement_id=tx.settlement_id AND l.user_id=e.user_id
        WHERE e.transaction_id=tid AND (l.user_id IS NULL OR e.delta::numeric <> -l.net_before_reset::numeric OR e.balance_after<>0)
      )
    THEN RAISE EXCEPTION 'PERIOD_CLOSE_LEDGER_MISMATCH' USING ERRCODE='23514'; END IF;
    RETURN NULL;
  END IF;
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
