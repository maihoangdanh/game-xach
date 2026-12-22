ALTER TABLE game_table ADD COLUMN roster_version bigint NOT NULL DEFAULT 0;
ALTER TABLE game_table ADD COLUMN last_round_id text REFERENCES rounds(id);
ALTER TABLE outbox_events ALTER COLUMN version TYPE bigint;
CREATE TABLE live_connections (
  user_id uuid PRIMARY KEY REFERENCES users(id), session_id uuid NOT NULL REFERENCES sessions(id),
  connection_id text NOT NULL UNIQUE, lease_until timestamptz NOT NULL
);
CREATE TABLE seats (
  user_id uuid PRIMARY KEY REFERENCES users(id), seat_index integer NOT NULL UNIQUE CHECK(seat_index BETWEEN 0 AND 7),
  wager integer CHECK(wager BETWEEN 1 AND 10), ready boolean NOT NULL DEFAULT false,
  leave_after_round boolean NOT NULL DEFAULT false,
  CHECK (NOT ready OR wager IS NOT NULL)
);
CREATE TABLE dealer_transfers (
  id uuid PRIMARY KEY, from_user_id uuid NOT NULL REFERENCES users(id), to_user_id uuid NOT NULL REFERENCES users(id),
  roster_version bigint NOT NULL, status text NOT NULL CHECK(status IN ('REQUESTED','APPROVED','ACCEPTED','CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), CHECK(from_user_id<>to_user_id)
);
CREATE UNIQUE INDEX one_pending_dealer_request_per_user ON dealer_transfers(to_user_id) WHERE status IN ('REQUESTED','APPROVED');
