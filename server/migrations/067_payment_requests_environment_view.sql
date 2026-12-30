CREATE OR REPLACE VIEW payment_requests AS
SELECT
  intent_id AS id,
  created_at,
  org_id,
  agent_id,
  CASE
    WHEN mandate_version_id = '00000000-0000-4000-8000-000000000000'::uuid THEN NULL
    ELSE mandate_version_id
  END AS mandate_version_id,
  COALESCE(metadata->>'action', category) AS action,
  CASE
    WHEN status = 'SUBMITTED' THEN 'RECEIVED'
    WHEN status = 'NEEDS_APPROVAL' THEN 'PENDING_APPROVAL'
    ELSE status
  END AS status,
  amount_minor,
  currency,
  counterparty_id AS payee_id,
  metadata->>'target_ref' AS target_ref,
  CASE WHEN metadata ? 'document_id' THEN (metadata->>'document_id')::uuid ELSE NULL END AS document_id,
  metadata->>'agent_reason' AS agent_reason,
  idempotency_key AS agent_idempotency_key,
  request_hash,
  metadata->>'decision' AS decision,
  CASE
    WHEN metadata ? 'reason_codes' AND jsonb_typeof(metadata->'reason_codes') = 'array'
    THEN ARRAY(SELECT jsonb_array_elements_text(metadata->'reason_codes'))
    ELSE NULL
  END AS reason_codes,
  CASE WHEN metadata ? 'risk_score' THEN (metadata->>'risk_score')::integer ELSE NULL END AS risk_score,
  metadata->>'explanation' AS explanation,
  CASE WHEN metadata ? 'reserved_period_id' THEN (metadata->>'reserved_period_id')::uuid ELSE NULL END AS reserved_period_id,
  CASE WHEN metadata ? 'reserved_amount_minor' THEN (metadata->>'reserved_amount_minor')::bigint ELSE NULL END AS reserved_amount_minor,
  COALESCE((metadata->>'reserved_released')::boolean, false) AS reserved_released,
  reconciliation_status,
  updated_at,
  environment
FROM transaction_intents;

CREATE OR REPLACE FUNCTION trg_payment_requests_view_io()
RETURNS trigger AS $$
DECLARE
  v_intent_id uuid;
  v_status text;
  v_reason_codes jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_intent_id := COALESCE(NEW.id, (overlay(overlay(md5(random()::text || clock_timestamp()::text || txid_current()::text || pg_backend_pid()::text) placing '4' from 13 for 1) placing CASE substr(md5(random()::text || clock_timestamp()::text || txid_current()::text || pg_backend_pid()::text), 1, 1) WHEN '0' THEN '8' WHEN '1' THEN '8' WHEN '2' THEN '8' WHEN '3' THEN '8' WHEN '4' THEN '9' WHEN '5' THEN '9' WHEN '6' THEN '9' WHEN '7' THEN '9' WHEN '8' THEN 'a' WHEN '9' THEN 'a' WHEN 'a' THEN 'a' WHEN 'b' THEN 'a' ELSE 'b' END from 17 for 1)::uuid));
    v_status := CASE
      WHEN NEW.status = 'RECEIVED' THEN 'SUBMITTED'
      WHEN NEW.status = 'PENDING_APPROVAL' THEN 'NEEDS_APPROVAL'
      ELSE COALESCE(NEW.status, 'SUBMITTED')
    END;

    IF NEW.reason_codes IS NOT NULL THEN
      v_reason_codes := to_jsonb(NEW.reason_codes);
    END IF;

    INSERT INTO transaction_intents (
      intent_id, org_id, agent_id, category, sub_type, status,
      amount_minor, currency, counterparty_id, mandate_version_id,
      request_hash, idempotency_key, metadata, environment, created_at, updated_at
    ) VALUES (
      v_intent_id, NEW.org_id, NEW.agent_id,
      CASE WHEN NEW.action IN ('PAYOUT','REFUND','ACCEPT_DISPUTE') THEN CASE WHEN NEW.action = 'ACCEPT_DISPUTE' THEN 'DISPUTE' ELSE NEW.action END ELSE 'PAYOUT' END,
      CASE WHEN NEW.action = 'ACCEPT_DISPUTE' THEN 'inquiry' WHEN NEW.action = 'REFUND' THEN 'full' ELSE 'standard' END,
      v_status, NEW.amount_minor, NEW.currency, NEW.payee_id,
      COALESCE(NEW.mandate_version_id, '00000000-0000-4000-8000-000000000000'::uuid),
      COALESCE(NEW.request_hash, 'hash_' || v_intent_id::text),
      COALESCE(NEW.agent_idempotency_key, v_intent_id::text),
      jsonb_strip_nulls(jsonb_build_object(
        'action', NEW.action, 'target_ref', NEW.target_ref, 'document_id', NEW.document_id,
        'agent_reason', NEW.agent_reason, 'decision', NEW.decision, 'reason_codes', v_reason_codes,
        'risk_score', NEW.risk_score, 'explanation', NEW.explanation,
        'reserved_period_id', NEW.reserved_period_id, 'reserved_amount_minor', NEW.reserved_amount_minor,
        'reserved_released', NEW.reserved_released
      )),
      COALESCE(NEW.environment, 'SANDBOX'), COALESCE(NEW.created_at, now()), now()
    );
    NEW.id := v_intent_id;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    v_status := CASE
      WHEN NEW.status = 'RECEIVED' THEN 'SUBMITTED'
      WHEN NEW.status = 'PENDING_APPROVAL' THEN 'NEEDS_APPROVAL'
      ELSE NEW.status
    END;

    UPDATE transaction_intents
    SET status = v_status,
        reconciliation_status = COALESCE(NEW.reconciliation_status, reconciliation_status),
        environment = COALESCE(NEW.environment, environment),
        updated_at = now()
    WHERE intent_id = OLD.id AND org_id = OLD.org_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    DELETE FROM transaction_intents WHERE intent_id = OLD.id AND org_id = OLD.org_id;
    RETURN OLD;
  END IF;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_payment_requests_io ON payment_requests;
CREATE TRIGGER trg_payment_requests_io
INSTEAD OF INSERT OR UPDATE OR DELETE ON payment_requests
FOR EACH ROW EXECUTE PROCEDURE trg_payment_requests_view_io();
