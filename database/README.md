# PixelForge database

PixelForge uses a PostgreSQL schema with **8 schemas, 89 tables, 110 foreign keys, 714 columns
and 442 check constraints**. The same `database/schema.sql` runs on a production PostgreSQL service
(Neon, Supabase, RDS, Railway) and on the embedded **PGlite** engine used for zero-setup local runs.

| Schema | Tables | Domain |
| --- | ---: | --- |
| `identity` | 14 | Users, roles, sessions, profiles, preferences, API keys, OAuth, devices, pairings, audit, notifications |
| `billing` | 10 | Plans, subscriptions, invoices, payments, credits, coupons, usage |
| `studio` | 21 | Projects, folders, assets, tags, collections, favorites, generations, gallery items, tools catalog, model registry, palettes, style presets, showcase |
| `training` | 8 | Datasets, dataset items/sources, runs, checkpoints, metrics, evaluations, downloads |
| `ai` | 13 | Providers, encrypted credentials, models, conversations, messages, tool calls, agent runs, workspaces, permissions, approvals |
| `community` | 10 | Follows, likes, blog, announcements, contests, badges |
| `support` | 8 | Tickets, FAQ, contact messages, feature flags, settings, legal docs, cookie consents |
| `analytics` | 5 | Page views, events, search queries, error logs, daily stats |

## Apply to production PostgreSQL

```bash
export DATABASE_URL="postgres://user:password@host:5432/pixelforge?sslmode=require"
npm run db:apply
```

`npm run db:apply` executes `database/schema.sql` (idempotent DDL and seeds), then syncs any
foreign keys defined in the schema that an older live database is missing. `sync-constraints.mjs`
compares the live database against a fresh in-memory schema and adds only the missing constraints.
You can also run `psql "$DATABASE_URL" -f database/schema.sql`.

```bash
npm run db:sync      # only sync missing foreign keys
npm run db:audit     # verify tables, columns, FKs, orphan rows and reference data
```

The audit fails if any table/column is missing, a foreign key is missing or different, an `_id`
column has no relationship, an orphan row exists, or reference seed data is missing. The expected
state is 89 tables, 110 foreign keys, 105/105 relational id columns linked, 0 orphans and 0 drift.

## Local development

`Build.exe` starts the local PostgreSQL 16 cluster on `127.0.0.1:5433` and creates the
`pixelforge` database when missing, then launches the API and verifies `/api/health` reports
`postgres` before opening the browser. If `DATABASE_URL` is set and PostgreSQL is unreachable,
the server fails fast with an actionable error instead of silently switching to another database.

Without `DATABASE_URL`, the server opens a file-backed PGlite database at
`data/pixelforge-db/`, applies the schema on first boot, and seeds:

- roles, plans, palettes, style presets, AI providers, feature flags, settings, FAQ, badges
- an administrator account (`ADMIN_EMAIL` / `ADMIN_PASSWORD`; `ADMIN_PASSWORD` is required and
  must be set to a real password of at least 12 characters in `.env`, there is no fallback)
- a sample customer account with a project, asset, generation history and credits
  (`DEMO_EMAIL` / `DEMO_PASSWORD`, at least 8 characters, also required in `.env`)

## Runtime behavior

- Auth: HTTP-only session cookie (`pf_session`, SameSite=Lax, Secure in production), scrypt
  password hashing, session revocation on logout/suspend, login-attempt logging.
- Account: profile, preferences, generations, assets, API keys (`pf_live_…`, stored hashed),
  AI provider credentials (AES-256-GCM encrypted with `APP_SECRET`), notifications, credits.
- Admin: users, roles, status, generations, model registry, feature flags, support tickets,
  audit log and database overview.
- Generations: queued/completed/failed jobs are recorded in `studio.generations`, with
  completed assets in `studio.assets`, credit transactions, usage events and analytics.
  Generation requires a signed-in account, reserves one credit atomically before queueing
  (402 when the balance is zero), enforces the plan's `max_resolution`, and refunds the credit
  exactly once if the job fails.
- Plans and billing: `billing.plans` holds the enforced credit quotas and canvas limits.
  Paid tiers are comparison data in this build; no payment checkout is connected.
- Roles: `customer`, `creator`, `support`, `admin`.
- Sync: desktop pairing codes, device tokens, synced conversations/messages, workspaces and
  AES-256-GCM encrypted provider credentials all hang off `identity.users` through foreign-key
  constraints, so deleting a user or device cascades or nulls every dependent row predictably.
- Integrity: `studio.generation_batches` and `studio.generation_feedback` reference
  `studio.generations(id)`; `studio.style_presets.palette_slug` references `studio.palettes(slug)`.
- Seed idempotency: `support.faq_entries` has a unique question index, `db:apply` updates FAQ
  answers in place, and announcement seeding is guarded, so repeated applies do not duplicate rows.
