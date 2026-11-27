# annoying.

**annoying.** is an early-stage, mobile-first household expense application. M3 adds real local authentication and household identity while the expense engine remains an isolated prototype.

This repository is not production-ready. Real accounts and households never receive the synthetic prototype expenses.

## Current implementation

- Next.js App Router, TypeScript, Tailwind CSS, and shadcn/ui.
- Better Auth 1.7.28 email/password authentication with database sessions.
- SQLite through `better-sqlite3` 12.11.1 and Drizzle ORM 0.45.4 with checked-in migrations.
- Operator-token-protected, fenced first-user bootstrap; claim-fenced invitation-only registration; and transactional Owner/Member household authorization.
- A global household selector with discoverable additional-household creation, role/currency context, and persisted switching.
- Responsive Home, Activity, Capture, Insights, and Settings experiences.
- URL-based main navigation and persistent mobile capture access.
- In-memory/session-scoped mock expenses shared across screens.
- Exact integer minor-unit calculations and deterministic mock currency conversion.
- Deterministic natural-language hints and history-based autocomplete.
- Recharts visualisations through the shared shadcn Chart wrapper.
- Vitest and Playwright coverage at 320×740, 375×812, 390×844, and 1440×900.

Persistent expenses, durable recurring rules, production notifications, live AI, provider credentials, automated email delivery, and self-service account recovery are **not implemented**.

## Local development

Use the Node.js 22 LTS version pinned in `.nvmrc` (22.23.1) and npm. Node 20.17 is not supported by Better Auth’s current cryptography dependencies.

```bash
npm ci
npm run db:migrate
npm run dev
```

Copy `.env.example` to `.env.local`, generate strong `BETTER_AUTH_SECRET` and `SETUP_TOKEN` values, configure exact trusted origins, then open the configured URL. The first setup requires the operator token. Later registration requires a single-use invitation created by a household Owner.

Quality commands:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

Playwright uses the production server, so run a successful build before invoking the end-to-end suite directly after source changes.

## Product and engineering documentation

- [Product requirements](docs/PRD.md)
- [Carbon design system](docs/DESIGN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Agent engineering guide](AGENTS.md)

All committed financial records, household names, and member identities are synthetic fixtures. Do not add real financial data, credentials, exported databases, or identifying screenshots to the repository.

## Agent skills

The three project-authored skills under `.agents/skills/` are version controlled. Externally maintained skills are recorded by source and hash in `skills-lock.json` and intentionally excluded from Git to avoid silently vendoring third-party material.

On Windows, install or refresh the external skills with:

```powershell
./scripts/install-agent-skills.ps1
```

See [Agent skill management](docs/AGENT_SKILLS.md) for sources, licensing notes, and manual commands.

## Environment and data

`.env.example` documents the required database path, authentication secret, setup token, exact base URL, and trusted origins. Never commit populated environment files or database files. Production requires HTTPS, Secure cookies, a persistent local/block-storage SQLite volume, and an explicitly trusted reverse proxy configuration if client-IP rate limiting is expected. Forwarded client addresses are ignored by default; configure both trusted header names and proxy CIDRs only when the origin is exclusively behind a proxy that replaces client-supplied values. Wildcard trusted origins are rejected.

Migrations are generated with `npm run db:generate` and applied explicitly with `npm run db:migrate`. Back up a deployed database before migration. The synchronous `better-sqlite3` driver cannot host Better Auth’s asynchronous adapter transaction callback; Better Auth operations therefore run sequentially, while Annoying bootstrap and invitation claims use explicit SQLite transactions and recoverable provisioning state.

Account recovery is operator-assisted and intentionally deferred: no SMTP or password-reset delivery exists in M3. An operator must restore access using a documented future recovery command or a database backup; do not edit password hashes manually.

## Licence

No project open-source licence has been selected. Copyright law therefore reserves project rights by default. A licence must be chosen explicitly before inviting external reuse or contributions. Third-party packages and agent skills remain governed by their own licences.
