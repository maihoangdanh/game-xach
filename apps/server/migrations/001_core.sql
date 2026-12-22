CREATE TABLE users (
  id uuid PRIMARY KEY, username text NOT NULL, username_normalized text NOT NULL UNIQUE,
  display_name text NOT NULL, password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'USER' CHECK (role IN ('USER','ADMIN')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE accounts (
  user_id uuid PRIMARY KEY REFERENCES users(id), balance bigint NOT NULL DEFAULT 0,
  version bigint NOT NULL DEFAULT 0
);
CREATE TABLE sessions (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX one_unrevoked_session ON sessions(user_id) WHERE revoked_at IS NULL;
CREATE TABLE auth_limits (
  key_hash text PRIMARY KEY, attempts integer NOT NULL, window_start timestamptz NOT NULL
);
CREATE TABLE periods (
  id uuid PRIMARY KEY, status text NOT NULL CHECK(status IN ('OPEN','CLOSED')),
  opened_at timestamptz NOT NULL DEFAULT clock_timestamp(), closed_at timestamptz,
  ledger_version bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX one_open_period ON periods((true)) WHERE status='OPEN';
CREATE TABLE rounds (
  id text PRIMARY KEY, period_id uuid NOT NULL REFERENCES periods(id),
  rule_version text NOT NULL, dealer_user_id uuid NOT NULL REFERENCES users(id),
  phase text NOT NULL CHECK(phase IN ('PLAYER_TURNS','DEALER_TURN','COMPLETED','ABORTED')),
  version integer NOT NULL CHECK(version > 0), state_private jsonb NOT NULL,
  started_at timestamptz NOT NULL, ended_at timestamptz, abort_reason text
);
CREATE UNIQUE INDEX one_active_round ON rounds((true)) WHERE phase IN ('PLAYER_TURNS','DEALER_TURN');
CREATE TABLE game_table (
  id integer PRIMARY KEY CHECK(id=1), state text NOT NULL CHECK(state IN ('IDLE','PLAYING','RECOVERING')),
  version bigint NOT NULL DEFAULT 0, dealer_user_id uuid REFERENCES users(id),
  active_round_id text REFERENCES rounds(id), current_period_id uuid NOT NULL REFERENCES periods(id),
  CHECK ((state='IDLE' AND active_round_id IS NULL) OR (state<>'IDLE' AND active_round_id IS NOT NULL))
);
CREATE TABLE round_participants (
  round_id text NOT NULL REFERENCES rounds(id), user_id uuid NOT NULL REFERENCES users(id),
  seat integer NOT NULL CHECK(seat BETWEEN 0 AND 7), role text NOT NULL CHECK(role IN ('DEALER','PLAYER')),
  wager integer, name_snapshot jsonb NOT NULL,
  PRIMARY KEY(round_id,user_id), UNIQUE(round_id,seat),
  CHECK ((role='DEALER' AND wager IS NULL) OR (role='PLAYER' AND wager BETWEEN 1 AND 10 AND wager IS NOT NULL))
);
CREATE UNIQUE INDEX one_dealer_per_round ON round_participants(round_id) WHERE role='DEALER';
CREATE TABLE turns (
  id text PRIMARY KEY, round_id text NOT NULL REFERENCES rounds(id), user_id uuid NOT NULL REFERENCES users(id),
  opened_at timestamptz NOT NULL, deadline_at timestamptz NOT NULL, closed_at timestamptz
);
CREATE TABLE round_actions (
  round_id text NOT NULL REFERENCES rounds(id), sequence integer NOT NULL,
  command_id text, kind text NOT NULL, source text NOT NULL, private_payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL, PRIMARY KEY(round_id,sequence)
);
CREATE TABLE round_results (
  id uuid PRIMARY KEY, round_id text NOT NULL REFERENCES rounds(id),
  player_user_id uuid NOT NULL, dealer_user_id uuid NOT NULL,
  wager integer NOT NULL CHECK(wager BETWEEN 1 AND 10),
  outcome text NOT NULL CHECK(outcome IN ('WIN','LOSS','PUSH')),
  reason_code text NOT NULL, private_snapshot jsonb NOT NULL, settled_at timestamptz NOT NULL,
  UNIQUE(round_id,player_user_id),
  FOREIGN KEY(round_id,player_user_id) REFERENCES round_participants(round_id,user_id),
  FOREIGN KEY(round_id,dealer_user_id) REFERENCES round_participants(round_id,user_id),
  CHECK(player_user_id<>dealer_user_id)
);
CREATE TABLE ledger_transactions (
  id uuid PRIMARY KEY, period_id uuid NOT NULL REFERENCES periods(id),
  kind text NOT NULL CHECK(kind IN ('ROUND_RESULT','ROUND_REVERSAL')),
  round_result_id uuid UNIQUE REFERENCES round_results(id),
  reverses_transaction_id uuid UNIQUE REFERENCES ledger_transactions(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind='ROUND_RESULT' AND round_result_id IS NOT NULL AND reverses_transaction_id IS NULL)
    OR (kind='ROUND_REVERSAL' AND round_result_id IS NULL AND reverses_transaction_id IS NOT NULL))
);
CREATE TABLE ledger_entries (
  id uuid PRIMARY KEY, transaction_id uuid NOT NULL REFERENCES ledger_transactions(id),
  user_id uuid NOT NULL REFERENCES accounts(user_id), delta bigint NOT NULL CHECK(delta<>0),
  balance_after bigint NOT NULL, UNIQUE(transaction_id,user_id)
);
CREATE INDEX ledger_entries_user ON ledger_entries(user_id);
CREATE TABLE command_receipts (
  actor_key text NOT NULL, command_id text NOT NULL, payload_hash text NOT NULL,
  response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(actor_key,command_id)
);
CREATE TABLE outbox_events (
  id uuid PRIMARY KEY, aggregate_id text NOT NULL, version integer NOT NULL,
  type text NOT NULL, private_payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), published_at timestamptz,
  UNIQUE(aggregate_id,version,type)
);

-- Immutable audit records: corrections must append compensating transactions.
CREATE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'AUDIT_IMMUTABLE' USING ERRCODE='23514'; END $$;
CREATE TRIGGER immutable_entries BEFORE UPDATE OR DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
CREATE TRIGGER immutable_transactions BEFORE UPDATE OR DELETE ON ledger_transactions FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
CREATE TRIGGER immutable_results BEFORE UPDATE OR DELETE ON round_results FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
CREATE TRIGGER immutable_actions BEFORE UPDATE OR DELETE ON round_actions FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

-- Deferred checks see the complete transaction, not its intermediate inserts.
CREATE FUNCTION check_ledger_transaction() RETURNS trigger LANGUAGE plpgsql AS $$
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
      OR EXISTS (SELECT 1 FROM ledger_entries e LEFT JOIN ledger_entries old
        ON old.transaction_id=tx.reverses_transaction_id AND old.user_id=e.user_id
        WHERE e.transaction_id=tid AND (old.id IS NULL OR e.delta<>-old.delta))
    THEN RAISE EXCEPTION 'INVALID_REVERSAL' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER check_transaction_balance AFTER INSERT ON ledger_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_ledger_transaction();
CREATE CONSTRAINT TRIGGER check_entry_balance AFTER INSERT ON ledger_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_ledger_transaction();
CREATE FUNCTION check_account_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actual bigint; expected numeric;
BEGIN
  SELECT balance INTO actual FROM accounts WHERE user_id=NEW.user_id;
  SELECT coalesce(sum(delta),0) INTO expected FROM ledger_entries WHERE user_id=NEW.user_id;
  IF actual<>expected THEN RAISE EXCEPTION 'BALANCE_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER check_account_sum AFTER INSERT OR UPDATE ON accounts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_account_balance();
CREATE CONSTRAINT TRIGGER check_entry_account AFTER INSERT ON ledger_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_account_balance();
