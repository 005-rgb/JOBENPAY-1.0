import crypto from 'node:crypto';

import { env } from '../config.js';
import { AppError } from '../lib/errors.js';
import { hmacSha256 } from '../lib/crypto.js';
import { rateLimit } from '../repositories/rateLimit.js';
import { query } from '../db/pool.js';
import {
  getAgentKeysByPrefix,
  touchAgentKey,
} from '../repositories/agents.js';

const API_KEY_PATTERN = /^jp_(sbx|live)_([A-Za-z0-9_-]{8})_([A-Za-z0-9_-]{32})$/;

function authError(code, statusCode) {
  const error = new AppError(
    code,
    code === 'RATE_LIMITED' ? 'Rate limit exceeded.' : 'Agent authentication failed.',
  );
  error.statusCode = statusCode;
  return error;
}

export function parseAgentApiKey(value) {
  const match = API_KEY_PATTERN.exec(String(value || ''));
  if (!match) {
    return null;
  }
  return {
    environment: match[1] === 'live' ? 'LIVE' : 'SANDBOX',
    prefix: `jp_${match[1]}_${match[2]}`,
    key: String(value),
  };
}

export function createAgentAuth({
  pepper = env.JOBENPAY_HMAC_PEPPER,
  findKeys = getAgentKeysByPrefix,
  touchKey = touchAgentKey,
  applyRateLimit = rateLimit,
  findOrganization = (orgId) => query(
    'SELECT archived_at FROM organizations WHERE id = $1',
    [orgId],
  ),
} = {}) {
  return async function agentAuthMiddleware(req, _res, next) {
    try {
      if (!pepper) {
        throw new Error('JOBENPAY_HMAC_PEPPER is required for agent authentication.');
      }
      const authorization = req.get('authorization') || '';
      const bearer = /^Bearer ([^\s]+)$/i.exec(authorization);
      const parsed = parseAgentApiKey(bearer?.[1]);
      if (!parsed) {
        throw authError('UNAUTHENTICATED', 401);
      }

      // Check cross-environment contamination
      const reqEnv = req.headers?.['x-jobenpay-environment'] || req.headers?.['x-environment'] || req.get?.('x-jobenpay-environment') || req.get?.('x-environment') || req.environment;
      if (reqEnv) {
        const envUpper = String(reqEnv).trim().toUpperCase();
        if ((envUpper === 'SANDBOX' && parsed.environment === 'LIVE') || (envUpper === 'LIVE' && parsed.environment === 'SANDBOX')) {
          const err = new AppError('CROSS_ENVIRONMENT_CONTAMINATION', 'Cross-Environment Contamination Detected');
          err.statusCode = 400;
          throw err;
        }
      }

      const actual = Buffer.from(hmacSha256(pepper, parsed.key), 'hex');
      const candidates = await findKeys(parsed.prefix);
      let stored = null;
      for (const candidate of candidates) {
        if (!/^[a-f0-9]{64}$/i.test(candidate.key_hash || '')) {
          continue;
        }
        const expected = Buffer.from(candidate.key_hash, 'hex');
        if (expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) {
          stored = candidate;
        }
      }
      if (!stored) {
        throw authError('UNAUTHENTICATED', 401);
      }
      if (stored.revoked_at) {
        throw authError('UNAUTHENTICATED', 401);
      }
      if (stored.grace_until && new Date(stored.grace_until).getTime() < Date.now()) {
        throw authError('UNAUTHENTICATED', 401);
      }
      if (stored.agent_status !== 'ACTIVE') {
        throw authError('FORBIDDEN', 403);
      }
      const organization = await findOrganization(stored.org_id);
      if (organization.rows[0]?.archived_at) {
        throw authError('ORG_ARCHIVED', 403);
      }

      if (stored.environment && stored.environment !== parsed.environment) {
        throw authError('CROSS_ENVIRONMENT_CONTAMINATION', 400);
      }
      if (!(await touchKey(stored.org_id, stored.id))) {
        throw authError('UNAUTHENTICATED', 401);
      }
      if (await applyRateLimit(`agent:${stored.id}`, 60, 60)) {
        throw authError('RATE_LIMITED', 429);
      }

      req.agent = { id: stored.agent_id, orgId: stored.org_id, environment: parsed.environment };
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function assertOwnedByAgent(agentId, resourceAgentId) {
  if (!agentId || !resourceAgentId || String(agentId) !== String(resourceAgentId)) {
    const error = new AppError('NOT_FOUND', 'Resource not found.');
    error.statusCode = 404;
    throw error;
  }
}

export const agentAuth = createAgentAuth();
