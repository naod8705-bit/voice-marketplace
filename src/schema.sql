-- Voice Attention Marketplace - MVP schema
-- All money in this MVP is SIMULATED (Voice Credits only). No real payment
-- rails are wired up yet. See README.md before going live with real money.

CREATE TABLE IF NOT EXISTS creators (
  id              SERIAL PRIMARY KEY,
  slug            VARCHAR(40) UNIQUE NOT NULL,      -- platform.com/slug
  display_name    VARCHAR(80) NOT NULL,
  email           VARCHAR(255) UNIQUE NOT NULL,
  password_hash   VARCHAR(255) NOT NULL,
  balance_credits INTEGER NOT NULL DEFAULT 0,       -- simulated earnings balance
  auto_play       BOOLEAN NOT NULL DEFAULT FALSE,
  is_live         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Anonymous-friendly viewer wallet, keyed by a device id stored in the
-- viewer's browser (localStorage). No login required for the MVP.
CREATE TABLE IF NOT EXISTS viewer_wallets (
  device_id       UUID PRIMARY KEY,
  display_name    VARCHAR(60),
  balance_credits INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS voice_messages (
  id              SERIAL PRIMARY KEY,
  creator_id      INTEGER NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  device_id       UUID NOT NULL REFERENCES viewer_wallets(device_id),
  viewer_name     VARCHAR(60) NOT NULL,
  audio_path      VARCHAR(255) NOT NULL,
  duration_seconds NUMERIC(4,1) NOT NULL,
  bid_credits     INTEGER NOT NULL,
  status          VARCHAR(20) NOT NULL DEFAULT 'pending', -- pending | played | skipped | blocked
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  played_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_voice_queue
  ON voice_messages (creator_id, status, bid_credits DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS blocked_viewers (
  creator_id  INTEGER NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  device_id   UUID NOT NULL REFERENCES viewer_wallets(device_id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (creator_id, device_id)
);

-- Simple ledger for every credit movement so balances are always auditable.
CREATE TABLE IF NOT EXISTS transactions (
  id            SERIAL PRIMARY KEY,
  actor_type    VARCHAR(10) NOT NULL,   -- 'viewer' | 'creator' | 'platform'
  actor_id      VARCHAR(60) NOT NULL,   -- device_id or creator id, as text
  type          VARCHAR(20) NOT NULL,   -- purchase | hold | release | refund | earn | fee
  amount_credits INTEGER NOT NULL,
  reference     VARCHAR(60),            -- e.g. voice_message id
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
