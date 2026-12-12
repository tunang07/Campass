# ADR-0001: Dual-Layer Security Boundary (RLS Deny-All + PostgREST REVOKE + Server Actions)

- **Status:** Accepted (Hardened in v4.1 via Migration `0005`)
- **Date:** 2026-12-12
- **Context:** CamPass runs Next.js App Router on Vercel Fluid Compute with Drizzle ORM connected via Supabase Transaction Pooler (`:6543`, `{ prepare: false }`), while browser clients also hold `NEXT_PUBLIC_SUPABASE_ANON_KEY` for Auth SSR and Realtime WebSocket chat.

## Decision
1. **Zero Direct Client Mutations:** All writes and sensitive reads pass exclusively through Next.js Server Actions (`src/actions/*`) and Route Handlers (`src/app/api/*`), which enforce session verification, Zod schema validation, dynamic age checks, rate limits, and explicit ownership predicates (`eq(table.sellerId, user.id)`).
2. **Defense-in-Depth on PostgreSQL / PostgREST (`0005_v41_security_ux_finops_hardening.sql`):**
   - Enable Row Level Security (RLS) on 100% of `public` tables.
   - Explicitly `REVOKE ALL` on all tables, sequences, operational SQL views (`vw_analytics_by_district`, `vw_analytics_by_landmark`), and `pg_cron`/trigger functions (`campass_expire_stale_appointments`, `campass_nightly_cleanup`, `prevent_camcoin_ledger_mutation`) from `PUBLIC`, `anon`, and `authenticated`.
   - Grant `SELECT` **solely** on `public.conversations` and `public.messages` to `authenticated` with strict participant-only RLS policies (`auth.uid() = buyer_id OR auth.uid() = seller_id`) so Supabase Realtime WebSockets work without exposing any other table.
3. **Production Demo-Auth Killswitch:** `isLocalDemoAuthEnabled()` strictly returns `false` whenever `VERCEL_ENV` is present OR `NODE_ENV === 'production'` is attached to a non-`pglite://` database URL.

## Trade-offs & Known Limitations
- **Pro:** Eliminates accidental PostgREST data leaks, prevents anonymous `/rest/v1/rpc/*` DoS attacks, and keeps business logic centralized and unit-testable in TypeScript.
- **Con:** Every read/write incurs a Vercel Function hop (mitigated by Next.js Data Cache / `revalidateTag` on public feeds and Singapore `ap-southeast-1` co-location).
- **Verification:** Proven both locally via `SET LOCAL ROLE anon/authenticated` in Vitest (`tests/unit/phase10-audit-hardening.test.ts`) and against real Supabase Staging via `pnpm run verify:pentest`.
