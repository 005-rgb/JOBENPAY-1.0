ALTER TABLE transaction_intents
  ADD COLUMN IF NOT EXISTS created_by_user_id UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS created_by_agent_id UUID REFERENCES agents(id);

ALTER TABLE transaction_intents
  ADD CONSTRAINT chk_transaction_intent_single_creator
  CHECK (created_by_user_id IS NULL OR created_by_agent_id IS NULL);

CREATE INDEX IF NOT EXISTS idx_transaction_intents_creator_user
  ON transaction_intents (org_id, created_by_user_id)
  WHERE created_by_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transaction_intents_creator_agent
  ON transaction_intents (org_id, created_by_agent_id)
  WHERE created_by_agent_id IS NOT NULL;