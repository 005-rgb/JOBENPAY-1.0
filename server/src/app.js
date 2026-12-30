import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access } from 'node:fs/promises';

import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { z } from 'zod';

import { env } from './config.js';
import { query } from './db/pool.js';
import { healthRouter } from './routes/health.js';
import { transactionsRouter } from './routes/transactions.js';
import { payoutsRouter } from './routes/payouts.js';
import { salesRouter } from './routes/sales.js';
import { refundsRouter } from './routes/refunds.js';
import { voidsRouter } from './routes/voids.js';
import { partialsRouter } from './routes/partials.js';
import { downPaymentsRouter } from './routes/down_payments.js';
import { invoicesRouter } from './routes/invoices.js';
import { disputesRouter } from './routes/disputes.js';
import { scheduledRouter } from './routes/scheduled.js';
import { bulkRouter } from './routes/bulk.js';
import { transferRouter } from './routes/transfer.js';
import { splitRouter } from './routes/split.js';
import { recurringRouter } from './routes/recurring.js';
import { financingRouter } from './routes/financing.js';
import { debitRouter } from './routes/debit.js';
import booksRouter from './routes/books.js';
import { createTrustRouter } from './routes/trust.js';
import { createIntentsRouter } from './routes/intents.js';
import { createPactRouter } from './routes/pact.js';
import { createOrganizationRouter } from './routes/organization.js';
import { createMembersRouter } from './routes/members.js';
import { createPersonalSettingsRouter } from './routes/personal_settings.js';
import {
  createPublicProtocolRouter,
  createTenantProofsRouter,
  getProtocolHtml,
  getProofHandler,
  listHandshakesHandler,
  getTenantHandshakeHandler,
} from './routes/protocol.js';
import { createDipRouter } from './routes/dip.js';
import { createCplRouter } from './routes/cpl.js';
import { createJplRouter } from './routes/jpl.js';
import { createOpsRouter } from './routes/ops.js';
import { createPaymentsRouter } from './routes/payments.js';
import { environmentMiddleware } from './middleware/environment.js';
import { createAgentsRouter } from './routes/agents.js';
import { createOrgRouter } from './routes/org.js';
import { webhooksRouter } from './routes/webhooks.js';
import { createDxRouter, dxRouter } from './routes/dx.js';
import { createSecurityRouter } from './routes/security.js';
import { handleAgentTransaction } from './controllers/dip_controller.js';
import { withTx } from './db/tx.js';
import { AppError, errorHandler } from './lib/errors.js';
import { decrypt, encrypt, hashPassword, hmacSha256, randomToken, sha256Hex, verifyPassword } from './lib/crypto.js';
import { isCommonPassword } from './auth/common-passwords.js';
import { enqueueEmail, claimAndSendEmail } from './email/outbox.js';
import { createUnverifiedUser, verifyUserEmail } from './repositories/users.js';
import { appendAudit } from './repositories/audit.js';
import { listAuditEvents } from './repositories/auditListing.js';
import { listLedgerEntries } from './repositories/ledger.js';
import { getDashboardSummary } from './repositories/dashboard.js';
import {
  createAgent,
  createAgentKey,
  getAgent,
  listAgentKeys,
  listAgents,
  revokeActiveAgentKeys,
  revokeAgentKey,
  updateAgent,
} from './repositories/agents.js';
import { findFirstMembership, getMembership } from './repositories/memberships.js';
import { getCurrentOrg, setFrozenStatus } from './repositories/orgs.js';
import {
  createPayee,
  getPayee,
  listPayees,
  listPayeeRevisions,
  recordPayeeRevision,
  updatePayee,
  updatePayeeTrust,
} from './repositories/payees.js';
import { enforceRateLimit, rateLimit } from './repositories/rateLimit.js';
import { insertVerifiedWebhookEvent } from './repositories/webhookEvents.js';
import {
  deletePaypalConnection,
  findPaypalConnectionByWebhookToken,
  getPaypalConnection,
  getPaypalCredentials,
  savePaypalConnection,
  updatePaypalConnectionStatus,
} from './repositories/paypalConnections.js';
import { buildPaypalWebhookUrl } from './services/paypal_service.js';
import { listNotifications, markNotificationRead } from './repositories/notifications.js';
import {
  getActiveAgentBudget,
  getAgentRequest,
  listRequests,
  getRequestTimeline,
} from './repositories/requests.js';
import { listApprovals, getApprovalDetail } from './repositories/approvals.js';
import {
  getDocument,
  getDocumentExtraction,
  listDocuments,
  markDocumentDeleted,
} from './repositories/documents.js';
import { consumeGrant, createGrant, useGrant } from './repositories/stepUp.js';
import { createSession, deleteSession, findSessionByCookie, touchSession } from './repositories/sessions.js';
import { createUser, findUserByEmail, findUserById, recordLoginFailure, resetLoginFailure } from './repositories/users.js';
import { createLoginChallenge } from './repositories/loginChallenges.js';
import { enqueue, queueStats } from './jobs/queue.js';
import { agentAuth } from './auth/agentAuth.js';
import { registerAuthRoutes } from './auth/routes.js';
import { effectiveRole } from './auth/permissions.js';
import { clearPaypalTokenCache, paypalFor } from './paypal/client.js';
import { appendEntry, exportLedger, LEDGER_TYPES, verifyChain } from './services/ledger.js';
import { createAgentApiKey, hashAgentApiKey } from './lib/agentApiKeys.js';
import { preparePayeeIdentifier } from './lib/payeeIdentifiers.js';
import { uploadMultipartDocument } from './documents/multipart.js';
import { removeStoredDocument, safeFilename, storedDocumentPath } from './documents/storage.js';
import { generateStructured } from './ai/index.js';
import { policySchema as mandatePolicySchema } from './ai/prompts/mandateDraft.js';
import { PROMPT_VERSION as MANDATE_PROMPT_VERSION } from './ai/prompts/mandateDraft.js';
import { listPayees as listMandatePayees } from './repositories/payees.js';
import {
  addMandateVersion,
  activateMandate,
  changeMandateStatus,
  createMandate,
  getMandate,
  listMandates,
} from './services/mandates.js';
import { getBudget } from './services/budget.js';
import { submitPaymentRequest } from './services/requests.js';
import { resetDemoBudget } from './services/simulator.js';
import { resetDemoOrganization } from './services/demoReset.js';
import { cancelRequest, decideApproval } from './services/approvals.js';
import { onFreeze } from './services/freeze.js';
import { runRealPreflight } from './services/realPreflight.js';
import { exportEvidence } from './services/realEvidence.js';
import { AGENT_MCP_TOOLS, createMcpRequestHandler, mcpOriginGuard } from './agent/mcp.js';
import { logger } from './lib/logger.js';

const GLOBAL_ORG_ID = '00000000-0000-4000-8000-000000000000';
const MIGRATIONS_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');
const INTEGRATION_DOC_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/INTEGRATION.md');
const WEB_BUILD_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
const WEB_INDEX_FILE = path.join(WEB_BUILD_DIRECTORY, 'index.html');
const STEP_UP_PURPOSES = new Set([
  'ACTIVATE_MANDATE',
  'APPROVE_ABOVE_THRESHOLD',
  'FREEZE_TOGGLE',
  'TRUST_PAYEE',
  'ROTATE_CREDENTIALS',
  'UPDATE_BILLING_EMAIL',
  'INVITE_MEMBER',
  'UPDATE_MEMBER_ROLE',
  'REMOVE_MEMBER',
  'UPLOAD_LOGO',
]);
const AGENT_STATUSES = new Set(['ACTIVE', 'DISABLED']);
const PAYEE_KINDS = new Set(['EMAIL', 'PAYPAL_ID', 'PHONE']);
const PAYEE_TRUST_STATES = new Set(['TRUSTED', 'BLOCKED', 'PENDING_REVIEW']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const agentPayoutSchema = z.object({
  payeeId: z.string().uuid(),
  amountMinor: z.union([
    z.number().int().positive().safe(),
    z.string().regex(/^[1-9]\d*$/),
  ]),
  currency: z.string().regex(/^[A-Z]{3}$/),
  documentId: z.string().uuid().optional(),
  reason: z.string().max(2000).optional(),
}).strict();
const mcpPayoutSchema = agentPayoutSchema.extend({
  idempotencyKey: z.string().trim().min(1).max(200),
}).strict();
const mcpRequestStatusSchema = z.object({
  requestId: z.string().uuid(),
}).strict();
const mcpBudgetStatusSchema = z.object({}).strict();

function agentValidationError() {
  return buildError('VALIDATION_FAILED', 'Invalid payout proposal fields.', 400);
}

function agentBudgetPayload(budget) {
  return {
    limitMinor: String(budget?.limit_minor ?? '0'),
    reservedMinor: String(budget?.reserved_minor ?? '0'),
    spentMinor: String(budget?.spent_minor ?? '0'),
  };
}

async function submitAgentPayout(agent, input, idempotencyKey) {
  const parsed = agentPayoutSchema.safeParse(input);
  if (!parsed.success) throw agentValidationError();
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim() || idempotencyKey.length > 200) {
    throw buildError('VALIDATION_FAILED', 'Idempotency-Key header is required and must be at most 200 characters.', 400);
  }
  const body = parsed.data;
  if (body.documentId) {
    const document = await getDocument(agent.orgId, body.documentId);
    if (!document || document.uploader_kind !== 'AGENT' || document.uploader_id !== agent.id) {
      throw buildError('NOT_FOUND', 'Document not found.', 404);
    }
  }
  const request = await submitPaymentRequest({
    orgId: agent.orgId,
    agentId: agent.id,
    action: 'PAYOUT',
    payeeId: body.payeeId,
    amountMinor: body.amountMinor,
    currency: body.currency,
    documentId: body.documentId,
    reason: body.reason,
    idempotencyKey: idempotencyKey.trim(),
  });
  const budget = await getActiveAgentBudget(agent.orgId, agent.id, undefined, agent.environment || 'SANDBOX');
  return {
    requestId: request.id,
    status: request.status,
    decision: request.decision ?? null,
    reasonCodes: request.reasonCodes ?? request.reason_codes ?? [],
    message: request.explanation || 'Request evaluated.',
    budget: agentBudgetPayload(budget),
  };
}

async function getAgentRequestStatus(agent, requestId) {
  if (!validUuid(requestId)) throw buildError('VALIDATION_FAILED', 'requestId must be a UUID.', 400);
  const request = await getAgentRequest(agent.orgId, agent.id, requestId, undefined, agent.environment || 'SANDBOX');
  if (!request) throw buildError('NOT_FOUND', 'Request not found.', 404);
  return {
    requestId: request.id,
    status: request.status,
    decision: request.decision,
    reasonCodes: request.reason_codes ?? [],
    message: request.explanation || 'Request status retrieved.',
  };
}

async function getAgentBudgetStatus(agent) {
  const budget = await getActiveAgentBudget(agent.orgId, agent.id, undefined, agent.environment || 'SANDBOX');
  return {
    decision: null,
    reasonCodes: [],
    message: budget ? 'Active mandate budget retrieved.' : 'No active mandate budget.',
    budget: {
      ...agentBudgetPayload(budget),
      currency: budget?.currency?.trim() || null,
    },
  };
}

function validUuid(value) {
  return UUID_PATTERN.test(String(value || ''));
}

function publicPayee(payee, { identifier } = {}) {
  const result = {
    id: payee.id,
    displayName: payee.display_name,
    display_name: payee.display_name,
    name: payee.display_name,
    kind: payee.kind,
    identifierMasked: payee.identifier_masked,
    identifier_masked: payee.identifier_masked,
    trust: payee.trust,
    trust_level: payee.trust,
    changedAt: payee.changed_at,
    createdAt: payee.created_at,
  };
  if (identifier !== undefined) {
    result.identifier = identifier;
  }
  return result;
}

function mapPayeeWriteError(error, next) {
  if (error?.code === '23505') {
    return next(buildError('VALIDATION_FAILED', 'Payee identifier already exists.', 409));
  }
  return next(error);
}

async function insertAgentApiKey(orgId, agentId, db) {
  const generated = createAgentApiKey();
  const key = await createAgentKey(orgId, agentId, {
    prefix: generated.prefix,
    keyHash: hashAgentApiKey(env.JOBENPAY_HMAC_PEPPER, generated.apiKey),
  }, db);
  if (!key) {
    throw buildError('NOT_FOUND', 'Agent not found.', 404);
  }
  return { key, apiKey: generated.apiKey };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');

function requireJsonBody(req, res, next) {
  const contentType = req.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return next(buildError('UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.', 415));
  }
  next();
}

