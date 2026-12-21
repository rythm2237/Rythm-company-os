# Meeting Conversation Orchestrator — isolated candidate

Status: partial implementation, local verification only; not release-ready. No change to production, production data, or launch gates.

## Scope
Reconciles the existing voice pilot, follow-up, validated PCM, meeting entry and governance reference work with current main. Reuses meeting participants, authorization, AI provider gateway, evidence, budget and delivered-turn acknowledgement. Adds typed, deterministic conversation interpretation, authorized name/role resolution, bounded recovery and chair commands; the existing reasoning step receives the interpreted intent and recent delivered conversation. Adaptive speech pause handling and more specific low-confidence recovery replace the shorter fixed pause and generic clarification path. PCM playout uses validated response text, with MP3 fallback.

Chair actions are a closed allowlist, server-authorized and journaled with idempotent event handling. Skipping an agenda item defers it rather than recording completion. Slide operations and agenda completion remain distinct. Pause blocks automatic discussion; ending discussion does not approve decisions or finalize a meeting. Typed input is available during voice operation.

## Verification and release gates
- Run `npm run test:voice-conversation`: intent fixtures, actual migration-backed local PGlite authorization/state tests, existing voice fixtures, PCM protocol, agenda, meeting mode, budget policy.
- Run `npm run typecheck`, `npm run test:w12`, `npm run test:w25`, and `npm run test:phase2:direct-guard`.
- Local regression evidence is not proof of actual conversation quality or latency. Native skill activation, independent review, live transcription, provider usage, browser audio/interruption/reconnection, live database migration, end-to-end conversational acceptance, and live cost/latency remain gated.
- Intent interpretation is rule-based, not a fully general semantic planner. Arbitrary paraphrases, compound intents, cross-language speech, nuanced references, genuine ambiguity and grounding quality require broader evaluation. No unsupported business claims or consequential tool actions may be approved by a model.
- No changes to the model version lock in the speech provider path; provider deprecation migration requires separate compatibility tests.
- Do not use a production or customer meeting. Request approval for staging deployment and migration, provider test scope and budget. Recheck permissions and run regression/negative tests with synthetic accounts and a human-operated meeting before proposing merge.

## Version and rollback
Branch automatic deployment is explicitly disabled. No main integration or production release is authorized. Revert the candidate branch or disable the voice pilot if a staged rollout must be withdrawn. Migration is additive except for replacing the voice agenda checkpoint function with a backward-compatible signature and control enforcement. Before migration, validate rollback SQL and database state on a disposable test instance; restore the previous function and retain the additive journal/columns for evidence rather than deleting records. Do not remove historical transcript/meeting records. A reviewed rollback rehearsal remains required.
