# Security Hardening Decisions

Date: 2026-12-29

| ID | Decision | Rationale |
| --- | --- | --- |
| HD-01 | Preserve existing SANDBOX and LIVE UI, header, database fields, API-key prefixes, credentials, webhook paths, and mode separation. | These are explicit product invariants for this hardening task. |
| HD-02 | Exercise both modes only through local fake providers and fake credentials. No external payment, AI, production DB, or public server calls. | Prevent real-money or production side effects during security validation. |
| HD-03 | An operational request with a missing, invalid, or conflicting environment identity is rejected; do not infer SANDBOX for a money path. | Prevent silent cross-mode fallback and make execution context explicit. |
| HD-04 | A webhook that cannot be cryptographically verified, has no configured per-environment secret/connection, times out, or resolves to a different environment is rejected without mutation. | Fail closed and preserve event/environment integrity. |
| HD-05 | Keep `docs/spec/*` unchanged. Add forward-only migrations for schema hardening; never rewrite applied migration files. | Respect the repository's spec lock and migration checksum policy. |