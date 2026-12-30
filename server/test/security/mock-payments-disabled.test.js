import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

process.env.POL_MOCK_ENABLED = '0';
const [{ default: app }, { default: pool }, { createSessionFixture }] = await Promise.all([
  import('../../src/app.js'),
  import('../../src/db/pool.js'),
  import('../helpers/sessionFixture.js'),
]);

test('mock payment execute is unavailable and has no database effect when disabled', async (t) => {
  const session = await createSessionFixture('OWNER');
  const { rows: before } = await pool.query(
    'SELECT count(*)::int AS count FROM payment_transactions WHERE org_id = $1',
    [session.orgId],
  );
  const server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/payments/execute`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: `jp_sid=${session.token}`,
      'x-csrf-token': session.csrfToken,
      'x-jobenpay-environment': 'SANDBOX',
    },
    body: JSON.stringify({}),
  });
  const body = await response.json();
  const { rows: after } = await pool.query(
    'SELECT count(*)::int AS count FROM payment_transactions WHERE org_id = $1',
    [session.orgId],
  );

  assert.equal(response.status, 404);
  assert.equal(body.error?.code, 'POL_MOCK_DISABLED');
  assert.equal(after[0]?.count, before[0]?.count);

  for (const route of ['/webhooks/payments/STRIPE', '/api/v1/payments/webhooks/STRIPE']) {
    const webhookResponse = await fetch(`http://127.0.0.1:${address.port}${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event: 'forged' }),
    });
    assert.equal(webhookResponse.status, 404, `${route} must be removed`);
    const unchanged = await pool.query(
      'SELECT count(*)::int AS count FROM payment_transactions WHERE org_id = $1',
      [session.orgId],
    );
    assert.equal(unchanged.rows[0]?.count, before[0]?.count);
  }
});