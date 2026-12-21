# Voice meeting budget admission — staging-only

Approved standards bundle: 1.6.0 (9474b7d2a5f6da82159038ab27d141a898bd8b65). CEAS, AUDIT_AND_EVALS, LEAS, AISES, SECURITY_EVALS, HEAS, EEAS, AIRES consulted; local reference verifier not verified (AI_STANDARDS_ROOT missing).

Observed reproduction: meeting cap $1.80, estimated reservation $1.765, workspace ceiling $2.00; previous fixed increments $0.45/$0.90/$1.80 were all over the remaining $0.20 cap headroom. These are application reservations, not verified provider bills. User declined higher staging ceiling. No entitlement change.

New exact-cent approval uses existing owner membership, entitlement ceiling, and request idempotency. Client checks planned remaining agenda allowance before acquiring microphone or WebRTC; database start atomically checks the same conservative plan before charge or run creation. Explicit approval never implicitly reconnects a stopped meeting. Existing active turns may resume only with at least the planned next-turn allowance. Plan: $0.40 connection plus $0.060 per planned turn, up to 3 per remaining agenda item; interruptions/reconnections may need additional approval. Do not remove reservation checks to permit the current depleted fixture.

Evidence: 14 pure policy checks; 10 rollback-only SQL checks including over-cap denial, exact remainder, replay, altered replay, wrong chair, zero, insufficient start, and exactly funded start; both RPCs service-role only. No provider calls. No actual user audio/latency test. Keep main and production unchanged.
