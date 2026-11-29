# Architecture — annoying.

Status: M4.2 participation and approval engine accepted. M4.3 connects that engine to real Capture, Activity, approvals, notifications, currency periods, and taxonomy, including the closeout simplifications. AI-assisted Capture is M4.4. Financial reporting is M4.5.

## Shape and stack

Build a modular monolith: one strict-TypeScript Next.js App Router application, one SQLite database, and one deployable container/service. Use Tailwind CSS, shadcn/ui, Recharts through shadcn Chart, Drizzle ORM, Playwright, and Vercel AI SDK behind provider adapters. Do not add microservices, Redis, a vector database, separate API tier, or global client store for MVP.

```text
Mobile-first browser
  -> Next.js Server Components + Server Actions/Route Handlers
  -> application services (identity/groups, expenses, recurring, notifications, insights)
  -> domain rules + provider ports
  -> Drizzle/SQLite on persistent storage
  -> optional outbound AI adapters (OpenAI, Anthropic, xAI)
```

AI is optional. Manual expense recording completes independently of AI. In-app notification records are created in the same SQLite transaction as request and finalization events. M4.3 reads and marks them read in the product UI. Do not add a worker, event bus, outbox processor, or external queue without a concrete external-delivery requirement.

## Boundaries

```text
src/app/                 routes, layouts, server entry points
src/components/ui/       shadcn-managed primitives
src/components/          shared product compositions
src/features/            auth, groups, expenses, recurring, notifications, insights
src/domain/              money, exchange, time, classifications; framework-free
src/db/                  schema, connection, migrations, seeds
src/providers/           AI and exchange-rate adapters
src/lib/                 config, crypto, small infrastructure adapters
tests/                   integration helpers and Playwright suites
```

The domain imports no Next.js, React, Drizzle, or AI SDK. UI never imports SQLite. Avoid broad barrel exports, generic repositories over one adapter, and provider-specific types outside adapters.

## Ledger data model

`docs/M4_DOMAIN_DESIGN.md` is authoritative for ledger business rules. M4.1 introduced dated household currency periods, stable expenses, immutable revisions and an allocation-era draft schema. M4.2 supersedes that draft with non-monetary participant sets, sealed revision aggregates, transactional request/approval services, durable notifications and scoped idempotency. Actuals are only non-deleted expenses whose current confirmed revision pointer references a sealed proposal applied through an approved request; proposals are never actuals implicitly.

- `user`, `session`, plus selected auth support records.
- `expense_group`, `group_member`, `group_invitation` with roles and secure token lifecycle.
- `household_currency_period` resolves the ledger currency for a local expense date using contiguous half-open intervals.
- `category`, `tag`, and immutable revision assignments use stable household identity and archival rather than destructive deletion.
- `expense` is stable identity/current-state; `expense_revision` preserves exact ledger/foreign details and all corrected content; `expense_participant` records full-amount analytical involvement by stable user ID, independently of membership lifecycle and without shares or allocation amounts.
- `expense_request`, `expense_approval`, and scoped `expense_idempotency` records provide immutable workflow history and retry safety. Authenticated household-scoped ledger APIs serve the real product UI. M4.3 adds read-only currency-period and taxonomy routes plus one request-detail read; it does not replace the M4.2 write engine.
- `recurring_rule` and `expense_suggestion`, separate from actual expenses, with due state, source, confirmation link, and dedupe key.
- `notification` with recipient/read state and history metadata.
- `group_budget` for monthly budget/savings target.
- `ai_configuration` (scope unresolved), encrypted credential envelope, provider/model; `ai_suggestion`/correction evidence and `ai_insight` with deterministic inputs and generated interpretation.

Use stable application IDs, foreign keys, unique/check constraints, transaction-time guards, and explicit household scope. Stored amounts are positive safe-range integer minor units; BigInt intermediates and exact rational rates use half-up final rounding. Rate direction is ledger major units per foreign major unit. Calendar expense dates remain separate from UTC creation timestamps. Never create an instant for a coarse time period.

## Authorization and writes

Server code resolves a secure same-origin session. Every household read/write proves current membership and permission; client IDs are untrusted selectors. M4.2 requires the client-observed revision for update/delete/restore, rejects a stale value before proposal construction, and retains finalization CAS. Cross-period updates require a matching explicit target amount/currency confirmation and never reconvert or relabel history. The engine atomically validates immutable candidates, sealed proposals, idempotency, finalization, notifications, and membership-removal cancellation. External delivery and AI remain independent and can never undo an expense.

Invitation bearer tokens are hashed at rest, expiring, revocable, and transactionally consumed. Auth must provide strong password hashing, session rotation, cookie protections, sensitive-endpoint rate limits, and documented bootstrap/recovery.

## AI, memory, and credentials

