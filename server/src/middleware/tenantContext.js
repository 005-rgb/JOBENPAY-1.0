import { AppError } from '../lib/errors.js';

export function requireOrgId(req) {
  const orgId = req.org?.id;
  if (typeof orgId !== 'string' || !orgId) {
    throw new AppError('UNAUTHENTICATED', 401, 'Authenticated organization context is required.');
  }
  return orgId;
}