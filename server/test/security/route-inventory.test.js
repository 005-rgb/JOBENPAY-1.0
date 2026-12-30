import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { collectRouterRoutes } from '../../../scripts/security/route-inventory.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const matrix = JSON.parse(readFileSync(path.join(root, 'docs/security/ROUTE-MATRIX.json'), 'utf8'));

test('every Express and manual-dispatch route is registered with a security classification', () => {
  const routes = collectRouterRoutes();
  const unguarded = [];
  const mutationsWithoutCsrfReview = [];
  const sessionRoutesWithoutRoles = [];
  const mutationMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  const reviewedCsrfModes = new Set(['ENFORCED', 'AGENT_AUTH', 'PUBLIC_OR_WEBHOOK_REVIEW']);

  assert.deepEqual(routes, matrix);
  assert.ok(routes.length > 100, 'The runtime inventory must include application and category routes.');
  for (const route of routes) {
    assert.ok(route.method && route.path && route.source, 'Route identity fields are required.');
    assert.ok(['PUBLIC', 'SESSION', 'AGENT', 'WEBHOOK', 'UNGUARDED'].includes(route.access));
    assert.ok(Array.isArray(route.roleGuards));
    assert.ok(route.csrf);
    assert.ok(route.orgIdSource);
    assert.ok(route.environmentSource);
    if (route.access === 'UNGUARDED') unguarded.push(`${route.method} ${route.path}`);
    if (mutationMethods.has(route.method) && !reviewedCsrfModes.has(route.csrf)) {
      mutationsWithoutCsrfReview.push(`${route.method} ${route.path}`);
    }
    if (route.access === 'SESSION' && route.roleGuards.length === 0) {
      sessionRoutesWithoutRoles.push(`${route.method} ${route.path}`);
    }
  }
  assert.deepEqual(unguarded, [], 'Every route must be explicitly classified as public, session, agent, or webhook.');
  assert.deepEqual(mutationsWithoutCsrfReview, [], 'Every mutation needs CSRF or explicit public/webhook review.');
  assert.deepEqual(sessionRoutesWithoutRoles, [], 'Every session route needs a role policy.');
});