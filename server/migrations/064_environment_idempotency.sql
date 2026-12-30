-- Scope idempotency keys by tenant and environment.
DO $$
DECLARE
  duplicate_count integer;
BEGIN
  SELECT count(*) INTO duplicate_count
  FROM (
    SELECT org_id, environment, idempotency_key
    FROM transaction_intents
    GROUP BY org_id, environment, idempotency_key
    HAVING count(*) > 1
  ) duplicates;

  IF duplicate_count > 0 THEN
    RAISE EXCEPTION 'Duplicate transaction idempotency keys exist before environment scoping';
  END IF;
END $$;

ALTER TABLE transaction_intents
  DROP CONSTRAINT IF EXISTS transaction_intents_org_id_idempotency_key_key;

ALTER TABLE transaction_intents
  ADD CONSTRAINT transaction_intents_org_env_idempotency_key_key
  UNIQUE (org_id, environment, idempotency_key);

DO $$
DECLARE
  duplicate_count integer;
BEGIN
  SELECT count(*) INTO duplicate_count
  FROM (
    SELECT org_id, environment, idempotency_key
    FROM payment_transactions
    GROUP BY org_id, environment, idempotency_key
    HAVING count(*) > 1
  ) duplicates;

  IF duplicate_count > 0 THEN
    RAISE EXCEPTION 'Duplicate payment idempotency keys exist before environment scoping';
  END IF;
END $$;

ALTER TABLE payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_idempotency_key_key;

ALTER TABLE payment_transactions
  ADD CONSTRAINT payment_transactions_org_env_idempotency_key_key
  UNIQUE (org_id, environment, idempotency_key);
