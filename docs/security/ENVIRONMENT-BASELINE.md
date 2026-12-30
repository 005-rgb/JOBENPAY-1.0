# SANDBOX/LIVE Environment Baseline

Captured before security implementation changes on 2026-12-29 at source revision `d8afa48699116bc0b6771994109da81a9d74b553`.

## Current Behavior

| Surface | Observed behavior |
| --- | --- |
| UI mode | `EnvironmentContext` supports `SANDBOX` and `LIVE`, persists `jobenpay_environment`, and invalidates queries on a switch. Header/sidebar toggles use a confirmation dialog. |
| API client | Operational requests attach `X-Jobenpay-Environment`, `X-Environment`, and an `environment` query parameter. Mutation requests also attach CSRF when a token is available. |
| Middleware | `environmentMiddleware` recognizes `X-Jobenpay-Environment`, `X-Environment`, or query `environment`; operational routes reject a missing/invalid value except dashboard, which silently defaults to `SANDBOX`. It echoes both environment response headers. |
| Agent key | `agentAuth` parses `jp_sbx_` and `jp_live_` and rejects an explicit opposite SANDBOX/LIVE request. It currently sets `req.agent` to `{ id, orgId }` without the parsed environment. |
| Database | Migration 056 adds `environment` to operational rows and includes `LIVE` in the enum. Migration 057 gives `paypal_connections` a unique `(org_id, environment)` connection. Migration 058 disables RLS on listed operational tables, including credentials and transaction data. |
| PayPal credentials | Connection lookups normally filter by both `org_id` and environment. Legacy-schema fallback returns only a SANDBOX connection for SANDBOX requests and no LIVE connection. Some repository helpers still default omitted environment to SANDBOX. |
| PayPal endpoint | `server/src/paypal/client.js` selects Sandbox or Live based on its environment argument; the argument currently defaults to SANDBOX. Live endpoint can be configured through `PAYPAL_LIVE_API_BASE`; Sandbox and Live test overrides are accepted only in `NODE_ENV=test`. |
| Webhooks | Routes exist under `/webhooks/sbx/paypal*`, `/webhooks/live/paypal*`, and are mounted under `/api/v1/webhooks` as well. The route chooses a fixed target environment and checks a token connection's environment. HMAC verification currently proceeds when a signature is absent, uses built-in fallback secrets, derives organization from `x-org-id`/payload when no connection token is supplied, and has a fallback organization UUID. |
| Tests | Environment middleware, API key prefix isolation, PayPal connection separation, webhook cross-environment checks, and transaction isolation have dedicated tests. They ran as part of the full baseline suite; no environment-specific test appeared in its failure list. |

## Safety Boundaries

- This baseline was exercised only with local PostgreSQL and fake/local provider tests. No real PayPal call was made for either mode.
- `server/src/config.js` still rejects a non-Sandbox `PAYPAL_MODE` and a non-canonical `PAYPAL_API_BASE`; this is distinct from per-connection SANDBOX/LIVE selection in the PayPal client.
- Do not infer that a real-money LIVE payout is safe or operational from UI, schema, or mock tests. This project has not been tested against live PayPal credentials or endpoint.

## Preservation Requirements

- Keep both UI modes, the confirmation dialog, environment headers, environment columns, distinct `jp_sbx_`/`jp_live_` keys, per-environment credentials, and existing webhook route contracts.
- Every hardening change must be tested with both SANDBOX and LIVE identifiers against local fakes only. Missing or conflicting environment identity must fail closed; never silently route a money operation to SANDBOX.