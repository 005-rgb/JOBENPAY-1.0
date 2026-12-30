// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pool from '../../src/db/pool.js';
import { startTestApp, closeTestApp } from '../helpers/testApp.js';
import { createSessionFixture } from '../helpers/sessionFixture.js';
import { createGrant } from '../../src/repositories/stepUp.js';

test('rotation_api integration test', async (t) => {
  let appInfo;
  const orgId = crypto.randomUUID();
  const agentId = crypto.randomUUID();
  let key1 = null;
  let key2 = null;
  let session;

  async function stepUpGrant() {
    const grant = await createGrant(orgId, {
      userId: session.userId,
      sessionId: session.sessionId,
      purpose: 'ROTATE_CREDENTIALS',
      expiresAt: new Date(Date.now() + 60_000),
    });
    return grant.id;
  }

  t.before(async () => {
    appInfo = await startTestApp();

    await pool.query('INSERT INTO organizations (id, name, slug) VALUES ($1, $2, $3)', [
      orgId,
      'Rotation API Org',
      `rot-api-${orgId.slice(0, 8)}`,
    ]);
    session = await createSessionFixture('OWNER', orgId);

    await pool.query('INSERT INTO agents (id, org_id, name, status) VALUES ($1, $2, $3, $4)', [
      agentId,
      orgId,
      'Rotation Agent',
      'ACTIVE',
    ]);
  });

  t.after(async () => {
    if (appInfo?.server) {
      await closeTestApp(appInfo.server);
    }
    await pool.query('DELETE FROM ledger_signing_keys WHERE org_id = $1', [orgId]);
    await pool.query('DELETE FROM agent_api_keys WHERE org_id = $1', [orgId]);
    await pool.query('DELETE FROM agents WHERE org_id = $1', [orgId]);
    await pool.query('DELETE FROM organizations WHERE id = $1', [orgId]);
    await pool.end();
  });

  await t.test('test_rotate_api_key', async () => {
    const grantId = await stepUpGrant();
    // Initial rotation creates key1
    const res1 = await fetch(`${appInfo.url}/api/v1/agents/${agentId}/keys/rotate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `jp_sid=${session.token}`,
        'x-csrf-token': session.csrfToken,
        'x-step-up-grant': grantId,
        'x-jobenpay-environment': 'SANDBOX',
      },
    });
    assert.equal(res1.status, 201, JSON.stringify(await res1.clone().json()));
    const data1 = await res1.json();
    assert.ok(data1.apiKey.startsWith('jp_sbx_'));
    assert.ok(data1.key.id);
    key1 = data1.apiKey;

    // Verify key1 can authenticate to agent ping endpoint
    const ping1 = await fetch(`${appInfo.url}/api/v1/agent/v1/ping`, {
      headers: { authorization: `Bearer ${key1}` },
    });
    // Either 200 or 404 depending on ping route, but NOT 401 UNAUTHENTICATED
    assert.notEqual(ping1.status, 401);
  });

  await t.test('test_rotate_api_key_revokes_old_key', async () => {
    const grantId = await stepUpGrant();
    // Second rotation creates key2; key1 enters grace period
    const res2 = await fetch(`${appInfo.url}/api/v1/agents/${agentId}/keys/rotate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `jp_sid=${session.token}`,
        'x-csrf-token': session.csrfToken,
        'x-step-up-grant': grantId,
        'x-jobenpay-environment': 'SANDBOX',
      },
    });
    assert.equal(res2.status, 201);
    const data2 = await res2.json();
    assert.ok(data2.apiKey);
    key2 = data2.apiKey;

    // The new key is valid; the old key is revoked by the active API route.
    const pingNew = await fetch(`${appInfo.url}/api/v1/agent/v1/ping`, {
      headers: { authorization: `Bearer ${key2}` },
    });
    assert.notEqual(pingNew.status, 401, JSON.stringify(await pingNew.clone().json()));

    const pingOldGrace = await fetch(`${appInfo.url}/api/v1/agent/v1/ping`, {
      headers: { authorization: `Bearer ${key1}` },
    });
    assert.equal(pingOldGrace.status, 401);
  });

  await t.test('test_rotate_api_key_expired', async () => {
    // Manually expire key1's grace period in DB
    await pool.query(
      "UPDATE agent_api_keys SET grace_until = now() - interval '10 seconds' WHERE agent_id = $1 AND grace_until IS NOT NULL",
      [agentId],
    );

    // Old expired key now returns 401 UNAUTHENTICATED
    const pingOldExpired = await fetch(`${appInfo.url}/api/v1/agent/v1/ping`, {
      headers: { authorization: `Bearer ${key1}` },
    });
    assert.equal(pingOldExpired.status, 401);

    // New key is still valid
    const pingNew = await fetch(`${appInfo.url}/api/v1/agent/v1/ping`, {
      headers: { authorization: `Bearer ${key2}` },
    });
    assert.notEqual(pingNew.status, 401);
  });

  await t.test('test_rotate_ledger_key', async () => {
    const res = await fetch(`${appInfo.url}/api/v1/org/ledger-keys/rotate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `jp_sid=${session.token}`,
        'x-csrf-token': session.csrfToken,
        'x-jobenpay-environment': 'SANDBOX',
      },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.new_kid);
    assert.ok(data.rotated_at);
  });
});
