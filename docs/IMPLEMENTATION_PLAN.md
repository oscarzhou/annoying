# Implementation Plan — annoying.

Status: M3 accepted; M4.1 foundation completed; M4.2 participation and approval engine accepted. M4.3 real expense UX and focused closeout is the current milestone. Later milestones are M4.4 AI-assisted Capture, M4.5 Financial Queries and Insights, M5 AI memory, M6 recurring expenses and budgets, and M7 production release.

## Proportionate workflow

- Small UI changes: lint, strict type checking, and relevant browser verification.
- Feature changes: relevant unit, integration, and end-to-end tests.
- Milestone completion: full lint/type/test/e2e gates, production build, and visual/accessibility review.
- Never weaken an existing check. Present the diff and verification evidence for review; do not create Git commits unless explicitly requested.

## M0 — Foundation approval

Architecture, stack, requirements, design source of truth, and local skills approved. Product defaults: Owner/Member roles; first-user bootstrap then invitation registration; single-use seven-day invitations; group-level AI configuration; customizable default categories; recoverable soft deletion with lightweight history; in-app notifications; English-first UI; Carbon dark mode as the primary experience; single-container deployment with persistent SQLite.

## M1 — Application scaffold and design system

Deliverables: strict TypeScript Next.js App Router project; Tailwind and shadcn semantic tokens; responsive shell with persistent mobile bottom navigation; shared charts; lint/type/test/Playwright scripts. The original M1 colour foundation is superseded by Carbon in M2.5.

Acceptance: clean install; lint and typecheck pass; production build succeeds; 390px is the primary design viewport with 320px/375px compatibility and desktop enhancement; tokens and shadcn components avoid page-local visual systems.

## M2 — Interactive mobile-first UI prototype

Deliverables: navigable Dashboard, Activity, Quick Add, Insights, and Settings using realistic in-memory data; mock create/edit/filter/confirm flows; responsive charts; loading/empty/error designs; simulated AI labels and failure-safe manual entry.

Acceptance: ordinary capture is designed toward under 10 seconds and recurring confirmation under 3 seconds; classifications may remain unclassified/pending; quick add is available everywhere; local save updates visible activity/summary; all main screens and charts work at 320/375/390px and desktop without unintended overflow; screenshots and browser verification are captured.

## M2.5 Part A — Carbon visual pilot and smart capture

Replace the initial warm-neutral interface with the approved Carbon cyber-minimal system without rebuilding the application. Add URL-based main navigation, locally hosted Space Grotesk/Geist typography, exact 44px interactions, accessible drawer focus, expanded stable categories, optional tags, and a shared Smart/Manual capture draft. Essential capture controls remain immediately visible. Deterministic parsing and responsive history autocomplete use the shared mock ledger and never claim live AI.

Acceptance: explicit amount/currency/date win over inferred values; historical time is never invented; selecting history never overwrites explicit input; manual save works without inference; tags remain independent; shared totals still reconcile; exact target viewports, keyboard/focus, autocomplete, loading/error/empty states, production build, and Carbon screenshots pass review.

Review gate: stop after Home, Capture, and shared-shell approval. Part B applies the approved Carbon language to Activity, Insights, Settings, and future authentication designs and resolves remaining M2 review findings without expanding into backend work.

### M2.5 Part A.1 — Mobile interaction remediation

Capture moved to a full-screen mobile route with normal document scrolling and keyboard-aware layout recovery. Searchable currency and category pickers, consistent date/time controls, improved history autocomplete, and deterministic tag suggestions were added without changing the shared draft or financial rules.

Physical iPhone acceptance recorded 8 passes and 1 pending item: autocomplete. Numeric and text keyboards, currency selection, date reset, classification, tags, complete capture, and keyboard dismissal/layout recovery passed on the device. Autocomplete was subsequently verified by automated Chromium and WebKit browser tests for newly created session records, case-insensitive prefix/token/substring matching, unrelated-query suppression, and preservation of explicit fields. Browser emulation is supporting evidence and is not represented as additional physical-device verification.

## M2.5 Part B — Carbon completion

Complete the Carbon migration across Activity, Insights, and Settings; keep one in-memory ledger and shared financial helpers; split oversized prototype screen boundaries; verify same-session capture autocomplete; and preserve the physically accepted Capture architecture. Settings must label prototype, preview, planned, and disconnected states honestly. Detailed M3 direction lives in `docs/M3_PROPOSAL.md`; no persistence or authentication belongs in Part B.

