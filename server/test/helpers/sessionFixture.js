import crypto, { createHash, randomUUID } from 'node:crypto';

import pool from '../../src/db/pool.js';
import { hashPassword } from '../../src/lib/crypto.js';

export async function createSessionFixture(role, existingOrgId = null) {
  const suffix = randomUUID();
  let orgId = existingOrgId;
  if (!orgId) {
    const organization = await pool.query(
      'INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id',
      [`Hardening ${role} ${suffix}`, `hardening-${role.toLowerCase()}-${suffix}`],
    );
    orgId = organization.rows[0].id;
  }
  const user = await pool.query(
    `INSERT INTO users (email, password_hash, display_name, email_verified_at)
     VALUES ($1, $2, $3, now()) RETURNING id`,
    [`${suffix}@hardening.test`, await hashPassword('Hardening-Test-Password-123!'), `Hardening ${role}`],
  );
  const userId = user.rows[0].id;
  await pool.query(
    'INSERT INTO memberships (org_id, user_id, role, is_judge) VALUES ($1, $2, $3, false)',
    [orgId, userId, role],
  );

  const token = randomUUID() + randomUUID();
  const csrfToken = randomUUID();
  const sessionResult = await pool.query(
    `INSERT INTO sessions (id_hash, user_id, current_org_id, csrf_secret, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '1 hour') RETURNING id`,
    [createHash('sha256').update(token).digest('hex'), userId, orgId, csrfToken],
  );

  return { orgId, userId, sessionId: sessionResult.rows[0].id, token, csrfToken };
}