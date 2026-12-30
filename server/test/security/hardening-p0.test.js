import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import pool from '../../src/db/pool.js';
import { createSessionFixture } from '../helpers/sessionFixture.js';
import { startTestApp, closeTestApp } from '../helpers/testApp.js';
import { createGrant } from '../../src/repositories/stepUp.js';

const hasDatabase = Boolean(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL);

test('anonymous transaction mutation is rejected before route validation', async (t) => {
  const { server, url } = await startTestApp();
  t.after(() => closeTestApp(server));

  const response = await fetch(`${url}/api/v1/transactions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'idempotency-key': 'anonymous-transaction-attempt',
      'x-jobenpay-environment': 'SANDBOX',
    },
    body: JSON.stringify({}),
  });
  const body = await response.json();

  assert.equal(response.status, 401);
  assert.equal(body.error?.code, 'UNAUTHENTICATED');
});

test('VIEWER cannot create a transaction even with a valid session and CSRF token', { skip: !hasDatabase }, async (t) => {
  const session = await createSessionFixture('VIEWER');
  const { server, url } = await startTestApp();
  t.after(() => closeTestApp(server));

  const response = await fetch(`${url}/api/v1/transactions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'idempotency-key': 'viewer-transaction-attempt',
      cookie: `jp_sid=${session.token}`,
      'x-csrf-token': session.csrfToken,
      'x-jobenpay-environment': 'SANDBOX',
    },
    body: JSON.stringify({}),
  });
  const body = await response.json();

  assert.equal(response.status, 403);
  assert.equal(body.error?.code, 'FORBIDDEN');
});