Acceptance: Activity is a compact searchable grouped ledger with exact filtered totals and shared transaction rows; Insights presents period navigation, trends, budget, category, classification, tag, recorded-by, and explicitly simulated analysis without fabricated data; Settings exposes compact grouped navigation and dedicated configuration previews; all supported browser viewports, Capture regression tests, lint, type checking, unit tests, Playwright, and build pass.

## M3 — Authentication, groups, and invitations

Establish SQLite, Drizzle ORM, checked-in migration infrastructure, Better Auth tables, persisted instance initialisation state, households, memberships, and invitations. Implement strong sessions/passwords, operator-token-protected and concurrency-safe first-user bootstrap, restricted registration endpoints, invitation-only subsequent registration, multi-household switching, Owner/Member authorization, and single-use seven-day invitations. Every household read/write is server-authorized.

Acceptance: bootstrap credential validation, initialisation-state persistence, concurrent and partial-failure recovery, and the actual Better Auth/application transaction boundary are verified; direct registration cannot bypass bootstrap or a valid invitation; household authorization rejects unauthenticated, non-member, cross-household, and forged-identity requests; invitation consumption is hash-at-rest, replay-safe, and concurrency-safe; the final Owner cannot be removed; prototype financial records and session storage never appear as real household data. Clean migrations, restart persistence, integration/security tests, mobile authentication flows, full quality gates, and production build pass.

Review and approve `docs/M3_PROPOSAL.md` before implementation.

### M3.1 — Household creation discoverability

Physical-device feedback is corrected as follows: initial household creation during bootstrap passed; additional household creation was not verified because its entry point could not be found; household switching and cross-household data isolation were therefore not verified rather than failed; all other previously exercised physical-device flows passed.

Expose Create household and current-household management inside the global selector even when the user has one household. Show every membership with role and default currency. Reuse the existing authenticated creation route and atomic SQLite write so the creator becomes Owner, the new household becomes active, and its real empty state appears immediately. Reject explicit household identifiers that are not memberships rather than falling back to another household.

Acceptance: browser tests create and switch among multiple households, persist the active selection across refresh/navigation, verify currency/timezone/member/role context including different roles for one user, reject forged identifiers, and confirm real households never display prototype expenses. Physical iPhone verification subsequently passed additional household creation, switching, selection persistence, and household configuration isolation.

### M3.2 — Security, concurrency, and recovery hardening

Fence setup and invitation state transitions with unique attempt identifiers and conditional release/completion. Recover stale setup and invitation claims without allowing old requests to affect newer work. Keep Better Auth calls outside SQLite transactions, bind successful account identity to the auth response rather than client email, and never delete auth records as compensation. Make final-owner removal one immediate authorization/invariant/delete transaction. Normalize and restrict public registration paths, require exact origins and bounded JSON for mutations, validate supported household configuration, and use shared rate-limit keys unless an explicit trusted-proxy policy is configured.

Acceptance: forward migrations apply to clean and existing M3 databases; focused integration tests use migrated temporary SQLite and the production services to cover fencing, recovery, revocation, atomic membership/consumption, final-owner invariants, and normalized registration restrictions. Endpoint/browser tests cover missing/forged identifiers, stale membership, logout/session isolation, invitation replay, and prototype-data isolation. Lint, typecheck, unit/integration, Playwright, and production build pass under Node 22.23.1. Physical M3/M3.1 acceptance remains valid; M3.2 security flows are browser-verified unless explicitly recorded as retested on hardware.

## M4 — Real expense engine

`docs/M4_DOMAIN_DESIGN.md` is the authoritative design for M4. Extend the M3 SQLite/Drizzle foundation and existing migration pipeline; do not create a second database or direct-CRUD bypass.

### M4.1 — Ledger foundation

Add dated household currency periods and lifecycle backfill, exact BigInt/rational money rules, persistent household taxonomy, stable expense/immutable revision schema, the historical allocation-era draft, request/approval/idempotency primitives, and the pure participant-consent policy resolver. The allocation model in this completed milestone is superseded by the authoritative participation model and forward migration in M4.2. Currency settings cannot directly overwrite ledger currency; the public confirmed effective-date flow remains deferred. No public expense CRUD, approval routes, notifications, external FX, or real expense screens are included.

