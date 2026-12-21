# AI engineering standards — external private reference

Approved bundle: 1.6.0. All eight registered modules are version 1.0. The immutable source commit and approved content fingerprint are recorded in the root lock. This public repository contains only the reference and an offline verifier; the actual standards and detailed audit evidence are not installed or published here.

## Authorized local use

Obtain the private source through the project-approved access mechanism. Maintain a clean checkout outside this public worktree at the exact locked commit. Set `AI_STANDARDS_ROOT` to that directory, then run `python3 scripts/verify-ai-standards-reference.py`. Read applicable instructions and mandatory references directly from that authorized checkout. Never put access keys in source or logs. Verification of bytes and commit is not proof of explicit or implicit activation; exercise both separately in the actual host, using authorized synthetic cases. Use `--export-bytes-only` only to check a separately authenticated source export; it does not establish commit identity or native activation.

Do not run the central installer into this public checkout: that would copy private content into it and could accidentally publish it. A private target may use the approved central installer with clean source/target, existing instruction preservation, exact file lock verification and review. For a public project, use outside-worktree references and do not claim native discovery until verified. Update the version or fingerprint only through a separately approved review; rollback by reverting the lock/instructions and verifier together. No automatic release, paid provisioning, merge or policy changes are authorized by this reference.

## Evidence boundary

The reference is deliberately not a full integration or production-readiness certificate. The private audit and its evidence remain with the project owner. Missing activation or runtime evidence is NOT VERIFIED. Project-specific controls, release gates and human approvals remain in force.

## Verification and exceptions
Use an authorized read-only checkout outside the project. Set AI_STANDARDS_ROOT to its root. Run python3 scripts/check-reference.py before work and on resume. This checks local access, HEAD, cleanliness and approved contents. Independently confirm the authorized remote returns the locked commit via authenticated read. Record SHA, selected IDs, results and evidence privately. Metadata mode checks local wiring only. Neither mode activates skills or approves release.
For an exception submit a review with control ID, scope, justification, mitigation, owner, evidence and expiry. Require dated owner and affected security/safety reviewer approval. Missing or expired decisions block affected work. No exception waives source verification, legal obligations or release gates. Revert the reference change as a unit for rollback.
Keep the source location in authorized private configuration only.
