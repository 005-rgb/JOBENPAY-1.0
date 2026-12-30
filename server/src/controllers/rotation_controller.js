// @ts-check
import { rotateAgentApiKey, rotateLedgerSigningKey } from '../services/secret_rotation.js';
import { requireOrgId } from '../middleware/tenantContext.js';

export async function rotateApiKey(req, res) {
  try {
    const agentId = req.params.agent_id || req.params.id || req.body?.agent_id;
    const orgId = requireOrgId(req);
    const userId = req.user?.id;

    if (!agentId || !userId) {
      return res.status(401).json({
        error: { code: 'UNAUTHENTICATED', message: 'Authenticated user and agent are required.' },
      });
    }

    const result = await rotateAgentApiKey(agentId, orgId, userId);
    return res.status(200).json(result);
  } catch (err) {
    const statusCode = err.statusCode || (err.message?.includes('not found') ? 404 : 500);
    return res.status(statusCode).json({ error: err.message });
  }
}

export async function rotateLedgerKey(req, res) {
  try {
    const orgId = requireOrgId(req);

    const result = await rotateLedgerSigningKey(orgId);
    return res.status(200).json(result);
  } catch (err) {
    const statusCode = err.statusCode || (err.message?.includes('not found') ? 404 : 500);
    return res.status(statusCode).json({ error: err.message });
  }
}
