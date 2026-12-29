# PixelForge database

PixelForge uses a PostgreSQL schema with **8 schemas and 86 tables**. The same
`database/schema.sql` runs on a production PostgreSQL service (Neon, Supabase, RDS,
Railway) and on the embedded **PGlite** engine used for zero-setup local runs.

| Schema | Tables | Domain |
| --- | ---: | --- |
| `identity` | 13 | Users, roles, sessions, profiles, preferences, API keys, OAuth, devices, audit, notifications |
| `billing` | 10 | Plans, subscriptions, invoices, payments, credits, coupons, usage |
| `studio` | 19 | Projects, folders, assets, tags, collections, favorites, generations, model registry, palettes, style presets, showcase |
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

`npm run db:apply` executes `database/schema.sql` (idempotent `IF NOT EXISTS` DDL) and
prints the table count per schema. You can also run `psql "$DATABASE_URL" -f database/schema.sql`.

## Local development

Without `DATABASE_URL`, the server opens a file-backed PGlite database at
`data/pixelforge-db/`, applies the schema on first boot, and seeds:

- roles, plans, palettes, style presets, AI providers, feature flags, settings, FAQ, badges
- an administrator account (`ADMIN_EMAIL` / `ADMIN_PASSWORD`, defaults in `.env.example`)
- a sample customer account with a project, asset, generation history and credits

## Runtime behavior

- Auth: HTTP-only session cookie (`pf_session`, SameSite=Lax, Secure in production), scrypt
  password hashing, session revocation on logout/suspend, login-attempt logging.
- Account: profile, preferences, generations, assets, API keys (`pf_live_…`, stored hashed),
  AI provider credentials (AES-256-GCM encrypted with `APP_SECRET`), notifications, credits.
- Admin: users, roles, status, generations, model registry, feature flags, support tickets,
  audit log and database overview.
- Generations: queued/completed/failed jobs are recorded in `studio.generations`, with
  completed assets in `studio.assets`, credit transactions, usage events and analytics.
- Roles: `customer`, `creator`, `support`, `admin`.
