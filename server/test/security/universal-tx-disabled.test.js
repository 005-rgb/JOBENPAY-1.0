import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

process.env.UNIVERSAL_TX_ENABLED = '0';
const [{ default: app }, { default: pool }, { createSessionFixture }] = await Promise.all([
  import('../../src/app.js'),
  import('../../src/db/pool.js'),
  import('../helpers/sessionFixture.js'),
]);

test('authenticated category mutation is 404 while UNIVERSAL_TX_ENABLED is off', async (t) => {
  const session = await createSessionFixture('OWNER');
  const server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/transactions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'idempotency-key': 'feature-disabled-category-attempt',
      cookie: `jp_sid=${session.token}`,
      'x-csrf-token': session.csrfToken,
      'x-jobenpay-environment': 'SANDBOX',
    },
    body: JSON.stringify({}),
  });
  const body = await response.json();
  const stored = await pool.query(
    'SELECT count(*)::int AS count FROM transaction_intents WHERE org_id = $1 AND idempotency_key = $2',
    [session.orgId, 'feature-disabled-category-attempt'],
  );

  assert.equal(response.status, 404);
  assert.equal(body.error?.code, 'TRANSACTION_CATEGORIES_DISABLED');
  assert.equal(stored.rows[0]?.count, 0);
});