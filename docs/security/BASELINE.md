# Security Hardening Baseline

Date: 2026-12-29  
Source revision: `d8afa48699116bc0b6771994109da81a9d74b553`  
Runtime: Node.js `v22.23.5`, PostgreSQL `16` in a disposable local container.

## Isolation

- PostgreSQL ran on loopback port `55434` in container `jobenpay-security-baseline-20261229`, with no persistent volume. Existing containers and `.env` were not modified.
- Migrations and synthetic seed ran against the disposable database. Test-suite schemas are created and dropped by `scripts/test-suite.js`.
- Runtime-only secrets were freshly generated for this shell. PayPal credentials, AI key, SMTP credentials, and Google client ID were blanked; AI provider was `replay`. PayPal test overrides used loopback only. No production database, public application server, real PayPal API, or real AI API was accessed.
- The seed script printed a synthetic demo agent key to the terminal. It is not recorded here; the temporary database/container will be removed after baseline capture.

## Results

| Check | Result |
| --- | --- |
| `npm test` | 1,671 tests; 1,659 passed, 11 failed, 1 skipped; exit 1 |
| `npm run lint` | Passed |
| `node scripts/guard.js` | Passed |
| `npm audit` (root) | 2 advisories: 1 critical (`cross-spawn`), 1 moderate (`semver`) |
| `npm --prefix web audit` | 7 advisories: 1 critical, 3 high, 3 moderate |

The full suite includes unit, integration, security, and concurrency test directories. Baseline failures reported:

- `server/test/integration/payments_api.test.js`: execute amount expected `25000`, got `2500000`; capture and refund returned 500 instead of 200; transaction list omitted the executed transaction; transaction detail returned 404 instead of 200.
- `server/test/security/ai-eval-scheduled.test.js`: the intended far-future schedule case is already in the past relative to the test clock and fails with `Scheduled time cannot be in the past` instead of `SCHEDULE_OUT_OF_RANGE`.
- `server/test/security/idor-routes.test.js`: route inventory flags four handshake reads as unhandled.
- `server/test/security/route-coverage.test.js`: `POST /verify/receipt` is not classified as session-protected or explicitly sessionless.

`server/test/unit/config-sandbox.test.js` passed 4/4 independently with the clean environment. A first full run had two extra config-test failures because a process-wide local PayPal override was inherited by subprocesses; that override was removed and the full baseline above was rerun without it.

## Scope Notes

- Existing staged documentation/branding changes were left untouched.
- No production or real-provider behavior was exercised. The baseline establishes local code behavior only.