import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import app from '../../server/src/app.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const matrixPath = path.join(root, 'docs/security/ROUTE-MATRIX.json');
const inventory = app.locals.securityRouteInventory;

const PUBLIC_ROUTES = new Set([
  'GET /healthz',
  'GET /readyz',
  'GET /startupz',
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/register',
  'POST /api/v1/auth/verify-email',
  'POST /api/v1/auth/resend-verification',
  'POST /api/v1/auth/google',
  'GET /api/v1/auth/config',
  'POST /api/v1/verify/receipt',
  'POST /api/v1/verify/batch',
  'GET /api/v1/verify/receipt/:sar_id',
  'POST /api/v1/v1/verify/receipt',
  'POST /api/v1/v1/verify/batch',
  'GET /api/v1/v1/verify/receipt/:sar_id',
  'GET /protocol',
  'GET /proof/:proof_id',
]);

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function combinePath(prefix, segment) {
  const left = prefix === '/' ? '' : prefix.replace(/\/$/, '');
  const right = segment.startsWith('/') ? segment : `/${segment}`;
  const combined = `${left}${right}`.replace(/\/+/g, '/');
  return combined.length > 1 ? combined.replace(/\/$/, '') : '/';
}

function routePaths(route) {
  return Array.isArray(route.path) ? route.path : [route.path];
}

function handlerMetadata(route) {
  return route.stack.map((layer) => ({
    name: layer.name || '<anonymous>',
    roles: Array.isArray(layer.handle.allowedRoles) ? [...layer.handle.allowedRoles] : [],
  }));
}

function classifyRoute(method, routePath, handlers, inheritedHandlers) {
  const handlerNames = [...inheritedHandlers, ...handlers.map(({ name }) => name)];
  const isWebhook = routePath.includes('/webhooks/')
    || routePath.includes('/sbx/paypal')
    || routePath.includes('/live/paypal')
    || handlerNames.includes('paypalWebhookHandler');
  const key = `${method} ${routePath}`;
  const isAgent = handlerNames.includes('agentAuthMiddleware')
    || routePath.startsWith('/agent/v1/');
  const isPublic = PUBLIC_ROUTES.has(key)
    || routePath === '/{*path}'
    || routePath.startsWith('/v1/')
    || routePath.startsWith('/proof/');
  const hasSession = handlerNames.includes('requireSession')
    || handlerNames.includes('apiSecurityMiddleware');
  const access = isWebhook
    ? 'WEBHOOK'
    : isAgent
      ? 'AGENT'
      : isPublic
        ? 'PUBLIC'
      : hasSession
        ? 'SESSION'
        : 'UNGUARDED';
  const roleGuards = handlers.flatMap(({ roles }) => roles);
  if (handlerNames.includes('apiSecurityMiddleware')
    && routePath.startsWith('/api/v1/')
    && access === 'SESSION') {
    roleGuards.push(...inventory.apiRolePolicy(method, routePath.slice('/api/v1'.length)));
  }
  const hasCsrf = handlerNames.includes('requireCsrf')
    || handlerNames.includes('apiSecurityMiddleware');
  const csrf = !MUTATION_METHODS.has(method)
    ? 'NOT_REQUIRED'
    : access === 'AGENT'
      ? 'AGENT_AUTH'
    : hasCsrf
      ? 'ENFORCED'
      : access === 'PUBLIC' || access === 'WEBHOOK'
        ? 'PUBLIC_OR_WEBHOOK_REVIEW'
        : 'MISSING';
  const orgIdSource = access === 'SESSION'
    ? 'SESSION.current_org_id (verify handler use)'
    : access === 'AGENT'
      ? 'API_KEY_DATABASE_RECORD (verify req.agent propagation)'
      : access === 'WEBHOOK'
        ? 'WEBHOOK_HANDLER_REVIEW_REQUIRED'
        : access === 'PUBLIC'
          ? 'NONE'
          : 'UNTRUSTED_OR_GLOBAL_FALLBACK_REVIEW_REQUIRED';
  const environmentSource = routePath.includes('/live/paypal')
    ? 'FIXED_LIVE_WEBHOOK_ROUTE'
    : routePath.includes('/sbx/paypal')
      ? 'FIXED_SANDBOX_WEBHOOK_ROUTE'
      : routePath.startsWith('/api/v1/') || routePath.startsWith('/agent/v1/')
        ? 'ENVIRONMENT_MIDDLEWARE (header/query/default behavior needs review)'
        : 'NOT_OPERATIONAL_OR_GLOBAL_DEFAULT';

  return { access, roleGuards, csrf, orgIdSource, environmentSource };
}

