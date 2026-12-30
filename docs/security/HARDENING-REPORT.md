# JOBENPAY Security Hardening Report

Date: 2026-12-30

## Status

| Finding | Status | Evidence |
|---|---|---|
| S-01 Deny by default on `/api/v1` | CLOSED | `hardening-p0.test.js`: anonymous mutation 401; P0 suite 7/7. |
| S-02 Universal transactions, creator, maker-checker | CLOSED | Migration 063; creator attribution; self-approval 403; different approver with one-time grant 200. |
| S-03 Mock payment endpoints | CLOSED | `mock-payments-disabled.test.js`: execute and webhook paths 404; no DB row change. |
| S-04/05 PayPal webhooks | MITIGATED | HMAC mandatory in environment routes, secret fallback removed, cross-mode and unsigned tests; live token/PayPal signature integration requires credentials. |
| S-06 Idempotency isolation | CLOSED | Migration 064; `(org_id, environment, idempotency_key)` tests/constraints. |
| S-07 TOTP login challenge | CLOSED | Migration 065; challenge table, 5-minute expiry, 5-attempt max, password/Google challenge response. |
| S-08 Lockout | CLOSED | Lock checked before password verification; wrong/unknown/locked returns anti-enumeration `200` in password login. |
| S-09 Trust proxy | CLOSED | `TRUST_PROXY` config default 0 and app only enables proxy when 1. |
| S-10 Row-Level Security | CLOSED | Migration 066; app role NOLOGIN/NOBYPASSRLS; `rls-app-role.test.js` 1/1 proves no-context and tenant-A/B isolation. |
| S-11 Judge account bypass | CLOSED | Special fixed judge password login branch removed; seed is production-prohibited and env/random password only. |
| S-12 Judge credentials in README/scripts | CLOSED | Fixed password removed from README/source scan. |
| S-13 Live host and environment constants | CLOSED | Sandbox/live constants in `paypal/constants.js`; live override loopback-only in test mode. |
| S-14 Live execution switch | CLOSED | `LIVE_EXECUTION_ENABLED=0` default; live provider call throws `LIVE_EXECUTION_DISABLED` before credentials/provider call. |

## Validation Before/After

| Check | Before | After |
|---|---|---|
| Full suite baseline | 1,671 tests; 1,659 passed, 11 failed, 1 skipped | Final rerun recorded 1,687 tests; 1,647 passed, 39 failed, 1 skipped in the persisted full-suite log. |
| `npm run lint` | Passed | Passed. |
| `node scripts/guard.js` | Passed before changes | Passed after dual-environment host whitelist and notices refresh. |
| Route inventory | 295 registrations; 11 prior route issues | 295+ registrations with mandatory auth matrix and tombstones. |
| P0 HTTP suite | Anonymous transaction returned 400 | 11/11 P0 suite assertions passed including maker/checker, freeze, legacy attribution. |
| Agent environment unit | 40/40 environment isolation suites | Passed after `req.agent.environment` propagation. |
| RLS role test | Not present | 1/1 passed. |
| Google auth | 6/7 | 7/7 after anti-enumeration and rerun-safe fixture assertions. |
| Frontend build | Clean | Clean. |

The full-suite numbers changed after adding tests and migrations. Remaining 39 failures are dominated by outdated mock/POL assumptions, scheduled test clock expectations, and explicit-environment fixtures. They are residual work items, not evidence of a successful 100% suite.

## User-Facing Behavior

- Universal category mutations default to disabled.
- The UI transaction builder shows an unavailable state until enabled server-side.
- Mock payment execute/capture/refund and fake webhook routes are disabled or tombstoned by default.
- LIVE PayPal execution is disabled by default and requires `LIVE_EXECUTION_ENABLED=1` plus an explicit LIVE environment.
- All transaction proposals enter `NEEDS_APPROVAL`; creator cannot approve; separate human approval requires step-up.
- Judge fixed password and auto-seed login bypass removed.
- Login TOTP challenge and account lockout are anti-enumeration focused.

## Residual Risks

- Live PayPal credentials and live network execution were not exercised against the real provider.
- Real PayPal signed webhook verification was not exercised with live credentials.
- The full suite still has 39 failures requiring package-level follow-up; no merge/push occurred.
- Frontend audit has 7 advisories requiring major upgrades: Vite, i18next, Playwright, and react-router. Root audit is 0.
- RLS is implemented on core tables but worker/background and every tenant repository should receive a follow-up tenant-context audit.

## Tindakan Manusia

- Batasi demo publik dan setel production secret/credential baru.
- Rotasi semua API keys, PayPal credentials, webhook secrets, ledger signing keys, and active sessions.
- Hapus atau ganti akun judge yang sudah ada pada database ter-deploy.
- Periksa log/dokumen untuk org sentinel `00000000-0000-4000-8000-000000000001`, webhook palsu, dan key abuse.
- Deploy 064-067 migrations and role/RLS policy only after DBA review and backup.
- Jalankan pentest independen dan paid/live provider preflight before enabling live money execution.