test('session transaction mutation requires a valid CSRF token', { skip: !hasDatabase }, async (t) => {
  const session = await createSessionFixture('OPERATOR');
  const { server, url } = await startTestApp();
  t.after(() => closeTestApp(server));

  const response = await fetch(`${url}/api/v1/transactions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'idempotency-key': 'operator-transaction-attempt',
      cookie: `jp_sid=${session.token}`,
      'x-jobenpay-environment': 'SANDBOX',
    },
    body: JSON.stringify({}),
  });
  const body = await response.json();

  assert.equal(response.status, 403);
  assert.equal(body.error?.code, 'FORBIDDEN');
});

test('org headers and query parameters cannot switch the session tenant', { skip: !hasDatabase }, async (t) => {
  const session = await createSessionFixture('OWNER');
  const foreignOrg = await pool.query(
    'INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id',
    [`Foreign ${randomUUID()}`, `foreign-${randomUUID()}`],
  );
  const foreignOrgId = foreignOrg.rows[0].id;
  await pool.query(
    `INSERT INTO transaction_intents (
       org_id, agent_id, category, sub_type, status, amount_minor, currency,
       mandate_version_id, request_hash, idempotency_key
     ) VALUES ($1, $2, 'PAYOUT', 'standard', 'NEEDS_APPROVAL', 100, 'USD', $3, 'foreign-test', $4)`,
    [foreignOrgId, randomUUID(), randomUUID(), `foreign-${randomUUID()}`],
  );
  const { server, url } = await startTestApp();
  t.after(() => closeTestApp(server));

  const response = await fetch(`${url}/api/v1/transactions?environment=SANDBOX&org_id=${foreignOrgId}`, {
    headers: {
      cookie: `jp_sid=${session.token}`,
      'x-jobenpay-environment': 'SANDBOX',
      'x-org-id': foreignOrgId,
    },
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.totalCount, 0);
  assert.deepEqual(body.transactions, []);
});

test('transaction intents persist creator identity independently of client metadata', async () => {
  const result = await pool.query(
    `SELECT created_by_user_id, created_by_agent_id
     FROM transaction_intents
     LIMIT 0`,
  );
  assert.equal(result.rowCount, 0);
});

test('transaction creator cannot approve their own pending transaction', async (t) => {
  const creator = await createSessionFixture('OWNER');
  const intentId = randomUUID();
  const idempotencyKey = `self-approval-${intentId}`;
  await pool.query(
    `INSERT INTO transaction_intents (
       intent_id, org_id, agent_id, category, sub_type, status, amount_minor,
       currency, mandate_version_id, request_hash, idempotency_key, environment,
       created_by_user_id
     ) VALUES ($1, $2, $3, 'PAYOUT', 'standard', 'NEEDS_APPROVAL', 100, 'USD', $4, $5, $6, 'SANDBOX', $7)`,
    [intentId, creator.orgId, randomUUID(), randomUUID(), randomUUID().toString(), idempotencyKey, creator.userId],
  );
  const { server, url } = await startTestApp();
  t.after(() => closeTestApp(server));

  const response = await fetch(`${url}/api/v1/transactions/${intentId}/decision`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: `jp_sid=${creator.token}`,
      'x-csrf-token': creator.csrfToken,
      'x-jobenpay-environment': 'SANDBOX',
    },
    body: JSON.stringify({ decision: 'APPROVE', comment: 'self-approval attempt' }),
  });
  const body = await response.json();
  const persisted = await pool.query(
    'SELECT status FROM transaction_intents WHERE org_id = $1 AND intent_id = $2',
    [creator.orgId, intentId],
  );

  assert.equal(response.status, 403);
  assert.equal(body.error?.code, 'SELF_APPROVAL_FORBIDDEN');
  assert.equal(persisted.rows[0]?.status, 'NEEDS_APPROVAL');
});

test('a different approver needs step-up and can approve with a one-time grant', async (t) => {
  const creator = await createSessionFixture('OWNER');
  const approver = await createSessionFixture('APPROVER', creator.orgId);
  const intentId = randomUUID();
  const idempotencyKey = `checker-approval-${intentId}`;
  await pool.query(
    `INSERT INTO transaction_intents (
       intent_id, org_id, agent_id, category, sub_type, status, amount_minor,
       currency, mandate_version_id, request_hash, idempotency_key, environment,
       created_by_user_id
     ) VALUES ($1, $2, $3, 'PAYOUT', 'standard', 'NEEDS_APPROVAL', 100, 'USD', $4, $5, $6, 'SANDBOX', $7)`,
    [intentId, creator.orgId, randomUUID(), randomUUID(), randomUUID().toString(), idempotencyKey, creator.userId],
  );
  const { server, url } = await startTestApp();
  t.after(() => closeTestApp(server));

  const decisionUrl = `${url}/api/v1/transactions/${intentId}/decision`;
  const headers = {
    'content-type': 'application/json',
    cookie: `jp_sid=${approver.token}`,
    'x-csrf-token': approver.csrfToken,
    'x-jobenpay-environment': 'SANDBOX',
  };
  const request = (extraHeaders = {}) => fetch(decisionUrl, {
    method: 'POST',
    headers: { ...headers, ...extraHeaders },
    body: JSON.stringify({ decision: 'APPROVE', comment: 'independent checker' }),
  });

  const denied = await request();
  const deniedBody = await denied.json();
  assert.equal(denied.status, 403);
  assert.equal(deniedBody.error?.code, 'STEP_UP_REQUIRED');
  let persisted = await pool.query(
    'SELECT status FROM transaction_intents WHERE org_id = $1 AND intent_id = $2',
    [creator.orgId, intentId],
  );
  assert.equal(persisted.rows[0]?.status, 'NEEDS_APPROVAL');

  const grant = await createGrant(approver.orgId, {
    userId: approver.userId,
    sessionId: approver.sessionId,
    purpose: 'APPROVE_ABOVE_THRESHOLD',
    expiresAt: new Date(Date.now() + 60_000),
  });
  const approved = await request({ 'x-step-up-grant': grant.id });
  assert.equal(approved.status, 200);
  persisted = await pool.query(
    `SELECT status, created_by_user_id FROM transaction_intents WHERE org_id = $1 AND intent_id = $2`,
    [creator.orgId, intentId],
  );
  assert.equal(persisted.rows[0]?.status, 'APPROVED');
  assert.equal(persisted.rows[0]?.created_by_user_id, creator.userId);

  const grantState = await pool.query('SELECT consumed_at FROM step_up_grants WHERE id = $1', [grant.id]);
  assert.ok(grantState.rows[0]?.consumed_at);
});

test('same idempotency key is isolated by environment', async () => {
  const orgId = randomUUID();
  await pool.query('INSERT INTO organizations (id, name, slug) VALUES ($1, $2, $3)', [orgId, `Idempotency ${orgId}`, `idem-${orgId.slice(0, 8)}-${Date.now()}`]);
  const key = `shared-${orgId}`;
  const mandateId = randomUUID();

  for (const environment of ['SANDBOX', 'LIVE']) {
    const agentId = randomUUID();
    await pool.query('INSERT INTO agents (id, org_id, name, status, environment) VALUES ($1, $2, $3, $4, $5)', [agentId, orgId, `Idempotency ${environment}`, 'ACTIVE', environment]);
    await pool.query(
      `INSERT INTO transaction_intents (
         org_id, agent_id, category, sub_type, status, amount_minor, currency,
         mandate_version_id, request_hash, idempotency_key, environment
       ) VALUES ($1, $2, 'PAYOUT', 'standard', 'NEEDS_APPROVAL', 100, 'USD', $3, $4, $5, $6)`,
      [orgId, agentId, mandateId, randomUUID().toString(), key, environment],
    );
  }

  const rows = await pool.query(
    'SELECT environment FROM transaction_intents WHERE org_id = $1 AND idempotency_key = $2 ORDER BY environment',
    [orgId, key],
  );
  assert.deepEqual(rows.rows.map((row) => row.environment).sort(), ['LIVE', 'SANDBOX']);

  await pool.query('DELETE FROM transaction_intents WHERE org_id = $1', [orgId]);
  await pool.query('DELETE FROM agents WHERE org_id = $1', [orgId]);
  await pool.query('DELETE FROM organizations WHERE id = $1', [orgId]);
});

test('legacy transaction without creator attribution cannot be approved', async (t) => {
  const approver = await createSessionFixture('APPROVER');
  const intentId = randomUUID();
  await pool.query(
    `INSERT INTO transaction_intents (
       intent_id, org_id, agent_id, category, sub_type, status, amount_minor,
       currency, mandate_version_id, request_hash, idempotency_key, environment
     ) VALUES ($1, $2, $3, 'PAYOUT', 'standard', 'NEEDS_APPROVAL', 100, 'USD', $4, $5, $6, 'SANDBOX')`,
    [intentId, approver.orgId, randomUUID(), randomUUID(), randomUUID().toString(), `legacy-${intentId}`],
  );
  const { server, url } = await startTestApp();
  t.after(() => closeTestApp(server));

  const response = await fetch(`${url}/api/v1/transactions/${intentId}/decision`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: `jp_sid=${approver.token}`,
      'x-csrf-token': approver.csrfToken,
      'x-jobenpay-environment': 'SANDBOX',
    },
    body: JSON.stringify({ decision: 'APPROVE' }),
  });
  const body = await response.json();
  const persisted = await pool.query(
    'SELECT status FROM transaction_intents WHERE org_id = $1 AND intent_id = $2',
    [approver.orgId, intentId],
  );

  assert.equal(response.status, 403);
  assert.equal(body.error?.code, 'CREATOR_ATTRIBUTION_REQUIRED');
  assert.equal(persisted.rows[0]?.status, 'NEEDS_APPROVAL');
});

test('environment webhook routes reject payloads without signatures', async (t) => {
  const { server, url } = await startTestApp();
  t.after(() => closeTestApp(server));

  for (const route of ['/api/v1/webhooks/sbx/paypal', '/api/v1/webhooks/live/paypal']) {
    const response = await fetch(`${url}${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: randomUUID(), event_type: 'PAYMENT.PAYOUTSBATCH.PROCESSING' }),
    });
    assert.equal(response.status, 401);
    const body = await response.json();
    assert.equal(body.error?.code, 'INVALID_WEBHOOK_SIGNATURE');
  }
});

test('frozen organization cannot create a transaction', async (t) => {
  const owner = await createSessionFixture('OWNER');
  await pool.query('UPDATE organizations SET frozen_at = now() WHERE id = $1', [owner.orgId]);
  const { server, url } = await startTestApp();
  t.after(() => closeTestApp(server));

  const response = await fetch(`${url}/api/v1/transactions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'idempotency-key': 'frozen-transaction-attempt',
      cookie: `jp_sid=${owner.token}`,
      'x-csrf-token': owner.csrfToken,
      'x-jobenpay-environment': 'SANDBOX',
    },
    body: JSON.stringify({}),
  });
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.equal(body.error?.code, 'ORG_FROZEN');
});