function appendRoute(routes, route, prefix, source, inheritedHandlers = []) {
  const handlers = handlerMetadata(route);
  for (const localPath of routePaths(route)) {
    for (const methodName of Object.keys(route.methods)) {
      const method = methodName === '_all' ? 'ALL' : methodName.toUpperCase();
      const fullPath = combinePath(prefix, String(localPath));
      const security = classifyRoute(method, fullPath, handlers, inheritedHandlers);
      routes.push({
        id: `${method} ${fullPath} [${source}]`,
        method,
        path: fullPath,
        source,
        handlers: handlers.map(({ name }) => name),
        ...security,
      });
    }
  }
}

function collectStack(stack, prefix, mounts, routes, source, inheritedHandlers = []) {
  for (const layer of stack) {
    if (layer.route) {
      appendRoute(routes, layer.route, prefix, source, inheritedHandlers);
      continue;
    }
    if (!layer.handle?.stack) continue;

    const mount = mounts.find((candidate) => candidate.router === layer.handle);
    assert.ok(mount, `Runtime router ${layer.name} is missing from the route mount matrix.`);
    const mountPrefix = combinePath(prefix, mount.prefix || '/');
    collectStack(
      layer.handle.stack,
      mountPrefix === '/' ? '' : mountPrefix,
      mountsForRouter(layer.handle),
      routes,
      source,
      inheritedHandlers,
    );
  }
}

function mountsForRouter(router) {
  if (router === app.router) return inventory.topLevelMounts;
  const apiMount = inventory.topLevelMounts.find((mount) => mount.router === router);
  if (apiMount && router === inventory.topLevelMounts.find((mount) => mount.prefix === '/api/v1')?.router) {
    return inventory.apiRouterMounts;
  }
  return [];
}

function collectRouterRoutes() {
  assert.ok(inventory, 'createApp() did not expose runtime route inventory metadata.');
  const routes = [];
  const appMounts = inventory.topLevelMounts;
  collectStack(app.router.stack, '', appMounts, routes, 'express');

  for (const dispatcher of inventory.categoryDispatchers) {
    for (const [prefix, router] of dispatcher.mounts) {
      collectStack(
        router.stack,
        combinePath(dispatcher.prefix, prefix),
        [],
        routes,
        'category-dispatcher',
      );
    }
  }

  for (const scope of inventory.apiMiddlewareScopes) {
    const scopePath = combinePath('/api/v1', scope.prefix);
    for (const route of routes) {
      if (route.path === scopePath || route.path.startsWith(`${scopePath}/`)) {
        route.handlers = [...scope.middleware.map((handler) => handler.name), ...route.handlers];
        const security = classifyRoute(route.method, route.path, route.handlers.map((name) => ({ name, roles: [] })), []);
        route.access = security.access;
        route.csrf = security.csrf;
        route.orgIdSource = security.orgIdSource;
        if (route.access === 'SESSION') {
          const apiPath = route.path.slice('/api/v1'.length) || '/';
          route.roleGuards = [...new Set([
            ...route.roleGuards,
            ...inventory.apiRolePolicy(route.method, apiPath),
          ])];
        }
      }
    }
  }

  routes.sort((left, right) => left.id.localeCompare(right.id));
  const registrations = new Map();
  for (const route of routes) {
    const baseId = route.id;
    const occurrence = (registrations.get(baseId) || 0) + 1;
    registrations.set(baseId, occurrence);
    route.id = `${baseId} [registration ${occurrence}]`;
  }
  return routes;
}

export { collectRouterRoutes };

const isDirectExecution = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  const args = process.argv.slice(2);
  if (args.includes('--write')) {
    writeFileSync(matrixPath, `${JSON.stringify(collectRouterRoutes(), null, 2)}\n`);
    console.log(`Wrote route inventory to ${path.relative(root, matrixPath)}.`);
  } else if (args.includes('--check')) {
    const expected = JSON.parse(readFileSync(matrixPath, 'utf8'));
    assert.deepEqual(collectRouterRoutes(), expected, 'Runtime route inventory differs from the checked-in matrix.');
    console.log(`Route inventory matches ${expected.length} registered routes.`);
  } else {
    console.log(JSON.stringify(collectRouterRoutes(), null, 2));
  }
}