Acceptance (historical M4.1 gate): clean and populated M3 migrations retain identity data; bootstrap and additional-household provisioning atomically create currency/taxonomy state; currency period boundaries, local dates/DST, exact 0/2/3-exponent money, FX provenance, then-current allocation checks, scope/immutability constraints, and approval policy matrices pass automated tests. M4.2 removes allocation runtime behavior and replaces it with non-monetary participation. Full M3 regressions, Playwright, production build, diff checks, implementation notes, and the review package pass under Node 22.23.1. Physical-device testing is not claimed for this non-interactive foundation.

### M4.2 — Participation and approval engine

Replace the superseded allocation draft with non-monetary participant sets by forward migration. Implement authorized create/update/delete/restore, decision, withdrawal, cancellation, detail/history, request inbox and notification services using sealed revision aggregates, frozen candidates, base-revision compare-and-swap, scoped idempotency fingerprints, membership-removal cancellation, and atomic actual-state transitions. Add foundational canonical actual/member aggregation with explicit currency scope; full reporting remains M4.4. Do not duplicate M4.1 database infrastructure.

Acceptance: clean installs and empty M4.1 upgrades migrate; populated allocation-era databases fail before destructive change pending an approved lossless plan. Participant scope/sealing, immutable requests/decisions, client-observed revision conflicts, explicit cross-period amount/currency confirmation, archived taxonomy history, typed authorized reads, approval policy matrices, tombstone delete/restore, pending exclusion, membership cancellation actor provenance, idempotency, exact money/date bounds, durable notification dedupe/rollback and household/member metric semantics pass migrated-SQLite tests. The full lint, type, unit/integration, Playwright and production build gates pass under Node 22.23.1. No M4.3 UI or physical-device verification is claimed.

### M4.3 — Real expense UX and notifications

Connect the accepted M4.2 engine to authenticated Capture, Activity, expense detail and history, the Approval Inbox, the Notification Centre, currency-period settings, category and tag management, and a minimal real Home. Manual capture stays independent of AI. Ledger currency comes from the expense date's currency period. A current participant may directly update description and time of day; any other update follows the ordinary approval policy. The server compares canonical content and does not accept a client skip-approval flag. Pending requests stay out of actual spending. UPDATE, DELETE and RESTORE send the revision the user observed. Notification reads stay recipient-scoped and do not resolve approvals. Only a current Owner can change currency. Any current member can create, rename, and archive categories and tags after an explicit action; inference may select an existing category but must not create one. Referenced taxonomy is archived, not deleted. GET taxonomy is read-only. Prototype `/demo` data stays isolated from real households. AI-assisted capture is M4.4. Financial queries, search, and Insights are M4.5. No AI provider, external FX, splitting, settlement, recurring automation, or push delivery in this closeout.

Acceptance: self and shared capture, the description and time-of-day exception, approval and rejection, pending edits, stale revision conflicts, delete and restore, withdrawal, notification deep links, currency periods, explicit category creation, and household isolation pass against persisted synthetic households. Physical-device testing is a checklist in `M4.3_CLOSEOUT_REPORT.md` and is not claimed by automation.

### M4.4 — AI-assisted Capture

Add reviewable category and tag suggestions for capture. Do not start financial analytics here. Manual capture remains usable when AI is unavailable. New suggested categories still require explicit confirmation before creation. Default CI uses no paid provider calls.

### M4.5 — Financial Queries and Insights

Replace prototype totals and charts with canonical persisted queries, search, historical autocomplete, reconciliation, and period-aware reporting. Do not combine unlike currencies.

## M5 — AI memory and personalization

Add bounded group memory, correction feedback, and encrypted server-side credential handling. Manual capture remains independent and AI output stays reviewable.

## M6 — Recurring expenses, budgets, and financial intelligence

Add recurring rules and due suggestions with durable deduplication, budgets, and user-initiated insights that keep deterministic facts separate from generated interpretation. Actuals, rules, and suggestions remain separate.

## M7 — Production release

Complete behavioral/accessibility/performance coverage, 320/375/390px and desktop polish, installable PWA work, production single-container packaging, persistent-volume migrations, health checks, backup/restore exercise, security/privacy review, and release runbook.

## Git and review

Use `codex/` branches only when requested. Keep changes coherent with tests/migrations/docs, preserve unrelated work, and exclude generated artifacts. Report product impact, data/security risk, command results, browser evidence, mobile screenshots, and remaining issues before any requested commit.