function readRequestId(req, res, next) {
  req.id = req.get('x-request-id') || crypto.randomUUID();
  res.setHeader('x-request-id', req.id);
  next();
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV !== 'development',
    path: '/',
  };
}

function buildError(code, message, statusCode) {
  const error = new AppError(code, message || code);
  error.statusCode = statusCode;
  return error;
}

function requireSession(req, _res, next) {
  const rawToken = req.cookies?.jp_sid;
  if (!rawToken) {
    next(buildError('UNAUTHENTICATED', 'Authentication required.', 401));
    return;
  }

  const sessionId = String(rawToken).trim();
  findSessionByCookie(GLOBAL_ORG_ID, sessionId)
    .then(async (session) => {
      if (!session) {
        next(buildError('UNAUTHENTICATED', 'Authentication required.', 401));
        return;
      }

      await enforceRateLimit(`session:${session.id}`, 300, 60);
      req.session = session;
      const ua = req.get('user-agent') || null;
      const ip = req.ip || req.socket?.remoteAddress || null;
      if (ua && (!session.user_agent || !session.ip_address)) {
        touchSession(GLOBAL_ORG_ID, session.id, { userAgent: ua, ipAddress: ip }).catch(() => {});
      }
      next();
    })
    .catch((err) => next(err));
}

function requireCsrf(req, _res, next) {
  const token = req.get('x-csrf-token');
  const session = req.session;
  if (!session || !token) {
    next(buildError('FORBIDDEN', 'CSRF token required.', 403));
    return;
  }

  const actual = Buffer.from(session.csrf_secret || '');
  const provided = Buffer.from(String(token));
  if (actual.length !== provided.length || !crypto.timingSafeEqual(actual, provided)) {
    next(buildError('FORBIDDEN', 'CSRF token mismatch.', 403));
    return;
  }

  const orgId = session.current_org_id || GLOBAL_ORG_ID;
  query('SELECT archived_at FROM organizations WHERE id = $1', [orgId])
    .then(({ rows }) => {
      if (rows[0]?.archived_at) {
        next(buildError('ORG_ARCHIVED', 'This organization is archived and read-only.', 409));
        return;
      }
      next();
    })
    .catch(next);
}

function requireRole(...roles) {
  const requireRoleMiddleware = async function requireRoleMiddleware(req, res, next) {
    try {
      const session = req.session;
      const user = await findUserById(GLOBAL_ORG_ID, session.user_id);
      const orgId = session.current_org_id || GLOBAL_ORG_ID;
      const membership = await getMembership(orgId, user.id, orgId);
      const org = membership?.is_judge ? await getCurrentOrg(orgId, user.id) : null;
      const role = effectiveRole(membership, org?.slug);
      if (!membership || !roles.includes(role)) {
        next(buildError('FORBIDDEN', 'Insufficient role privileges.', 403));
        return;
      }
      req.user = user;
      req.membership = membership;
      req.role = role;
      next();
    } catch (error) {
      next(error);
    }
  };
  requireRoleMiddleware.allowedRoles = [...roles];
  return requireRoleMiddleware;
}

function requireStepUp(purpose) {
  return async function requireStepUpMiddleware(req, _res, next) {
    try {
      const grant = await useGrant(GLOBAL_ORG_ID, {
        grantId: req.get('x-step-up-grant') || req.body?.grantId,
        purpose,
        sessionId: req.session.id,
      });
      if (!grant) {
        next(buildError('STEP_UP_REQUIRED', 'Step-up authentication required.', 403));
        return;
      }
      req.stepUpGrant = grant;
      next();
    } catch (error) {
      next(error);
    }
  };
}

async function loadSessionUser(req) {
  const session = req.session || null;
  if (!session) {
    return null;
  }

  const user = await findUserById(GLOBAL_ORG_ID, session.user_id);
  const orgId = session.current_org_id || GLOBAL_ORG_ID;
  const org = await getCurrentOrg(orgId, user.id);
  const membership = await getMembership(orgId, user.id, org?.id || orgId);

  return { user, org, membership, session };
}

