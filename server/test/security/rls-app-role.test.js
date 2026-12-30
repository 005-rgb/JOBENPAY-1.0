import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import pool from '../../src/db/pool.js';

const hasDatabase = Boolean(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL);

test('RLS app role returns zero rows without context and only tenant rows with context', { skip: !hasDatabase }, async (t) => {
  const orgA = crypto.randomUUID();
  const orgB = crypto.randomUUID();
  await pool.query('INSERT INTO organizations (id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6)', [
    orgA, 'RLS Org A', `rls-a-${orgA.slice(0, 8)}-${Date.now()}`,
    orgB, 'RLS Org B', `rls-b-${orgB.slice(0, 8)}-${Date.now()}`,
  ]);
  await pool.query('INSERT INTO paypal_connections (org_id, status, environment) VALUES ($1, $2, $3), ($4, $5, $6)', [
    orgA, 'UNTESTED', 'SANDBOX', orgB, 'UNTESTED', 'SANDBOX',
  ]);

  const client = await pool.connect();
  t.after(async () => {
    await client.query('RESET ROLE').catch(() => {});
    client.release();
    await pool.query('DELETE FROM paypal_connections WHERE org_id = ANY($1::uuid[])', [[orgA, orgB]]);
    await pool.query('DELETE FROM organizations WHERE id = ANY($1::uuid[])', [[orgA, orgB]]);
  });

  await client.query('SET ROLE jobenpay_app');
  await client.query("SELECT set_config('app.org_id', '', false)");
  const noContext = await client.query('SELECT org_id FROM paypal_connections');
  assert.equal(noContext.rowCount, 0);

  await client.query('SELECT set_config($1, $2, false)', ['app.org_id', orgA]);
  const contextA = await client.query('SELECT org_id FROM paypal_connections');
  assert.deepEqual(contextA.rows.map((row) => row.org_id), [orgA]);

  await client.query('SELECT set_config($1, $2, false)', ['app.org_id', orgB]);
  const contextB = await client.query('SELECT org_id FROM paypal_connections');
  assert.deepEqual(contextB.rows.map((row) => row.org_id), [orgB]);
});
