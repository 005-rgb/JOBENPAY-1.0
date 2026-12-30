DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jobenpay_app') THEN
    CREATE ROLE jobenpay_app NOSUPERUSER NOBYPASSRLS NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO jobenpay_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO jobenpay_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO jobenpay_app;

ALTER TABLE transaction_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_intents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_transaction_intents ON transaction_intents;
CREATE POLICY tenant_isolation_transaction_intents ON transaction_intents
  USING (org_id::text = NULLIF(current_setting('app.org_id', true), ''))
  WITH CHECK (org_id::text = NULLIF(current_setting('app.org_id', true), ''));

ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_ledger_entries ON ledger_entries;
CREATE POLICY tenant_isolation_ledger_entries ON ledger_entries
  USING (org_id::text = NULLIF(current_setting('app.org_id', true), ''))
  WITH CHECK (org_id::text = NULLIF(current_setting('app.org_id', true), ''));

ALTER TABLE paypal_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE paypal_connections FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_paypal_connections ON paypal_connections;
CREATE POLICY tenant_isolation_paypal_connections ON paypal_connections
  USING (org_id::text = NULLIF(current_setting('app.org_id', true), ''))
  WITH CHECK (org_id::text = NULLIF(current_setting('app.org_id', true), ''));

ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payment_transactions ON payment_transactions;
CREATE POLICY tenant_isolation_payment_transactions ON payment_transactions
  USING (org_id::text = NULLIF(current_setting('app.org_id', true), ''))
  WITH CHECK (org_id::text = NULLIF(current_setting('app.org_id', true), ''));

ALTER TABLE payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_methods FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payment_methods ON payment_methods;
CREATE POLICY tenant_isolation_payment_methods ON payment_methods
  USING (org_id::text = NULLIF(current_setting('app.org_id', true), ''))
  WITH CHECK (org_id::text = NULLIF(current_setting('app.org_id', true), ''));

ALTER TABLE agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE agents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_agents ON agents;
CREATE POLICY tenant_isolation_agents ON agents
  USING (org_id::text = NULLIF(current_setting('app.org_id', true), ''))
  WITH CHECK (org_id::text = NULLIF(current_setting('app.org_id', true), ''));

ALTER TABLE mandates ENABLE ROW LEVEL SECURITY;
ALTER TABLE mandates FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_mandates ON mandates;
CREATE POLICY tenant_isolation_mandates ON mandates
  USING (org_id::text = NULLIF(current_setting('app.org_id', true), ''))
  WITH CHECK (org_id::text = NULLIF(current_setting('app.org_id', true), ''));

ALTER TABLE payees ENABLE ROW LEVEL SECURITY;
ALTER TABLE payees FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_payees ON payees;
CREATE POLICY tenant_isolation_payees ON payees
  USING (org_id::text = NULLIF(current_setting('app.org_id', true), ''))
  WITH CHECK (org_id::text = NULLIF(current_setting('app.org_id', true), ''));