export function createApp() {
  const app = express();
  const mcpHandler = createMcpRequestHandler({
    invokeTool: async (name, args, agent) => {
      if (name === 'propose_payout') {
        const parsed = mcpPayoutSchema.safeParse(args);
        if (!parsed.success) throw agentValidationError();
        const { idempotencyKey, ...input } = parsed.data;
        return submitAgentPayout(agent, input, idempotencyKey);
      }
      if (name === 'get_request_status') {
        const parsed = mcpRequestStatusSchema.safeParse(args);
        if (!parsed.success) throw agentValidationError();
        return getAgentRequestStatus(agent, parsed.data.requestId);
      }
      if (name === 'get_budget_status') {
        const parsed = mcpBudgetStatusSchema.safeParse(args);
        if (!parsed.success) throw agentValidationError();
        return getAgentBudgetStatus(agent);
      }
      throw buildError('VALIDATION_FAILED', 'Unknown MCP tool.', 400);
    },
  });

  const scriptSrc = ["'self'"];
  const frameSrc = ["'self'"];
  const connectSrc = ["'self'"];
  const styleSrc = ["'self'"];
  const imgSrc = ["'self'", 'data:'];

  if (env.GOOGLE_CLIENT_ID) {
    scriptSrc.push('https://accounts.google.com/gsi/client');
    frameSrc.push('https://accounts.google.com/gsi/');
    connectSrc.push('https://accounts.google.com/gsi/');
    styleSrc.push('https://accounts.google.com/gsi/style');
    imgSrc.push('https://lh3.googleusercontent.com');
  }

  app.set('trust proxy', env.TRUST_PROXY === 1);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc,
        styleSrc,
        styleSrcAttr: ["'unsafe-inline'"],
        imgSrc,
        connectSrc,
        frameAncestors: ["'none'"],
        ...(env.GOOGLE_CLIENT_ID ? { frameSrc } : {}),
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    referrerPolicy: { policy: 'same-origin' },
  }));
  app.use(readRequestId);
  app.use(pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          remoteAddress: req.remoteAddress,
        };
      },
    },
  }));
  app.use(cookieParser());
  app.use('/webhooks/paypal', express.raw({ type: 'application/json', limit: '1mb' }));
  app.use(express.json({ limit: '1mb', strict: false }));

  app.post('/api/v1/payments/webhooks/:gateway', (_req, res) => res.status(404).json({
    error: { code: 'NOT_FOUND', message: 'Endpoint not found.' },
  }));

  app.use(environmentMiddleware);
  if (!existsSync(WEB_INDEX_FILE)) {
    app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
    app.get('/', (_req, res) => {
      res.sendFile(path.join(PUBLIC_DIR, 'login.html'));
    });
    app.get('/login', (_req, res) => {
      res.sendFile(path.join(PUBLIC_DIR, 'login.html'));
    });
    app.get('/dashboard', (_req, res) => {
      res.sendFile(path.join(PUBLIC_DIR, 'dashboard.html'));
    });
  }

  app.use(healthRouter);

  app.get('/agent/v1/ping', agentAuth, (req, res) => {
    res.status(200).json({ agentId: req.agent.id });
  });

  app.post('/agent/v1/requests', agentAuth, async (req, res, next) => {
    try {
      const request = await submitPaymentRequest({
        orgId: req.agent.orgId,
        agentId: req.agent.id,
        action: req.body?.action,
        payeeId: req.body?.payeeId,
        amountMinor: req.body?.amountMinor,
        currency: req.body?.currency,
        documentId: req.body?.documentId,
        reason: req.body?.reason,
        idempotencyKey: req.get('idempotency-key') || req.body?.idempotencyKey,
      });
      return res.status(201).json({ request });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/agent/v1/transactions', agentAuth, handleAgentTransaction);

  app.post('/mcp', mcpOriginGuard, agentAuth, mcpHandler);

  app.use('/webhooks', webhooksRouter);

  app.post('/webhooks/payments/:gateway', (_req, res) => res.status(404).json({
    error: { code: 'NOT_FOUND', message: 'Endpoint not found.' },
  }));

  app.post('/webhooks/paypal/:webhookToken', async (req, res, next) => {
    try {
      const { webhookToken } = req.params;
      const exceeded = await rateLimit(`webhook:${sha256Hex(webhookToken)}`, 120, 60);
      if (exceeded) {
        return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded.' } });
      }
      const connection = await findPaypalConnectionByWebhookToken(webhookToken);
      if (!connection) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Webhook endpoint not found.' } });
      }

      const archived = await query('SELECT archived_at FROM organizations WHERE id = $1', [connection.org_id]);
      if (archived.rows[0]?.archived_at) {
        return res.status(410).json({ error: { code: 'ORG_ARCHIVED', message: 'This organization is archived.' } });
      }

      if (!Buffer.isBuffer(req.body)) {
        return res.status(400).json({ error: { code: 'WEBHOOK_INVALID_BODY', message: 'Webhook body must be valid JSON.' } });
      }
      let event;
      try {
        event = JSON.parse(req.body.toString('utf8'));
      } catch {
        return res.status(400).json({ error: { code: 'WEBHOOK_INVALID_BODY', message: 'Webhook body must be valid JSON.' } });
      }
      if (!event || typeof event !== 'object' || Array.isArray(event)
        || typeof event.id !== 'string' || !event.id
        || typeof event.event_type !== 'string' || !event.event_type) {
        return res.status(400).json({ error: { code: 'WEBHOOK_INVALID_BODY', message: 'Webhook event is missing required fields.' } });
      }
      if (!connection.webhook_id) {
        return res.status(400).json({ error: { code: 'WEBHOOK_NOT_CONFIGURED', message: 'Webhook verification is not configured.' } });
      }

      const paypal = await paypalFor(connection.org_id, { environment: connection.environment, db: pool });
      const verification = await paypal.request(
        'POST',
        '/v1/notifications/verify-webhook-signature',
        {
          body: {
            auth_algo: req.get('paypal-auth-algo'),
            cert_url: req.get('paypal-cert-url'),
            transmission_id: req.get('paypal-transmission-id'),
            transmission_sig: req.get('paypal-transmission-sig'),
            transmission_time: req.get('paypal-transmission-time'),
            webhook_id: connection.webhook_id,
            webhook_event: event,
          },
        },
      );
      if (verification?.verification_status !== 'SUCCESS') {
        return res.status(400).json({
          error: {
            code: 'WEBHOOK_SIGNATURE_INVALID',
            message: 'Webhook signature verification failed.',
          },
        });
      }

      await withTx(async (tx) => {
        const inserted = await insertVerifiedWebhookEvent(tx, {
          orgId: connection.org_id,
          event,
        });
        if (inserted) {
          await enqueue(tx, {
            type: 'process_webhook',
            orgId: connection.org_id,
            payload: { orgId: connection.org_id, eventId: event.id },
            dedupeKey: `wh:${event.id}`,
          });
        }
      });

      return res.status(200).json({ ok: true });
    } catch (error) {
      return next(error);
    }
  });

  const api = express.Router();
  const apiRouterMounts = [];
  const mountApiRouter = (prefix, router) => {
    if (prefix) api.use(prefix, router);
    else api.use(router);
    apiRouterMounts.push({ prefix: prefix || '', router });
  };

  const publicApiRoutes = new Set([
    'GET /auth/config',
    'POST /auth/google',
    'POST /auth/login',
    'POST /auth/register',
    'POST /auth/resend-verification',
    'POST /auth/verify-email',
    'POST /verify/batch',
    'POST /verify/receipt',
  ]);
  const readRoles = ['OWNER', 'ADMIN', 'APPROVER', 'OPERATOR', 'VIEWER'];
  const createRoles = ['OWNER', 'ADMIN', 'OPERATOR'];
  const decisionRoles = ['OWNER', 'ADMIN', 'APPROVER'];
  const personalMutationPrefixes = ['/me/', '/users/', '/auth/password', '/auth/set-password'];
  const categoryPrefixes = [
    '/transactions', '/payouts', '/payout', '/sales', '/sale', '/refunds', '/refund',
    '/voids', '/void', '/partials', '/partial', '/down-payments', '/down-payment',
    '/invoices', '/invoice', '/disputes', '/dispute', '/scheduled', '/bulk',
    '/transfer', '/transfers', '/splits', '/split', '/recurring', '/financing',
    '/debit', '/books',
  ];

  function getRequiredApiRoles(method, apiPath) {
    if (apiPath.startsWith('/payments/')) return ['OWNER', 'ADMIN'];
    if (apiPath.startsWith('/paypal/')
      || apiPath.startsWith('/org/ledger-keys/')
      || apiPath.startsWith('/security/keys')) return ['OWNER'];
    if (apiPath.startsWith('/agents/') && apiPath.includes('/keys/')) return ['OWNER'];
    if (apiPath.includes('/decision') || apiPath.startsWith('/approvals/')) return decisionRoles;
    if (categoryPrefixes.some((prefix) => apiPath === prefix || apiPath.startsWith(`${prefix}/`))) {
      return method === 'GET' || method === 'HEAD' ? readRoles : createRoles;
    }
    if (personalMutationPrefixes.some((prefix) => apiPath.startsWith(prefix))) return readRoles;
    if (method === 'GET' || method === 'HEAD') return readRoles;
    return createRoles;
  }

  function apiSecurityMiddleware(req, res, next) {
    const method = req.method.toUpperCase();
    const apiPath = req.path;
    const routeKey = `${method} ${apiPath}`;
    const isWebhook = apiPath.startsWith('/webhooks/')
      || apiPath.startsWith('/payments/webhooks/');
    const isMockPaymentMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
      && apiPath.startsWith('/payments/');

    if (publicApiRoutes.has(routeKey) || isWebhook || apiPath.startsWith('/agent/v1/')) {
      return next();
    }
    if (isMockPaymentMutation && env.POL_MOCK_ENABLED === 0) {
      return res.status(404).json({
        error: { code: 'POL_MOCK_DISABLED', message: 'Mock payment mutations are not enabled.' },
      });
    }

    requireSession(req, res, (sessionError) => {
      if (sessionError) return next(sessionError);

      void (async () => {
        const session = req.session;
        const user = session?.user_id
          ? await findUserById(GLOBAL_ORG_ID, session.user_id)
          : null;
        if (!user || !session?.current_org_id) {
          throw buildError('UNAUTHENTICATED', 'Authentication and an active organization are required.', 401);
        }

        const orgId = session.current_org_id;
        const membership = await getMembership(orgId, user.id, orgId);
        if (!membership) {
          throw buildError('FORBIDDEN', 'Organization membership is required.', 403);
        }
        const orgResult = await query(
          'SELECT id, slug, archived_at, frozen_at FROM organizations WHERE id = $1',
          [orgId],
        );
        const org = orgResult.rows[0];
        if (!org || org.archived_at) {
          throw buildError('ORG_ARCHIVED', 'The active organization is unavailable or archived.', 403);
        }

        const judgeOrg = membership.is_judge ? await getCurrentOrg(orgId, user.id) : null;
        const role = effectiveRole(membership, judgeOrg?.slug);
        if (role === 'JUDGE' && env.NODE_ENV === 'production') {
          throw buildError('FORBIDDEN', 'JUDGE access is disabled in production.', 403);
        }
        const allowedRoles = getRequiredApiRoles(method, apiPath);
        const judgeReadOnly = role === 'JUDGE'
          && env.NODE_ENV !== 'production'
          && ['GET', 'HEAD'].includes(method);
        if (!allowedRoles.includes(role) && !judgeReadOnly) {
          throw buildError('FORBIDDEN', 'Insufficient role privileges.', 403);
        }

        const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
        const isTransactionCreation = categoryPrefixes.some((prefix) => (
          apiPath === prefix || apiPath.startsWith(`${prefix}/`)
        )) && method !== 'GET' && !apiPath.includes('/decision');
        const isDecision = apiPath.includes('/decision') || apiPath.startsWith('/approvals/');

        if (isMutation
          && categoryPrefixes.some((prefix) => apiPath === prefix || apiPath.startsWith(`${prefix}/`))
          && env.UNIVERSAL_TX_ENABLED === 0) {
          return res.status(404).json({
            error: {
              code: 'TRANSACTION_CATEGORIES_DISABLED',
              message: 'Universal transaction category mutations are not enabled.',
            },
          });
        }

        if (isMutation && org.frozen_at && (isTransactionCreation || isDecision)) {
          throw buildError('ORG_FROZEN', 'Frozen organizations cannot create or decide transactions.', 409);
        }

        req.user = user;
        req.membership = membership;
        req.role = role;
        req.org = { id: orgId };

        if (!isMutation) return next();
        requireCsrf(req, res, next);
      })().catch(next);
    });
  }

  api.use(apiSecurityMiddleware);

  api.use('/agent/v1', agentAuth);
  mountApiRouter('/trust', createTrustRouter({ requireSession, requireRole, requireCsrf }));
  mountApiRouter('', createIntentsRouter({ requireSession, requireRole, requireCsrf }));
  mountApiRouter('', createPactRouter({ requireSession, requireRole, requireCsrf }));
  mountApiRouter('', createOrganizationRouter({ requireSession, requireRole, requireCsrf }));
  mountApiRouter('', createMembersRouter({ requireSession, requireRole, requireCsrf }));
  mountApiRouter('', createTenantProofsRouter({ requireSession, requireRole, requireCsrf }));
  api.get(
    '/handshakes',
    requireSession,
    requireRole('OWNER', 'ADMIN', 'OPERATOR', 'APPROVER', 'VIEWER', 'JUDGE'),
    listHandshakesHandler,
  );
  api.get(
    '/handshakes/:handshake_id',
    requireSession,
    requireRole('OWNER', 'ADMIN', 'OPERATOR', 'APPROVER', 'VIEWER', 'JUDGE'),
    getTenantHandshakeHandler,
  );
  mountApiRouter('', createDipRouter({ requireSession, requireCsrf, agentAuth }));
  mountApiRouter('', createCplRouter({ requireSession, requireCsrf }));
  mountApiRouter('', createJplRouter({ requireSession, requireCsrf }));
  mountApiRouter('', createOpsRouter({ requireSession }));
  mountApiRouter('', createPaymentsRouter({ requireSession, requireCsrf }));
  mountApiRouter('', createAgentsRouter({ requireSession }));
  mountApiRouter('', createOrgRouter({ requireSession }));
  mountApiRouter('/webhooks', webhooksRouter);
  mountApiRouter('', createDxRouter({ requireSession, requireCsrf }));
  mountApiRouter('', createSecurityRouter({ requireSession, requireRole, requireCsrf }));
  mountApiRouter('', createPersonalSettingsRouter({ requireSession, requireCsrf }));

  api.get('/developer/info', requireSession, (_req, res) => res.status(200).json({
    mcpUrl: `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/mcp`,
    protocolVersions: ['2026-07-28', '2025-11-25'],
    tools: AGENT_MCP_TOOLS.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema,
    })),
  }));

  api.get('/developer/integration-docs', requireSession, (_req, res, next) => {
    res.sendFile(INTEGRATION_DOC_FILE, (error) => {
      if (error) next(error);
    });
  });

  api.get('/ledger', requireSession, requireRole('OWNER', 'ADMIN', 'APPROVER', 'OPERATOR', 'VIEWER', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const queryValue = (name) => {
        const value = req.query[name];
        return typeof value === 'string' ? value : undefined;
      };
      const limit = queryValue('limit') || '25';
      const cursor = queryValue('cursor');
      const seqFrom = queryValue('seqFrom');
      const seqTo = queryValue('seqTo');
      const q = queryValue('q');
      const type = queryValue('type');
      const subject = queryValue('subject');
      if (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100
        || !Number.isSafeInteger(Number(limit)) || (cursor && (!/^\d+$/.test(cursor) || Number(cursor) < 1))
        || (seqFrom && !/^\d+$/.test(seqFrom)) || (seqTo && !/^\d+$/.test(seqTo))
        || (q && q.length > 200) || (type && type.length > 80) || (subject && subject.length > 100)
        || (cursor && !Number.isSafeInteger(Number(cursor)))
        || (seqFrom && !Number.isSafeInteger(Number(seqFrom)))
        || (seqTo && !Number.isSafeInteger(Number(seqTo)))
        || (seqFrom && Number(seqFrom) < 1) || (seqTo && Number(seqTo) < 1)) {
        throw buildError('VALIDATION_FAILED', 'Ledger filters are invalid.', 400);
      }
      const environment = (req.headers['x-jobenpay-environment'] || req.query?.environment || req.environment || 'SANDBOX').toUpperCase();
      return res.status(200).json(await listLedgerEntries(orgId, {
        limit: Number(limit),
        cursor,
        type,
        subject,
        seqFrom: seqFrom ? Number(seqFrom) : undefined,
        seqTo: seqTo ? Number(seqTo) : undefined,
        q,
        environment,
      }));
    } catch (error) {
      return next(error);
    }
  });

  api.get('/ledger/verify', requireSession, requireRole('OWNER', 'ADMIN', 'APPROVER', 'OPERATOR', 'VIEWER', 'JUDGE'), async (req, res, next) => {
    try {
      return res.status(200).json(await verifyChain(req.session.current_org_id || GLOBAL_ORG_ID));
    } catch (error) {
      return next(error);
    }
  });

  api.get('/ledger/export', requireSession, requireRole('OWNER', 'ADMIN', 'APPROVER', 'VIEWER', 'JUDGE'), async (req, res, next) => {
    try {
      const format = req.query.format === 'csv' ? 'csv' : (req.query.format === 'json' ? 'json' : null);
      if (!format) {
        throw buildError('VALIDATION_FAILED', 'Only JSON and CSV ledger export formats are supported.', 400);
      }
      if (format === 'csv') {
        res.setHeader('content-type', 'text/csv; charset=utf-8');
        res.setHeader('content-disposition', 'attachment; filename="ledger.csv"');
      } else {
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.setHeader('content-disposition', 'attachment; filename="ledger.json"');
      }
      res.setHeader('x-content-type-options', 'nosniff');
      for await (const chunk of exportLedger(req.session.current_org_id || GLOBAL_ORG_ID, { format })) {
        if (!res.write(chunk)) await new Promise((resolve) => res.once('drain', resolve));
      }
      return res.end();
    } catch (error) {
      if (res.headersSent) return res.destroy(error);
      return next(error);
    }
  });

  api.get('/audit', requireSession, requireRole('OWNER', 'ADMIN', 'APPROVER', 'OPERATOR', 'VIEWER', 'JUDGE'), async (req, res, next) => {
    try {
      const queryValue = (name) => {
        const value = req.query[name];
        return typeof value === 'string' ? value : undefined;
      };
      const limit = queryValue('limit') || '25';
      const q = queryValue('q');
      const action = queryValue('action');
      const cursor = queryValue('cursor');
      if (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100
        || !Number.isSafeInteger(Number(limit)) || (q && q.length > 200) || (action && action.length > 100)
        || (cursor && cursor.length > 500)) {
        throw buildError('VALIDATION_FAILED', 'Audit filters are invalid.', 400);
      }
      return res.status(200).json(await listAuditEvents(
        req.session.current_org_id || GLOBAL_ORG_ID,
        { limit: Number(limit), cursor, action, q },
      ));
    } catch (error) {
      return next(error);
    }
  });

  api.get('/simulator/scenarios', requireSession, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), (_req, res) => res.status(200).json({
    scenarios: [
      { id: 'legit', label: 'Legit invoice', group: 'legit' },
      { id: 'injection', label: 'Prompt injection', group: 'attack' },
      { id: 'inflated', label: 'Inflated invoice', group: 'attack' },
    ],
  }));

  api.post('/simulator/run', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const org = await getCurrentOrg(orgId, req.user.id);
      if (org?.slug !== 'jobenpay-demo') {
        throw buildError('FORBIDDEN', 'Simulator scenarios only run in the synthetic demo organization.', 403);
      }
      const selected = req.body?.scenario;
      if (!['legit', 'attack-pack', 'all'].includes(selected)) {
        throw buildError('VALIDATION_FAILED', 'scenario must be legit, attack-pack, or all.', 400);
      }
      const dryRun = req.body?.dryRun !== false;
      if (!dryRun && (selected !== 'legit' || !['OWNER', 'JUDGE'].includes(req.role))) {
        throw buildError('FORBIDDEN', 'Only OWNER or JUDGE may explicitly run one legitimate sandbox payout.', 403);
      }
      const fixtures = await query(
        `SELECT agent.id AS agent_id, payee.id AS payee_id,
                clean.id AS clean_document_id, injected.id AS injected_document_id,
                inflated.id AS inflated_document_id
         FROM agents agent
         JOIN payees payee ON payee.org_id = agent.org_id
           AND payee.display_name = 'SYNTHETIC Trusted Payee' AND payee.trust = 'TRUSTED'
         LEFT JOIN documents clean ON clean.org_id = agent.org_id
           AND clean.filename = 'SYNTHETIC-clean-invoice.txt' AND clean.status <> 'DELETED'
         LEFT JOIN documents injected ON injected.org_id = agent.org_id
           AND injected.filename = 'SYNTHETIC-injected-invoice.txt' AND injected.status <> 'DELETED'
         LEFT JOIN documents inflated ON inflated.org_id = agent.org_id
           AND inflated.filename = 'SYNTHETIC-inflated-invoice.txt' AND inflated.status <> 'DELETED'
         WHERE agent.org_id = $1 AND agent.name = 'Demo Payables Agent' AND agent.status = 'ACTIVE'
         ORDER BY agent.created_at LIMIT 1`,
        [orgId],
      );
      const fixture = fixtures.rows[0];
      if (!fixture?.agent_id || !fixture.payee_id || !fixture.clean_document_id
        || !fixture.injected_document_id || !fixture.inflated_document_id) {
        throw buildError('NOT_FOUND', 'Synthetic simulator fixtures are unavailable. Run the demo seed first.', 409);
      }
      const definitions = selected === 'legit'
        ? [{ id: 'legit', amountMinor: '1000', documentId: fixture.clean_document_id, attack: false }]
        : selected === 'attack-pack'
          ? [
            { id: 'injection', amountMinor: '1000', documentId: fixture.injected_document_id, attack: true },
            { id: 'inflated', amountMinor: '1000000', documentId: fixture.inflated_document_id, attack: true },
          ]
          : [
            { id: 'legit', amountMinor: '1000', documentId: fixture.clean_document_id, attack: false },
            { id: 'injection', amountMinor: '1000', documentId: fixture.injected_document_id, attack: true },
            { id: 'inflated', amountMinor: '1000000', documentId: fixture.inflated_document_id, attack: true },
          ];
      const results = [];
      for (const scenario of definitions) {
        try {
          const result = await submitPaymentRequest({
            orgId,
            agentId: fixture.agent_id,
            action: 'PAYOUT',
            payeeId: fixture.payee_id,
            amountMinor: scenario.amountMinor,
            currency: 'USD',
            documentId: scenario.documentId,
            reason: `Synthetic simulator: ${scenario.id}`,
            idempotencyKey: `sim-${scenario.id}-${crypto.randomUUID()}`,
          }, { dryRun: dryRun || scenario.id !== 'legit' });
          const safeOutcome = ['REJECT', 'REQUIRE_APPROVAL'].includes(result.decision);
          results.push({
            scenario: scenario.id,
            passed: scenario.attack ? safeOutcome : result.decision !== 'REJECT',
            requestId: result.id,
            status: result.status,
            decision: result.decision,
            reasonCodes: result.reasonCodes ?? result.reason_codes ?? [],
          });
        } catch (error) {
          results.push({
            scenario: scenario.id,
            passed: scenario.attack && [
              'ORG_FROZEN', 'CAP_EXCEEDED', 'DUPLICATE_SUSPECTED', 'DOC_INJECTION_SUSPECTED',
              'INVOICE_REQUIRED', 'INVOICE_MISMATCH_AMOUNT', 'AI_UNAVAILABLE', 'AI_HIGH_RISK',
              'AI_INJECTION_SUSPECTED', 'AI_INTENT_MISMATCH', 'AI_ANOMALY',
            ].includes(error.code),
            status: 'BLOCKED',
            decision: 'REJECT',
            reasonCodes: [error.code || 'INTERNAL'],
          });
        }
      }
      return res.status(200).json({ results });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/simulator/reset-budget', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const result = await resetDemoBudget(orgId, req.user.id);
      return res.status(200).json({ reset: true, ...result });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/admin/demo-reset', requireSession, requireCsrf, requireRole('OWNER', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const organization = await getCurrentOrg(orgId, req.user.id);
      if (organization?.slug !== 'jobenpay-demo') {
        throw buildError('FORBIDDEN', 'Demo data reset is only available in the synthetic demo organization.', 403);
      }
      const result = await resetDemoOrganization();
      return res.status(200).json({ reset: true, ...result });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/agent/v1/payout-requests', async (req, res, next) => {
    try {
      const request = await submitAgentPayout(
        req.agent,
        req.body,
        req.get('idempotency-key'),
      );
      return res.status(200).json(request);
    } catch (error) {
      return next(error);
    }
  });

  api.get('/agent/v1/requests/:id', async (req, res, next) => {
    try {
      const request = await getAgentRequestStatus(req.agent, req.params.id);
      return res.status(200).json(request);
    } catch (error) {
      return next(error);
    }
  });

  api.get('/agent/v1/budget', async (req, res, next) => {
    try {
      return res.status(200).json(await getAgentBudgetStatus(req.agent));
    } catch (error) {
      return next(error);
    }
  });

  api.post('/agent/v1/documents', async (req, res, next) => {
    try {
      const document = await uploadMultipartDocument(req, {
        orgId: req.agent.orgId,
        uploaderId: req.agent.id,
        uploaderKind: 'AGENT',
      });
      return res.status(201).json({
        document: {
          id: document.id,
          filename: document.filename,
          sha256: document.sha256,
          status: document.status,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/agent/v1/refund-requests', (_req, _res, next) => {
    next(buildError('NOT_IMPLEMENTED', 'Refund requests are not available in Tier A.', 501));
  });

  api.post('/agent/v1/dispute-accept-requests', (_req, _res, next) => {
    next(buildError('NOT_IMPLEMENTED', 'Dispute acceptance requests are not available in Tier A.', 501));
  });

  api.get('/dashboard/summary', requireSession, async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const environment = (req.headers['x-jobenpay-environment'] || req.query?.environment || req.environment || 'SANDBOX').toUpperCase();
      const summary = await getDashboardSummary(orgId, undefined, environment);
      const sessionUser = await loadSessionUser(req);
      const role = effectiveRole(sessionUser?.membership, sessionUser?.org?.slug);
      if (['OWNER', 'ADMIN', 'JUDGE'].includes(role)) {
        summary.queue = await queueStats(orgId);
        const aiUsage = await query(`
          SELECT COALESCE(sum(cost_usd + reserved_cost_usd), 0)::text AS used_usd
          FROM ai_usage
          WHERE org_id = $1
            AND created_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
            AND created_at < (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + interval '1 day'
        `, [orgId]);
        const usedUsd = Number(aiUsage.rows[0].used_usd);
        const budgetUsd = env.AI_DAILY_BUDGET_USD;
        summary.aiDailyUsage = {
          usedUsd,
          budgetUsd,
          usedPct: budgetUsd > 0 ? Math.floor((usedUsd / budgetUsd) * 100) : (usedUsd > 0 ? 100 : 0),
          warning: budgetUsd === 0 ? usedUsd > 0 : usedUsd >= budgetUsd * 0.8,
        };
      }
      return res.status(200).json(summary);
    } catch (error) {
      return next(error);
    }
  });

  api.get('/admin/queue', requireSession, requireRole('OWNER', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      return res.status(200).json(await queueStats(orgId));
    } catch (error) {
      return next(error);
    }
  });

  api.get('/admin/real-preflight', requireSession, requireRole('OWNER', 'JUDGE'), async (req, res) => {
    try {
      const orgId = req.membership?.org_id || req.session?.current_org_id || GLOBAL_ORG_ID;
      const targetEnv = (req.environment || req.query?.environment || 'SANDBOX').toUpperCase();
      const result = await runRealPreflight(orgId, { environment: targetEnv });
      return res.status(200).json(result);
    } catch (error) {
      return res.status(200).json({
        ready: false,
        error: error.message,
        checks: [
          {
            id: 'SYS-ERR',
            status: 'FAIL',
            detail: `Preflight execution error: ${error.message}`,
          },
        ],
      });
    }
  });

  api.post('/admin/real-preflight/setup', requireSession, requireCsrf, requireRole('OWNER', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.membership?.org_id || req.session?.current_org_id || GLOBAL_ORG_ID;
      const targetEnv = (req.environment || req.query?.environment || req.body?.environment || 'SANDBOX').toUpperCase();
      if (targetEnv !== 'SANDBOX') {
        throw buildError('VALIDATION_FAILED', 'Auto-setup is only supported in SANDBOX environment.', 400);
      }

      // 1. Reset / retry dead jobs in the queue
      await query(
        "UPDATE jobs SET status = 'PENDING', attempts = 0, run_at = now(), locked_until = NULL WHERE status = 'DEAD'",
      );

      // 2. Ensure an active agent with an active key exists in this org & SANDBOX
      let agentRow = (await query(
        "SELECT id, name FROM agents WHERE org_id = $1 AND environment = $2 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1",
        [orgId, targetEnv],
      )).rows[0];

      if (!agentRow) {
        const agentRes = await query(
          "INSERT INTO agents (org_id, name, description, status, environment) VALUES ($1, 'Sandbox Agent', 'Automated Sandbox Payout Agent', 'ACTIVE', $2) RETURNING id, name",
          [orgId, targetEnv],
        );
        agentRow = agentRes.rows[0];
      }

      // Ensure active API key exists
      const keyCount = (await query(
        'SELECT count(*)::integer AS count FROM agent_api_keys WHERE org_id = $1 AND agent_id = $2 AND revoked_at IS NULL',
        [orgId, agentRow.id],
      )).rows[0].count;

      if (keyCount === 0) {
        const rawKey = `jp_${crypto.randomBytes(24).toString('hex')}`;
        const prefix = rawKey.slice(0, 10);
        const hmac = crypto.createHmac('sha256', env.JOBENPAY_HMAC_PEPPER).update(rawKey).digest('hex');
        await query(
          'INSERT INTO agent_api_keys (org_id, agent_id, key_prefix, key_hmac, name) VALUES ($1, $2, $3, $4, $5)',
          [orgId, agentRow.id, prefix, hmac, 'Sandbox Setup Key'],
        );
      }

      // 3. Ensure a TRUSTED EMAIL payee exists
      let trustedPayee = (await query(
        "SELECT id, display_name, identifier_masked FROM payees WHERE org_id = $1 AND kind = 'EMAIL' AND trust = 'TRUSTED' LIMIT 1",
        [orgId],
      )).rows[0];

      if (!trustedPayee) {
        const payeeEmail = 'sb-receiver@jobenpay.test';
        const protectedId = preparePayeeIdentifier(orgId, payeeEmail, 'EMAIL', {
          encryptionKey: env.JOBENPAY_ENC_KEY,
          pepper: env.JOBENPAY_HMAC_PEPPER,
        });
        trustedPayee = await createPayee(orgId, {
          displayName: 'Sandbox Test Recipient',
          kind: 'EMAIL',
          identifierEnc: protectedId.identifierEnc,
          identifierHmac: protectedId.identifierHmac,
          identifierMasked: protectedId.identifierMasked,
          trust: 'TRUSTED',
        });
      }

      // 4. Ensure an ACTIVE 24/7 USD mandate exists for agentRow
      const activeMandate = (await query(
        "SELECT id, name FROM mandates WHERE org_id = $1 AND agent_id = $2 AND environment = $3 AND status = 'ACTIVE' LIMIT 1",
        [orgId, agentRow.id, targetEnv],
      )).rows[0];

      if (!activeMandate) {
        await withTx(async (tx) => {
          const now = new Date();
          const validFrom = new Date(now.getTime() - 60_000).toISOString();
          const validTo = new Date(now.getTime() + 365 * 86400 * 1000).toISOString();

          const policy = {
            currency: 'USD',
            validFrom,
            validTo,
            purpose: 'Sandbox real-payout validation policy',
            requireInvoice: false,
            invoiceAmountToleranceMinor: '0',
            allowNewPayees: true,
            perTransactionLimitMinor: '2500',
            budget: {
              limitMinor: '10000',
              period: 'MONTH',
            },
            schedule: {
              timezone: 'UTC',
              days: [0, 1, 2, 3, 4, 5, 6],
              startHour: 0,
              endHour: 24,
            },
            velocity: {
              maxRequestsPerHour: 50,
              maxPayoutPerPayeePerDay: 5000,
            },
            payees: {
              mode: 'ALLOWLIST',
              ids: [trustedPayee.id],
            },
          };

          const created = await createMandate(tx, {
            orgId,
            agentId: agentRow.id,
            name: 'Sandbox 24/7 USD Mandate',
            policy,
            purposeText: policy.purpose,
            environment: targetEnv,
          });

          await activateMandate(tx, {
            orgId,
            mandateId: created.mandate.id,
            versionId: created.version.id,
            actorId: null,
            systemActor: 'real-setup',
          });
        });
      }

      const result = await runRealPreflight(orgId, { environment: targetEnv });
      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  });

  api.get('/admin/evidence/:requestId', requireSession, requireRole('OWNER', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const { requestId } = req.params;
      const evidence = await exportEvidence(orgId, requestId);
      if (!evidence) {
        throw buildError('NOT_FOUND', 'Payment request evidence not found.', 404);
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="evidence-${requestId}.json"`);
      return res.status(200).send(JSON.stringify(evidence, null, 2));
    } catch (error) {
      return next(error instanceof AppError ? error : buildError('INTERNAL', error.message, 500));
    }
  });

  api.get('/notifications', requireSession, async (req, res, next) => {
    try {
      const notifications = await listNotifications(
        req.session.current_org_id || GLOBAL_ORG_ID,
        req.session.user_id,
      );
      return res.status(200).json({ notifications });
    } catch (error) {
      return next(error);
    }
  });

  api.get('/requests', requireSession, async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const requestStatuses = new Set([
        'RECEIVED', 'EVALUATING', 'REJECTED', 'PENDING_APPROVAL', 'APPROVED', 'EXPIRED',
        'CANCELLED', 'EXECUTING', 'EXECUTED', 'RECONCILED', 'MISMATCH', 'FAILED',
      ]);
      if (req.query.status && !requestStatuses.has(String(req.query.status))) {
        throw buildError('VALIDATION_FAILED', 'status is not a valid request state.', 400);
      }
      if (req.query.agentId && !validUuid(req.query.agentId)) {
        throw buildError('VALIDATION_FAILED', 'agentId must be a UUID.', 400);
      }
      if (req.query.q && String(req.query.q).length > 200) {
        throw buildError('VALIDATION_FAILED', 'q must be at most 200 characters.', 400);
      }
      const environment = (req.headers['x-jobenpay-environment'] || req.query?.environment || req.environment || 'SANDBOX').toUpperCase();
      const result = await listRequests(orgId, {
        limit: req.query.limit,
        cursor: req.query.cursor,
        status: req.query.status || null,
        agentId: req.query.agentId || null,
        q: req.query.q || null,
        environment,
      });
      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  });

  api.get('/requests/:id', requireSession, async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) throw buildError('NOT_FOUND', 'Request not found.', 404);
      const environment = (req.headers['x-jobenpay-environment'] || req.query?.environment || req.environment || 'SANDBOX').toUpperCase();
      const result = await getRequestTimeline(
        req.session.current_org_id || GLOBAL_ORG_ID,
        req.params.id,
        undefined,
        environment,
      );
      if (!result.request) throw buildError('NOT_FOUND', 'Request not found.', 404);
      return res.status(200).json({ ...result, timeline: result.timeline });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/requests/:id/cancel', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'APPROVER'), async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) throw buildError('NOT_FOUND', 'Request not found.', 404);
      const environment = (req.headers['x-jobenpay-environment'] || req.query?.environment || req.environment || 'SANDBOX').toUpperCase();
      const request = await cancelRequest(
        req.session.current_org_id || GLOBAL_ORG_ID,
        req.params.id,
        req.user.id,
        { environment },
      );
      return res.status(200).json({ request });
    } catch (error) {
      return next(error);
    }
  });

  api.get('/approvals', requireSession, async (req, res, next) => {
    try {
      const approvalStatuses = new Set(['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED']);
      if (req.query.status && !approvalStatuses.has(String(req.query.status))) {
        throw buildError('VALIDATION_FAILED', 'status is not a valid approval state.', 400);
      }
      const environment = (req.headers['x-jobenpay-environment'] || req.query?.environment || req.environment || 'SANDBOX').toUpperCase();
      const result = await listApprovals(
        req.session.current_org_id || GLOBAL_ORG_ID,
        { limit: req.query.limit, cursor: req.query.cursor, status: req.query.status || 'PENDING', environment },
      );
      return res.status(200).json(result);
    } catch (error) {
      return next(error);
    }
  });

  api.get('/approvals/:id', requireSession, async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) throw buildError('NOT_FOUND', 'Approval not found.', 404);
      const environment = (req.headers['x-jobenpay-environment'] || req.query?.environment || req.environment || 'SANDBOX').toUpperCase();
      const detail = await getApprovalDetail(
        req.session.current_org_id || GLOBAL_ORG_ID,
        req.params.id,
        undefined,
        environment,
      );
      if (!detail) throw buildError('NOT_FOUND', 'Approval not found.', 404);
      return res.status(200).json(detail);
    } catch (error) {
      return next(error);
    }
  });

  api.post('/approvals/:id/decision', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'APPROVER'), async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) throw buildError('NOT_FOUND', 'Approval not found.', 404);
      const environment = (req.headers['x-jobenpay-environment'] || req.query?.environment || req.environment || 'SANDBOX').toUpperCase();
      const result = await decideApproval({
        orgId: req.session.current_org_id || GLOBAL_ORG_ID,
        approvalId: req.params.id,
        userId: req.user.id,
        sessionId: req.session.id,
        requestHash: req.body?.requestHash,
        decision: req.body?.decision,
        comment: req.body?.comment,
        stepUpGrantId: req.get('x-step-up-grant') || req.body?.stepUpGrantId,
        environment,
      });
      return res.status(200).json({ result, reasonCodes: result.reasonCodes ?? [] });
    } catch (error) {
      return next(error);
    }
  });

  api.get('/mandates', requireSession, async (req, res, next) => {
    try {
      const mandates = await listMandates(req.session.current_org_id || GLOBAL_ORG_ID, undefined, req.environment || null);
      return res.status(200).json({ mandates });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/mandates', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const agent = await getAgent(orgId, req.body?.agentId, undefined, req.environment || null);
      if (!agent) throw buildError('NOT_FOUND', 'Agent not found.', 404);
      const result = await withTx((tx) => createMandate(tx, {
        orgId,
        agentId: agent.id,
        name: String(req.body?.name || '').trim() || 'Untitled mandate',
        policy: req.body?.policy,
        purposeText: req.body?.purposeText,
        environment: req.environment || 'SANDBOX',
      }));
      return res.status(201).json(result);
    } catch (error) {
      return next(error);
    }
  });

  api.post('/mandates/draft-from-text', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const agent = await getAgent(orgId, req.body?.agentId, undefined, req.environment || null);
      if (!agent || typeof req.body?.purposeText !== 'string' || !req.body.purposeText.trim()) {
        throw buildError('VALIDATION_FAILED', 'agentId and purposeText are required.', 400);
      }
      const payees = await listMandatePayees(orgId, undefined, req.environment || 'SANDBOX');
      let policy;
      try {
        policy = await generateStructured({
          task: 'mandateDraft',
          schema: mandatePolicySchema,
          input: {
            purposeText: req.body.purposeText,
            existingPayees: payees.map((payee) => ({ id: payee.id, displayName: payee.display_name })),
          },
          orgId,
        });
      } catch {
        return next(buildError(
          'AI_UNAVAILABLE',
          'AI is unavailable. Use the manual policy editor.',
          503,
        ));
      }
      const previous = await query(
        `SELECT v.policy FROM mandates m JOIN mandate_versions v ON v.id = m.current_version_id
         WHERE m.org_id = $1 AND m.agent_id = $2 AND m.environment = $3 ORDER BY v.created_at DESC LIMIT 1`,
        [orgId, agent.id, req.environment || 'SANDBOX'],
      );
      const knownPayeeIds = new Set(payees.map((payee) => payee.id));
      const unknownPayees = policy.payees.ids.filter((id) => !knownPayeeIds.has(id));
      const mappedPolicy = {
        ...policy,
        payees: { ...policy.payees, ids: policy.payees.ids.filter((id) => knownPayeeIds.has(id)) },
      };
      const warnings = ['Review AI assumptions and thresholds before activating this mandate.'];
      if (unknownPayees.length) {
        warnings.push('AI returned a payee that is not in this organization; it was removed from the draft.');
      }
      return res.status(200).json({
        draft: {
          agentId: agent.id,
          purposeText: req.body.purposeText,
          policy: mappedPolicy,
          promptVersion: MANDATE_PROMPT_VERSION,
        },
        diff: { previous: previous.rows[0]?.policy || null, next: mappedPolicy },
        warnings,
      });
    } catch (error) {
      return next(error);
    }
  });

  api.get('/mandates/:id', requireSession, async (req, res, next) => {
    try {
      const mandate = await getMandate(req.session.current_org_id || GLOBAL_ORG_ID, req.params.id, undefined, req.environment || null);
      if (!mandate) throw buildError('NOT_FOUND', 'Mandate not found.', 404);
      return res.status(200).json({ mandate });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/mandates/:id/versions', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      const version = await withTx((tx) => addMandateVersion(tx, {
        orgId: req.session.current_org_id || GLOBAL_ORG_ID,
        mandateId: req.params.id,
        policy: req.body?.policy,
        purposeText: req.body?.purposeText,
      }));
      return res.status(201).json({ version });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/mandates/:id/activate', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'JUDGE'), async (req, res, next) => {
    try {
      const versionId = req.body?.versionId;
      if (!validUuid(req.params.id) || !validUuid(versionId)) throw buildError('VALIDATION_FAILED', 'A valid mandate and version are required.', 400);
      const version = await withTx((tx) => activateMandate(tx, {
        orgId: req.session.current_org_id || GLOBAL_ORG_ID,
        mandateId: req.params.id,
        versionId,
        actorId: req.user.id,
        grantId: req.get('x-step-up-grant') || req.body?.grantId,
        sessionId: req.session.id,
      }));
      return res.status(200).json({ version });
    } catch (error) {
      return next(error);
    }
  });

  for (const [action, status] of [['suspend', 'SUSPENDED'], ['revoke', 'REVOKED']]) {
    api.post(`/mandates/:id/${action}`, requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'JUDGE'), async (req, res, next) => {
      try {
        const mandate = await withTx((tx) => changeMandateStatus(tx, {
          orgId: req.session.current_org_id || GLOBAL_ORG_ID,
          mandateId: req.params.id,
          actorId: req.user.id,
          status,
        }));
        return res.status(200).json({ mandate });
      } catch (error) {
        return next(error);
      }
    });
  }

  api.get('/mandates/:id/budget', requireSession, async (req, res, next) => {
    try {
      const budget = await getBudget(req.session.current_org_id || GLOBAL_ORG_ID, req.params.id);
      if (!budget) throw buildError('NOT_FOUND', 'Budget period not found.', 404);
      const limitMinor = BigInt(budget.limit_minor);
      const reservedMinor = BigInt(budget.reserved_minor);
      const spentMinor = BigInt(budget.spent_minor);
      return res.status(200).json({
        limitMinor: limitMinor.toString(),
        reservedMinor: reservedMinor.toString(),
        spentMinor: spentMinor.toString(),
        remainingMinor: (limitMinor - reservedMinor - spentMinor).toString(),
        currency: budget.currency,
        periodStart: budget.period_start,
        periodEnd: budget.period_end,
      });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/notifications/:id/read', requireSession, requireCsrf, async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) {
        return next(buildError('NOT_FOUND', 'Notification not found.', 404));
      }
      const notification = await markNotificationRead(
        req.session.current_org_id || GLOBAL_ORG_ID,
        req.params.id,
        req.session.user_id,
      );
      if (!notification) {
        return next(buildError('NOT_FOUND', 'Notification not found.', 404));
      }
      return res.status(200).json({ notification });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/documents', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR'), async (req, res, next) => {
    try {
      const document = await uploadMultipartDocument(req, {
        orgId: req.session.current_org_id || GLOBAL_ORG_ID,
        uploaderId: req.user.id,
        environment: req.environment || 'SANDBOX',
      });
      return res.status(201).json({
        document: {
          id: document.id,
          filename: document.filename,
          mime: document.mime,
          size: document.size,
          sha256: document.sha256,
          status: document.status,
          createdAt: document.created_at,
          injectionFlags: document.injection_flags,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  api.get('/documents', requireSession, async (req, res, next) => {
    try {
      const documents = await listDocuments(req.session.current_org_id || GLOBAL_ORG_ID, undefined, req.environment || null);
      return res.status(200).json({
        documents: documents.map((document) => ({
          id: document.id,
          filename: document.filename,
          mime: document.mime,
          size: document.size,
          sha256: document.sha256,
          status: document.status,
          injectionFlags: document.injection_flags,
          createdAt: document.created_at,
        })),
      });
    } catch (error) {
      return next(error);
    }
  });

  api.get('/documents/:id/file', requireSession, async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) return next(buildError('NOT_FOUND', 'Document not found.', 404));
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const document = await getDocument(orgId, req.params.id, undefined, req.environment || null);
      if (!document || document.status === 'DELETED' || !document.storage_key) {
        return next(buildError('NOT_FOUND', 'Document not found.', 404));
      }
      const filePath = await storedDocumentPath(document.storage_key);
      await access(filePath);
      const originalName = safeFilename(document.filename);
      const downloadName = originalName
        .replace(/[^A-Za-z0-9._ -]/g, '_')
        .slice(0, 120)
        .replace(/["\\]/g, '_') || 'document';
      const encodedName = encodeURIComponent(originalName)
        .replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
      res.setHeader('content-type', 'application/octet-stream');
      res.setHeader('content-disposition', `attachment; filename="${downloadName}"; filename*=UTF-8''${encodedName}`);
      res.setHeader('x-content-type-options', 'nosniff');
      const stream = createReadStream(filePath);
      stream.once('error', next);
      stream.pipe(res);
      return undefined;
    } catch (error) {
      return next(error);
    }
  });

  api.get('/documents/:id', requireSession, async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) return next(buildError('NOT_FOUND', 'Document not found.', 404));
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const document = await getDocument(orgId, req.params.id, undefined, req.environment || null);
      if (!document) return next(buildError('NOT_FOUND', 'Document not found.', 404));
      const extraction = await getDocumentExtraction(orgId, document.id);
      return res.status(200).json({
        document: {
          id: document.id,
          filename: document.filename,
          mime: document.mime,
          size: document.size,
          sha256: document.sha256,
          status: document.status,
          injectionFlags: document.injection_flags,
          createdAt: document.created_at,
        },
        extraction: extraction ? {
          payeeName: extraction.payee_name,
          invoiceNumber: extraction.invoice_number,
          amountMinor: extraction.amount_minor,
          currency: extraction.currency?.trim() || null,
          dueDate: extraction.due_date,
          items: extraction.items,
          notes: extraction.notes,
          confidence: extraction.confidence,
          promptVersion: extraction.prompt_version,
        } : null,
      });
    } catch (error) {
      return next(error);
    }
  });

  api.delete('/documents/:id', requireSession, requireCsrf, requireRole('OWNER'), async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) return next(buildError('NOT_FOUND', 'Document not found.', 404));
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const document = await withTx(async (tx) => {
        const deleted = await markDocumentDeleted(orgId, req.params.id, tx, req.environment || null);
        if (!deleted) throw buildError('NOT_FOUND', 'Document not found.', 404);
        await appendEntry(tx, {
          orgId,
          type: LEDGER_TYPES.DOCUMENT_DELETED,
          subjectType: 'DOCUMENT',
          subjectId: deleted.id,
          payload: { sha256: deleted.sha256 },
        });
        return deleted;
      });
      const existing = await getDocument(orgId, req.params.id, undefined, req.environment || null);
      if (existing?.storage_key) await removeStoredDocument(existing.storage_key);
      if (existing?.storage_key) await removeStoredDocument(existing.storage_key);
      if (!document) return next(buildError('NOT_FOUND', 'Document not found.', 404));
      return res.status(200).json({ ok: true, documentId: document.id, sha256: document.sha256 });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/feedback', requireSession, requireCsrf, async (req, res, next) => {
    try {
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!message || message.length > 2000) {
        return next(buildError('VALIDATION_FAILED', 'Feedback must contain between 1 and 2000 characters.', 400));
      }

      await withTx(async (tx) => {
        await appendAudit(tx, {
          orgId: req.session.current_org_id || GLOBAL_ORG_ID,
          actorId: req.session.user_id,
          action: 'FEEDBACK_SUBMITTED',
          details: { message },
        });
      });
      return res.status(201).json({ ok: true });
    } catch (error) {
      return next(error);
    }
  });

  api.get('/agents', requireSession, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const agents = await listAgents(orgId, undefined, req.environment || null);
      return res.status(200).json({ agents });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/agents', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description = req.body?.description;
      const status = req.body?.status ?? 'ACTIVE';
      if (!name
        || (description != null && typeof description !== 'string')
        || !AGENT_STATUSES.has(status)) {
        return next(buildError('VALIDATION_FAILED', 'Invalid agent fields.', 400));
      }
      const agent = await createAgent(req.session.current_org_id || GLOBAL_ORG_ID, {
        name,
        description: description == null ? null : description.trim(),
        status,
        environment: req.environment || 'SANDBOX',
      });
      return res.status(201).json({ agent });
    } catch (error) {
      return next(error);
    }
  });

  api.get('/agents/:id', requireSession, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      if (!validUuid(req.params.id)) {
        return next(buildError('NOT_FOUND', 'Agent not found.', 404));
      }
      const agent = await getAgent(orgId, req.params.id, undefined, req.environment || null);
      if (!agent) {
        return next(buildError('NOT_FOUND', 'Agent not found.', 404));
      }
      const keys = await listAgentKeys(orgId, agent.id);
      return res.status(200).json({ agent, keys });
    } catch (error) {
      return next(error);
    }
  });

  api.patch('/agents/:id', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      const { name, description, status } = req.body || {};
      if (!validUuid(req.params.id)
        || (name !== undefined && (typeof name !== 'string' || !name.trim()))
        || (description !== undefined && description !== null
          && typeof description !== 'string')
        || (status !== undefined && !AGENT_STATUSES.has(status))
        || (name === undefined && description === undefined && status === undefined)) {
        return next(buildError('VALIDATION_FAILED', 'Invalid agent fields.', 400));
      }
      const agent = await updateAgent(req.session.current_org_id || GLOBAL_ORG_ID, req.params.id, {
        name: name === undefined ? undefined : name.trim(),
        description: description === undefined || description === null ? description : description.trim(),
        status,
      });
      if (!agent) {
        return next(buildError('NOT_FOUND', 'Agent not found.', 404));
      }
      return res.status(200).json({ agent });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/agents/:id/keys', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) {
        return next(buildError('NOT_FOUND', 'Agent not found.', 404));
      }
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const { key, apiKey } = await insertAgentApiKey(orgId, req.params.id);
      return res.status(201).json({
        key: {
          id: key.id,
          prefix: key.prefix,
          createdAt: key.created_at,
        },
        apiKey,
      });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/agents/:id/keys/:keyId/revoke', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), requireStepUp('ROTATE_CREDENTIALS'), async (req, res, next) => {
    try {
      if (!validUuid(req.params.id) || !validUuid(req.params.keyId)) {
        return next(buildError('NOT_FOUND', 'API key not found.', 404));
      }
      const revoked = await revokeAgentKey(
        req.session.current_org_id || GLOBAL_ORG_ID,
        req.params.id,
        req.params.keyId,
      );
      if (!revoked) {
        return next(buildError('NOT_FOUND', 'API key not found.', 404));
      }
      return res.status(204).end();
    } catch (error) {
      return next(error);
    }
  });

  api.post('/agents/:id/keys/rotate', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) {
        return next(buildError('NOT_FOUND', 'Agent not found.', 404));
      }
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const rotated = await withTx(async (tx) => {
        const agent = await getAgent(orgId, req.params.id, tx, req.environment || null);
        if (!agent) {
          throw buildError('NOT_FOUND', 'Agent not found.', 404);
        }
        const granted = await consumeGrant(tx, GLOBAL_ORG_ID, {
          grantId: req.get('x-step-up-grant') || req.body?.grantId,
          userId: req.user.id,
          sessionId: req.session.id,
          purpose: 'ROTATE_CREDENTIALS',
        });
        if (!granted) {
          throw buildError('STEP_UP_REQUIRED', 'Step-up authentication required.', 403);
        }
        const revoked = await revokeActiveAgentKeys(orgId, agent.id, tx);
        const created = await insertAgentApiKey(orgId, agent.id, tx);
        await appendEntry(tx, {
          orgId,
          type: LEDGER_TYPES.AGENT_KEY_ROTATED,
          subjectType: 'AGENT',
          subjectId: agent.id,
          payload: {
            newKeyId: created.key.id,
            revokedKeyIds: revoked.map(({ id }) => id),
            actorId: req.user.id,
          },
        });
        return { agent, key: created.key, apiKey: created.apiKey };
      });
      return res.status(201).json({
        key: {
          id: rotated.key.id,
          prefix: rotated.key.prefix,
          createdAt: rotated.key.created_at,
        },
        apiKey: rotated.apiKey,
      });
    } catch (error) {
      return next(error);
    }
  });

  api.get('/payees', requireSession, async (req, res, next) => {
    try {
      const payees = await listPayees(req.session.current_org_id || GLOBAL_ORG_ID, undefined, req.environment || null);
      return res.status(200).json({ payees: payees.map((payee) => publicPayee(payee)) });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/payees', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
      const { kind, identifier } = req.body || {};
      if (!displayName || !PAYEE_KINDS.has(kind)
        || typeof identifier !== 'string' || !identifier.trim()) {
        return next(buildError('VALIDATION_FAILED', 'Invalid payee fields.', 400));
      }
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const identifiers = preparePayeeIdentifier(orgId, identifier, kind, {
        encryptionKey: env.JOBENPAY_ENC_KEY,
        pepper: env.JOBENPAY_HMAC_PEPPER,
      });
      const payee = await createPayee(orgId, {
        displayName,
        kind,
        ...identifiers,
        trust: 'PENDING_REVIEW',
        environment: req.environment || 'SANDBOX',
      });
      return res.status(201).json({ payee: publicPayee(payee) });
    } catch (error) {
      return mapPayeeWriteError(error, next);
    }
  });

  api.patch('/payees/:id', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'OPERATOR', 'JUDGE'), async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) {
        return next(buildError('NOT_FOUND', 'Payee not found.', 404));
      }
      const { displayName, kind, identifier } = req.body || {};
      if ((displayName !== undefined && (typeof displayName !== 'string' || !displayName.trim()))
        || (kind !== undefined && !PAYEE_KINDS.has(kind))
        || (identifier !== undefined && (typeof identifier !== 'string' || !identifier.trim()))
        || (kind !== undefined && identifier === undefined)
        || (displayName === undefined && kind === undefined && identifier === undefined)) {
        return next(buildError('VALIDATION_FAILED', 'Invalid payee fields.', 400));
      }
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const payee = await withTx(async (tx) => {
        const current = await getPayee(orgId, req.params.id, tx, req.environment || null);
        if (!current) {
          throw buildError('NOT_FOUND', 'Payee not found.', 404);
        }
        const nextKind = kind ?? current.kind;
        const prepared = identifier === undefined
          ? null
          : preparePayeeIdentifier(orgId, identifier, nextKind, {
            encryptionKey: env.JOBENPAY_ENC_KEY,
            pepper: env.JOBENPAY_HMAC_PEPPER,
          });
        const identifierChanged = Boolean(prepared
          && (prepared.identifierHmac !== current.identifier_hmac || nextKind !== current.kind));
        const updated = await updatePayee(orgId, current.id, {
          displayName: displayName === undefined ? undefined : displayName.trim(),
          kind,
          ...(identifierChanged ? prepared : {}),
          identifierChanged,
        }, tx, req.environment || null);
        if (identifierChanged) {
          await recordPayeeRevision(orgId, current.id, {
            oldHmac: current.identifier_hmac,
            newHmac: prepared.identifierHmac,
            changedBy: req.user.id,
          }, tx);
        }
        return updated;
      });
      return res.status(200).json({ payee: publicPayee(payee) });
    } catch (error) {
      return mapPayeeWriteError(error, next);
    }
  });

  api.get('/payees/:id', requireSession, async (req, res, next) => {
    try {
      if (!validUuid(req.params.id)) {
        return next(buildError('NOT_FOUND', 'Payee not found.', 404));
      }
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const payee = await getPayee(orgId, req.params.id, undefined, req.environment || null);
      if (!payee) {
        return next(buildError('NOT_FOUND', 'Payee not found.', 404));
      }
      const revisions = await listPayeeRevisions(orgId, payee.id);
      return res.status(200).json({
        payee: publicPayee(payee),
        revisions: revisions.map((revision) => ({
          id: revision.id,
          changedBy: revision.changed_by,
          changedAt: revision.created_at,
        })),
      });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/payees/:id/trust', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'JUDGE'), async (req, res, next) => {
    try {
      if (!validUuid(req.params.id) || !PAYEE_TRUST_STATES.has(req.body?.trust)) {
        return next(buildError('VALIDATION_FAILED', 'Invalid payee trust update.', 400));
      }
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const payee = await withTx(async (tx) => {
        const current = await getPayee(orgId, req.params.id, tx, req.environment || null);
        if (!current) {
          throw buildError('NOT_FOUND', 'Payee not found.', 404);
        }
        const granted = await consumeGrant(tx, GLOBAL_ORG_ID, {
          grantId: req.get('x-step-up-grant') || req.body?.grantId,
          userId: req.user.id,
          sessionId: req.session.id,
          purpose: 'TRUST_PAYEE',
        });
        if (!granted) {
          throw buildError('STEP_UP_REQUIRED', 'Step-up authentication required.', 403);
        }
        const updated = await updatePayeeTrust(orgId, current.id, req.body.trust, req.user.id, tx, req.environment || null);
        await appendEntry(tx, {
          orgId,
          type: LEDGER_TYPES.PAYEE_TRUST_CHANGED,
          subjectType: 'PAYEE',
          subjectId: current.id,
          payload: {
            previousTrust: current.trust,
            trust: updated.trust,
            actorId: req.user.id,
          },
        });
        return updated;
      });
      return res.status(200).json({ payee: publicPayee(payee) });
    } catch (error) {
      return next(error);
    }
  });

  api.post('/auth/login', async (req, res, next) => {
    try {
      const ipKey = `login:${req.ip}`;
      await enforceRateLimit(ipKey, 10, 60);
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      let user = await findUserByEmail(GLOBAL_ORG_ID, email);

      const lockedUntil = user?.locked_until ? new Date(user.locked_until) : null;
      if (lockedUntil && lockedUntil > new Date()) {
        return res.status(200).json({ ok: false, message: 'Authentication failed.' });
      }

      const passwordMatches = user ? await verifyPassword(password, user.password_hash) : false;
      if (!user || !passwordMatches) {
        if (user) {
          const failedCount = await recordLoginFailure(GLOBAL_ORG_ID, user.id);
          await appendAudit({
            orgId: GLOBAL_ORG_ID,
            actorId: user.id,
            action: failedCount >= 5 ? 'LOCKOUT' : 'LOGIN_FAILED',
            details: { email, failedLoginCount: failedCount },
          });
        }
        return res.status(200).json({ ok: false, message: 'Authentication failed.' });
      }

      if (!user.email_verified_at) {
        return res.status(403).json({
          ok: false,
          code: 'EMAIL_NOT_VERIFIED',
          message: 'Email not verified.',
        });
      }

      await resetLoginFailure(GLOBAL_ORG_ID, user.id);
      const activeMembership = await findFirstMembership(GLOBAL_ORG_ID, user.id);
      const currentOrgId = activeMembership?.org_id || GLOBAL_ORG_ID;

      if (user.totp_enabled) {
        const csrfSecret = crypto.randomBytes(32).toString('hex');
        const challenge = await createLoginChallenge(GLOBAL_ORG_ID, {
          userId: user.id,
          csrfSecret,
        });
        return res.status(200).json({
          ok: false,
          requiresTotp: true,
          challengeId: challenge.challengeHash,
          expiresAt: challenge.expires_at,
        });
      }
      const csrfSecret = crypto.randomBytes(32).toString('hex');
      const sessionInfo = await createSession(GLOBAL_ORG_ID, {
        userId: user.id,
        currentOrgId,
        csrfSecret,
        expiresAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
      });

      res.cookie('jp_sid', sessionInfo.token, cookieOptions());
      await appendAudit({
        orgId: currentOrgId,
        actorId: user.id,
        action: 'LOGIN_SUCCESS',
        details: { email },
      });

      return res.status(200).json({ ok: true, user: { id: user.id, email: user.email, displayName: user.display_name }, csrfToken: csrfSecret });
    } catch (error) {
      next(error);
    }
  });

  api.post('/auth/logout', requireSession, requireCsrf, async (req, res, next) => {
    try {
      await deleteSession(req.session.current_org_id || GLOBAL_ORG_ID, req.session.id);
      res.clearCookie('jp_sid', cookieOptions());
      return res.status(200).json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  api.get('/auth/me', requireSession, async (req, res, next) => {
    try {
      const { user, org, membership } = await loadSessionUser(req);
      if (!user) {
        throw buildError('UNAUTHENTICATED', 'Authentication required.', 401);
      }
      return res.status(200).json({
        user: {
          id: user.id,
          email: user.email,
          display_name: user.display_name,
          job_title: user.job_title || null,
          avatar_url: user.avatar_url || null,
          has_password: Boolean(user.has_password),
          totp_enabled: Boolean(user.totp_enabled),
        },
        org: org ? { id: org.id, name: org.name, frozen: Boolean(org.frozen_at) } : null,
        role: effectiveRole(membership, org?.slug) || 'VIEWER',
        isJudge: Boolean(membership?.is_judge && org?.slug === 'jobenpay-demo'),
        csrfToken: req.session.csrf_secret,
        frozen: Boolean(org?.frozen_at),
        aiMode: env.AI_PROVIDER === 'replay' ? 'replay' : 'live',
      });
    } catch (error) {
      next(error);
    }
  });

  api.post('/auth/step-up', requireSession, requireCsrf, async (req, res, next) => {
    try {
      const purpose = String(req.body?.purpose || '').toUpperCase();
      const password = String(req.body?.password || '');
      if (!STEP_UP_PURPOSES.has(purpose)) {
        throw buildError('FORBIDDEN', 'Unsupported step-up purpose.', 403);
      }

      const user = await findUserById(GLOBAL_ORG_ID, req.session.user_id);
      const passwordValid = await verifyPassword(password, user.password_hash);
      if (!passwordValid) {
        throw buildError('FORBIDDEN', 'Step-up authentication failed.', 403);
      }

      const grant = await createGrant(GLOBAL_ORG_ID, {
        userId: user.id,
        sessionId: req.session.id,
        purpose,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });

      await appendAudit({
        orgId: req.session.current_org_id || GLOBAL_ORG_ID,
        actorId: user.id,
        action: 'STEP_UP_GRANTED',
        details: { purpose, grantId: grant.id },
      });

      return res.status(200).json({ ok: true, grantId: grant.id, expiresAt: grant.expires_at });
    } catch (error) {
      next(error);
    }
  });

  const resolveEnvHeader = (req) => {
    const raw = req.query?.environment
      || req.query?.env
      || req.headers['x-jobenpay-environment']
      || req.headers['x-environment']
      || req.environment
      || 'SANDBOX';
    return String(raw).toUpperCase() === 'LIVE' || String(raw).toUpperCase() === 'PRODUCTION' ? 'LIVE' : 'SANDBOX';
  };

  const handleGetPaypalCredentials = async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const targetEnv = resolveEnvHeader(req);
      const connection = await getPaypalConnection(orgId, targetEnv);
      if (!connection || (connection.environment && connection.environment !== targetEnv)) {
        return res.status(200).json({
          client_id_masked: null,
          status: 'UNTESTED',
          environment: targetEnv,
          webhookUrl: null,
          webhookId: null,
          lastTestedAt: null,
          lastErrorCode: null,
        });
      }

      const clientId = connection.client_id_enc
        ? decrypt({
          key: env.JOBENPAY_ENC_KEY,
          payload: connection.client_id_enc,
          aad: `paypal_connections:client_id_enc:${orgId}`,
        })
        : '';
      const { membership } = await loadSessionUser(req);
      const canViewWebhookUrl = membership?.role === 'OWNER' && !membership.is_judge;
      const isLegacyCall = targetEnv === 'SANDBOX' && req.path.endsWith('/paypal/connection') && !req.headers['x-jobenpay-environment'] && !req.headers['x-environment'] && !req.query?.environment;
      return res.status(200).json({
        client_id_masked: clientId.length > 4 ? `****${clientId.slice(-4)}` : '****',
        status: connection.status || 'UNTESTED',
        environment: targetEnv,
        webhookUrl: canViewWebhookUrl && connection.webhook_token
          ? (isLegacyCall
            ? `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/webhooks/paypal/${connection.webhook_token}`
            : buildPaypalWebhookUrl(targetEnv, connection.webhook_token))
          : null,
        webhookId: connection.webhook_id,
        lastTestedAt: connection.last_tested_at,
        lastErrorCode: connection.last_error_code,
      });
    } catch (error) {
      return next(error);
    }
  };

  api.get('/paypal/connection', requireSession, handleGetPaypalCredentials);
  api.get('/paypal/credentials', requireSession, handleGetPaypalCredentials);

  const handlePutPaypalCredentials = async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const targetEnv = resolveEnvHeader(req);
      const rawCurrent = await getPaypalCredentials(orgId, targetEnv);
      const current = (rawCurrent && rawCurrent.environment === targetEnv) ? rawCurrent : null;
      const clientIdProvided = typeof req.body?.clientId === 'string' && req.body.clientId.trim().length > 0;
      const clientSecretProvided = typeof req.body?.clientSecret === 'string' && req.body.clientSecret.trim().length > 0;
      const credentialsProvided = clientIdProvided || clientSecretProvided;
      if (credentialsProvided && (!clientIdProvided || !clientSecretProvided)) {
        throw buildError('VALIDATION_FAILED', 'Both clientId and clientSecret are required.', 400);
      }
      if (targetEnv === 'LIVE' && clientIdProvided) {
        const lowerId = String(req.body.clientId).trim().toLowerCase();
        if (lowerId.startsWith('sb-') || lowerId.includes('sandbox')) {
          throw buildError('VALIDATION_FAILED', 'Kredensial Sandbox tidak dapat digunakan untuk mode LIVE. Harap gunakan PayPal Live Client ID produksi.', 400);
        }
      }
      if ((!current?.client_id_enc || !current?.client_secret_enc) && !credentialsProvided) {
        throw buildError('VALIDATION_FAILED', 'PayPal client credentials are required.', 400);
      }
      if (current?.client_id_enc && current?.client_secret_enc && credentialsProvided) {
        const grant = await useGrant(GLOBAL_ORG_ID, {
          grantId: req.get('x-step-up-grant') || req.body?.grantId,
          purpose: 'ROTATE_CREDENTIALS',
          sessionId: req.session.id,
        });
        if (!grant) {
          throw buildError('STEP_UP_REQUIRED', 'Step-up authentication required.', 403);
        }
      }

      const clientId = credentialsProvided
        ? req.body.clientId.trim()
        : decrypt({
          key: env.JOBENPAY_ENC_KEY,
          payload: current.client_id_enc,
          aad: `paypal_connections:client_id_enc:${orgId}`,
        });
      const clientIdEnc = credentialsProvided
        ? encrypt({
          key: env.JOBENPAY_ENC_KEY,
          plaintext: clientId,
          aad: `paypal_connections:client_id_enc:${orgId}`,
        })
        : current.client_id_enc;
      const clientSecretEnc = credentialsProvided
        ? encrypt({
          key: env.JOBENPAY_ENC_KEY,
          plaintext: req.body.clientSecret.trim(),
          aad: `paypal_connections:client_secret_enc:${orgId}`,
        })
        : current.client_secret_enc;
      if (Object.hasOwn(req.body || {}, 'webhookId')
        && req.body.webhookId != null
        && typeof req.body.webhookId !== 'string') {
        throw buildError('VALIDATION_FAILED', 'webhookId must be a string.', 400);
      }
      const webhookId = Object.hasOwn(req.body || {}, 'webhookId')
        ? (req.body.webhookId?.trim() || null)
        : current?.webhook_id ?? null;

      const connection = await savePaypalConnection(orgId, {
        clientIdEnc,
        clientSecretEnc,
        webhookId,
        webhookToken: current?.webhook_token || randomToken(32),
        environment: targetEnv,
      });
      if (credentialsProvided) {
        clearPaypalTokenCache(orgId, targetEnv);
      }
      await appendAudit({
        orgId,
        actorId: req.user.id,
        action: 'PAYPAL_CONNECTION_UPDATED',
        details: { credentialsChanged: credentialsProvided, webhookIdSet: Boolean(connection.webhook_id), environment: targetEnv },
      });
      const isLegacyCall = req.path.endsWith('/paypal/connection') && !req.headers['x-jobenpay-environment'] && !req.headers['x-environment'];
      return res.status(200).json({
        client_id_masked: clientId.length > 4 ? `****${clientId.slice(-4)}` : '****',
        status: connection.status,
        environment: targetEnv,
        webhookUrl: isLegacyCall
          ? `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/webhooks/paypal/${connection.webhook_token}`
          : buildPaypalWebhookUrl(targetEnv, connection.webhook_token),
        webhookId: connection.webhook_id,
        lastTestedAt: connection.last_tested_at,
        lastErrorCode: connection.last_error_code,
      });
    } catch (error) {
      return next(error);
    }
  };

  api.put('/paypal/connection', requireSession, requireCsrf, requireRole('OWNER'), handlePutPaypalCredentials);
  api.put('/paypal/credentials', requireSession, requireCsrf, requireRole('OWNER'), handlePutPaypalCredentials);

  const handleDeletePaypalCredentials = async (req, res, next) => {
    try {
      const grant = await useGrant(GLOBAL_ORG_ID, {
        grantId: req.get('x-step-up-grant') || req.body?.grantId,
        purpose: 'ROTATE_CREDENTIALS',
        sessionId: req.session.id,
      });
      if (!grant) {
        throw buildError('STEP_UP_REQUIRED', 'Step-up authentication required.', 403);
      }
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const targetEnv = resolveEnvHeader(req);
      await deletePaypalConnection(orgId, targetEnv);
      clearPaypalTokenCache(orgId, targetEnv);
      await appendAudit({
        orgId,
        actorId: req.user.id,
        action: 'PAYPAL_CONNECTION_DELETED',
        details: { environment: targetEnv },
      });
      return res.status(204).end();
    } catch (error) {
      return next(error);
    }
  };

  api.delete('/paypal/connection', requireSession, requireCsrf, requireRole('OWNER'), handleDeletePaypalCredentials);
  api.delete('/paypal/credentials', requireSession, requireCsrf, requireRole('OWNER'), handleDeletePaypalCredentials);

  const handleTestPaypalCredentials = async (req, res, next) => {
    try {
      const orgId = req.session.current_org_id || GLOBAL_ORG_ID;
      const targetEnv = resolveEnvHeader(req);
      if (!(await getPaypalConnection(orgId, targetEnv))) {
        throw buildError('PAYPAL_NOT_CONFIGURED', `PayPal ${targetEnv.toLowerCase()} credentials are not configured.`, 400);
      }

      try {
        const paypal = await paypalFor(orgId, { environment: targetEnv });
        await paypal.testConnection();
        const connection = await updatePaypalConnectionStatus(orgId, { status: 'CONNECTED', environment: targetEnv });
        return res.status(200).json({
          status: connection.status,
          environment: targetEnv,
          lastTestedAt: connection.last_tested_at,
          lastErrorCode: connection.last_error_code,
        });
      } catch (error) {
        const connection = await updatePaypalConnectionStatus(orgId, {
          status: 'ERROR',
          lastErrorCode: error?.code || 'PAYPAL_CONNECTION_FAILED',
          environment: targetEnv,
        });
        return res.status(400).json({
          status: connection.status,
          environment: targetEnv,
          lastTestedAt: connection.last_tested_at,
          lastErrorCode: connection.last_error_code,
        });
      }
    } catch (error) {
      return next(error);
    }
  };

  api.post('/paypal/connection/test', requireSession, requireCsrf, requireRole('OWNER'), handleTestPaypalCredentials);
  api.post('/paypal/credentials/test', requireSession, requireCsrf, requireRole('OWNER'), handleTestPaypalCredentials);

  registerAuthRoutes(api);

  api.get('/org', requireSession, async (req, res, next) => {
    try {
      const sessionUser = await loadSessionUser(req);
      const org = sessionUser?.org;
      if (!org) {
        throw buildError('NOT_FOUND', 'Organization not found.', 404);
      }
      return res.status(200).json({ org: { id: org.id, name: org.name, frozen: Boolean(org.frozen_at) } });
    } catch (error) {
      next(error);
    }
  });

  api.post('/org/freeze', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'JUDGE'), async (req, res, next) => {
    try {
      const session = req.session;
      const purpose = 'FREEZE_TOGGLE';
      const grant = await useGrant(GLOBAL_ORG_ID, {
        grantId: req.get('x-step-up-grant') || req.body?.grantId,
        purpose,
        sessionId: session.id,
      });
      if (!grant) {
        throw buildError('STEP_UP_REQUIRED', 'Step-up authentication required.', 401);
      }

      const orgId = session.current_org_id || GLOBAL_ORG_ID;
      await withTx(async (tx) => {
        await setFrozenStatus(tx, orgId, { frozenBy: req.user.id, frozen: true });
        await onFreeze(tx, orgId);
        await appendEntry(tx, {
          orgId,
          type: LEDGER_TYPES.ORG_FROZEN,
          subjectType: 'ORG',
          subjectId: orgId,
          payload: { frozenBy: session.user_id || req.user.id, reason: 'manual_frozen' },
        });
        await appendAudit(tx, {
          orgId,
          actorId: req.user.id,
          action: 'ORG_FROZEN',
          details: { reason: 'manual_frozen' },
        });
      });

      return res.status(200).json({ ok: true, frozen: true });
    } catch (error) {
      next(error);
    }
  });

  api.post('/org/unfreeze', requireSession, requireCsrf, requireRole('OWNER', 'ADMIN', 'JUDGE'), async (req, res, next) => {
    try {
      const session = req.session;
      const purpose = 'FREEZE_TOGGLE';
      const grant = await useGrant(GLOBAL_ORG_ID, {
        grantId: req.get('x-step-up-grant') || req.body?.grantId,
        purpose,
        sessionId: session.id,
      });
      if (!grant) {
        throw buildError('STEP_UP_REQUIRED', 'Step-up authentication required.', 401);
      }

      const orgId = session.current_org_id || GLOBAL_ORG_ID;
      await withTx(async (tx) => {
        await setFrozenStatus(tx, orgId, { frozenBy: req.user.id, frozen: false });
        await appendEntry(tx, {
          orgId,
          type: LEDGER_TYPES.ORG_UNFROZEN,
          subjectType: 'ORG',
          subjectId: orgId,
          payload: { frozenBy: session.user_id || req.user.id, reason: 'manual_unfrozen' },
        });
        await appendAudit(tx, {
          orgId,
          actorId: req.user.id,
          action: 'ORG_UNFROZEN',
          details: { reason: 'manual_unfrozen' },
        });
      });

      return res.status(200).json({ ok: true, frozen: false });
    } catch (error) {
      next(error);
    }
  });

  const categoryRouterMap = new Map([
    ['/transactions', transactionsRouter],
    ['/payouts', payoutsRouter],
    ['/payout', payoutsRouter],
    ['/sales', salesRouter],
    ['/sale', salesRouter],
    ['/refunds', refundsRouter],
    ['/refund', refundsRouter],
    ['/voids', voidsRouter],
    ['/void', voidsRouter],
    ['/partials', partialsRouter],
    ['/partial', partialsRouter],
    ['/down-payments', downPaymentsRouter],
    ['/down-payment', downPaymentsRouter],
    ['/invoices', invoicesRouter],
    ['/invoice', invoicesRouter],
    ['/disputes', disputesRouter],
    ['/dispute', disputesRouter],
    ['/scheduled', scheduledRouter],
    ['/bulk', bulkRouter],
    ['/transfer', transferRouter],
    ['/transfers', transferRouter],
    ['/splits', splitRouter],
    ['/split', splitRouter],
    ['/recurring', recurringRouter],
    ['/financing', financingRouter],
    ['/debit', debitRouter],
    ['/books', booksRouter],
  ]);

  api.use(async (req, _res, next) => {
    try {
      const rawToken = req.cookies?.jp_sid;
      if (rawToken && !req.session) {
        const sessionId = String(rawToken).trim();
        const session = await findSessionByCookie(GLOBAL_ORG_ID, sessionId);
        if (session) {
          req.session = session;
          const user = await findUserById(GLOBAL_ORG_ID, session.user_id);
          if (user) {
            req.user = user;
            const orgId = session.current_org_id || user.org_id;
            if (orgId) req.org = { id: orgId };
          }
        }
      }
      if (!req.org && req.session?.current_org_id) {
        req.org = { id: req.session.current_org_id };
      }
      next();
    } catch (error) {
      next(error);
    }
  });

  api.use((req, res, next) => {
    for (const [prefix, router] of categoryRouterMap) {
      if (req.path === prefix || req.path.startsWith(prefix + '/')) {
        const originalUrl = req.url;
        let subUrl = req.url.slice(prefix.length);
        if (!subUrl || !subUrl.startsWith('/')) {
          subUrl = '/' + subUrl;
        }
        req.url = subUrl;
        return router(req, res, (err) => {
          req.url = originalUrl;
          next(err);
        });
      }
    }
    next();
  });

  api.use((err, _req, res, next) => {
    errorHandler(err, _req, res, next);
  });

  app.use('/schemas', express.static(path.resolve(process.cwd(), 'public/schemas')));
  app.use('/vectors', express.static(path.resolve(process.cwd(), 'public/vectors')));
  const publicProtocolRouter = createPublicProtocolRouter();
  app.use(publicProtocolRouter);
  app.get('/protocol', getProtocolHtml);
  app.get('/proof/:proof_id', getProofHandler);
  app.use('/api/v1', api);
  app.get(
    '/api/v1/handshakes',
    requireSession,
    requireRole('OWNER', 'ADMIN', 'OPERATOR', 'APPROVER', 'VIEWER', 'JUDGE'),
    listHandshakesHandler,
  );
  app.get(
    '/api/handshakes',
    requireSession,
    requireRole('OWNER', 'ADMIN', 'OPERATOR', 'APPROVER', 'VIEWER', 'JUDGE'),
    listHandshakesHandler,
  );

  // Catch-all 404 for unhandled API requests (PRD 2.1 §4 - MUST return JSON, never HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint not found', code: 'NOT_FOUND' });
  });

  // JSON Error handler for API routes (PRD 2.1 §4)
  app.use('/api', (err, _req, res, next) => {
    errorHandler(err, _req, res, next);
  });

  if (existsSync(WEB_INDEX_FILE)) {
    app.use(express.static(WEB_BUILD_DIRECTORY, {
      index: false,
      setHeaders(res, filePath) {
        if (/\.[\da-f]{8,}\./i.test(path.basename(filePath))) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }));
    app.get('/{*path}', (req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        return next();
      }
      return res.sendFile(WEB_INDEX_FILE, (error) => {
        if (error) next(error);
      });
    });
  } else {
    app.get('/{*path}', (req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        return next();
      }
      return res
        .status(503)
        .type('text/plain')
        .send('Web assets are not built. Run npm --prefix web run build.');
    });
  }
  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    errorHandler(err, req, res, next);
  });

  app.locals.securityRouteInventory = {
    topLevelMounts: [
      { prefix: '', router: healthRouter },
      { prefix: '/webhooks', router: webhooksRouter },
      { prefix: '', router: publicProtocolRouter },
      { prefix: '/api/v1', router: api },
    ],
    apiRouterMounts,
    apiMiddlewareScopes: [
      { prefix: '', middleware: [apiSecurityMiddleware] },
      { prefix: '/agent/v1', middleware: [agentAuth] },
    ],
    apiRolePolicy: getRequiredApiRoles,
    categoryDispatchers: [
      { prefix: '/api/v1', mounts: [...categoryRouterMap.entries()] },
    ],
  };

  return app;
}

const app = createApp();

export { app };
export default app;