- Manual paths never require AI; provider calls have bounded timeout/fallback.
- If credentials are persisted, use authenticated encryption with an instance secret outside SQLite and a rotation plan.
- Select least-necessary group context using deterministic matches, corrections, patterns, and compact summaries—not the full ledger.
- Runtime-validate structured output and require user confirmation for expense suggestions.
- Persist deterministic metrics separately from narrative and enough provider/model provenance for explanation without sensitive prompt/key logging.
- Disclose external transfer at AI enablement.

## Recurring and notifications

Actual expenses, rules, and suggestions use separate tables/state transitions. Confirmation transactionally creates one linked expense. A uniqueness key prevents duplicate suggestions for a rule/due period.

Notification rows are written in the same transaction as the relevant request or finalization event. Mark-as-read is an ordinary authorized write for the recipient in that household and does not resolve the request. The list query stays bounded; the unread count is a separate count. External delivery is later scope and must justify asynchronous infrastructure.

## SQLite and deployment

- One application replica on persistent local/block storage; no unsafe network filesystem or multi-replica shared file.
- Foreign keys, bounded busy timeout, and WAL only after host/backup validation.
- Forward migrations run explicitly after a consistent backup; restore is exercised on a disposable instance.
- Pin Node/package-manager versions in a single container/service with persistent volume, health checks, instance encryption secret, public base URL, and operator-owned backups.

M3 pins Better Auth 1.7.28, Drizzle ORM 0.45.4, Drizzle Kit 0.31.11, and `better-sqlite3` 12.11.1. Node 22.23.1 is the selected and supported runtime. The Better Auth Drizzle adapter’s async transaction callback is incompatible with synchronous `better-sqlite3`, so adapter-level transactions are disabled. Annoying uses explicit synchronous SQLite transactions for bootstrap and invitation claims/finalisation and durable provisioning states for recovery; external Drizzle transactions never attempt to enclose Better Auth calls.

The singleton `instance_state` is authoritative for bootstrap, not the user count. Setup requires an operator secret and a unique fenced attempt identifier. It delegates password/session creation to Better Auth outside application transactions, then transactionally creates the first household/Owner only if that exact attempt still owns the claim. Stale recovery conditionally clears only the observed attempt, so an old request cannot release or complete a newer one. Retrying after auth creation signs into that same account; application code never deletes auth records as compensation.

Direct Better Auth registration is denied for normalized sign-up paths and all methods by the public route wrapper. Invitation tokens are random, hashed at rest, seven-day, and revocable. A short-lived unique claim fences every acceptance; completion verifies claim ownership, expiry, revocation, and token expiry before atomically creating membership, consuming the invitation, and selecting the household. Release is conditional on the same claim identifier. No SQLite transaction spans an awaited Better Auth call. Final-owner removal is one immediate transaction that revalidates the acting Owner, target membership, owner invariant, and deletion. Explicit household operations reject missing or unauthorized identifiers rather than selecting a fallback.

An authenticated account with no household memberships is restricted to accepting a valid invitation or logging out. It cannot enter the household application or create a household. Existing members may create additional households; the creation transaction revalidates a current membership. Household configuration and invitation writes likewise revalidate the required role inside their immediate write transaction. Unexpected database/application failures propagate and are never interpreted as a missing-membership state.

M3.1 databases may contain a stale `provisioning` row with no attempt identifier after the M3.2 column migration. Operator-token-protected recovery may clear only a stale row whose attempt remains null and whose observed start time still matches; initialized instances are never reset and authentication records are untouched.

## Security and privacy

Keep secrets, invitation tokens, and free-text expenses out of client bundles, logs, and errors. Validate startup config; apply least filesystem privilege, required exact-origin checks for browser mutations, Secure/HttpOnly/SameSite cookies, headers, bounded decoded request bodies, and rate limits. Client IP headers are ignored by default and requests share a conservative limiter key. Per-client proxy keys require both an explicit header allowlist and trusted proxy CIDRs, with an origin reachable only through proxies that replace client-supplied headers. No telemetry by default. External transfer occurs only for configured AI with disclosure and bounded payloads.

## Testing and performance

Prefer Server Components, authorized direct queries, bounded pagination, selected columns, parallel independent reads, and small client islands. Add dynamic chart/provider loading only when measurement supports it.

- Unit: money/rates/rounding, dates, classifications, policy, dedupe, aggregates, bounded context.
- Integration: migrated temporary SQLite, constraints, invites, isolation, mutations, outbox, reconciliation.
- Contract: AI adapters using structured fixtures, timeout/error cases, and no live paid calls in default CI.
- Playwright: auth, group switching/invites, quick capture with AI down, correction, notifications, dashboards at narrow/mobile/desktop viewports.
- Visual/accessibility: focus, no overflow, reduced motion, chart alternatives, intentional screenshots.

## Open decisions

Self-hosted account recovery; group-level AI key rotation; audit/retention beyond immutable revisions; single-container TLS/base URL/backup/RPO/RTO; trusted reverse-proxy client-IP headers. External exchange-rate providers are not part of the approved M4 ledger path.

