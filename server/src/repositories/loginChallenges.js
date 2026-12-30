import crypto from 'node:crypto';
import pool from '../db/pool.js';

export async function createLoginChallenge(orgId, { userId, csrfSecret, db = pool }) {
  if (!orgId || !userId || !csrfSecret) throw new Error('Login challenge requires org, user, and csrf secret.');
  const challengeHash = crypto.randomBytes(32).toString('hex');
  const result = await db.query(
    `INSERT INTO login_totp_challenges (org_id, user_id, csrf_secret, challenge_hash, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '5 minutes')
     RETURNING id, challenge_hash, expires_at`,
    [orgId, userId, csrfSecret, challengeHash],
  );
  return { ...result.rows[0], challengeHash };
}

export async function getLoginChallenge(orgId, { challengeHash, db = pool }) {
  if (!orgId || !challengeHash) return null;
  const result = await db.query(
    `SELECT id, user_id, csrf_secret, attempts, expires_at
     FROM login_totp_challenges
     WHERE org_id = $1 AND challenge_hash = $2
       AND consumed_at IS NULL AND expires_at > now() AND attempts < 5
     LIMIT 1`,
    [orgId, challengeHash],
  );
  return result.rows[0] || null;
}

export async function consumeLoginChallenge(orgId, { challengeHash, db = pool }) {
  if (!orgId || !challengeHash) return null;
  const result = await db.query(
    `UPDATE login_totp_challenges
     SET consumed_at = now()
     WHERE org_id = $1 AND challenge_hash = $2
       AND consumed_at IS NULL AND expires_at > now() AND attempts < 5
     RETURNING id, user_id, csrf_secret, attempts`,
    [orgId, challengeHash],
  );
  return result.rows[0] || null;
}

export async function rejectLoginChallenge(orgId, { challengeHash, db = pool }) {
  if (!orgId || !challengeHash) return null;
  const result = await db.query(
    `UPDATE login_totp_challenges
     SET attempts = attempts + 1
     WHERE org_id = $1 AND challenge_hash = $2
       AND consumed_at IS NULL AND expires_at > now() AND attempts < 5
     RETURNING id, attempts`,
    [orgId, challengeHash],
  );
  return result.rows[0] || null;
}
