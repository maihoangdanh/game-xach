-- A settled win/loss must have its matching posting in the same commit.
CREATE FUNCTION check_result_posting() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rid uuid; result_row round_results%ROWTYPE; posting_count integer; round_period uuid; round_dealer uuid;
BEGIN
  IF TG_TABLE_NAME='round_results' THEN rid:=NEW.id; ELSE rid:=NEW.round_result_id; END IF;
  IF rid IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO result_row FROM round_results WHERE id=rid;
  SELECT period_id,dealer_user_id INTO round_period,round_dealer FROM rounds WHERE id=result_row.round_id;
  SELECT count(*) INTO posting_count FROM ledger_transactions WHERE round_result_id=rid;
  IF (result_row.outcome='PUSH' AND posting_count<>0)
    OR (result_row.outcome<>'PUSH' AND posting_count<>1)
    OR result_row.dealer_user_id<>round_dealer
    OR EXISTS(SELECT 1 FROM ledger_transactions WHERE round_result_id=rid AND period_id<>round_period)
  THEN RAISE EXCEPTION 'RESULT_POSTING_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER result_requires_posting AFTER INSERT ON round_results DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_result_posting();
CREATE CONSTRAINT TRIGGER posting_matches_result AFTER INSERT ON ledger_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_result_posting();
