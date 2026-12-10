# Supabase + Vercel retirement plan

## Target
- GitHub: source, CI/CD, release artifacts.
- Cloudflare Workers: Next.js application/API runtime.
- Cloudflare D1: research runs, reports, hypotheses and evidence.
- Cloudflare R2: optional large research artifacts if GitHub Releases cease to be the canonical artifact store.
- Cloudflare Containers: Python/pandas canonical research engine.
- No Supabase or Vercel dependency in the final production runtime.

## Current verified source state
- `app/api/research/route.ts` previously called Supabase REST directly.
- `api/research_engine.py` is a Vercel Python function using pandas and the canonical SMC pipeline.
- `vercel.json` contains Vercel-specific Python function settings.
- `app/page.tsx` labels research history as persisted in Supabase.
- The historical dataset and MTF/report artifacts are already published as GitHub Releases.

## Data model
D1 migration `migrations/d1/0001_smc_records.sql` creates an append/update JSON envelope table. This deliberately preserves every source column in `payload_json` during the first migration. It avoids destructive schema assumptions while the production Supabase schema and foreign keys are being inventoried.

## One-time data migration
The script `scripts/migrate_supabase_to_d1.mjs` exports all rows from:
- smc_research_runs
- smc_reports
- smc_hypotheses
- smc_evidence

It imports them into D1 with deterministic resource-prefixed IDs and upserts. It never deletes source rows. The run must report source counts and then be reconciled against D1 counts before cutover.

Required CI secrets:
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY (temporary, migration-only; never put in source)
- CLOUDFLARE_ACCOUNT_ID
- CLOUDFLARE_API_TOKEN (D1 edit + Workers deploy scopes only)
- CLOUDFLARE_D1_DATABASE_ID

## Required cutover sequence
1. Obtain a verified Supabase export and inspect real table definitions, primary keys, foreign keys, RLS policies and row counts.
2. Provision D1 and apply the SQL migration.
3. Run the import script; compare counts and representative records for all four resources.
4. Deploy the Cloudflare Python engine container and Cloudflare application Worker.
5. Verify canonical research execution, reports, history, hypotheses, evidence, replay and lineage in the Cloudflare deployment.
6. Switch the production hostname to Cloudflare and verify browser routes, API writes, logs and rollback.
7. Remove Supabase URL/key and all Supabase SDK/REST references from the production branch; remove Vercel configuration and workflows.
8. Only after the Cloudflare production cutover is verified and a final backup is retained: revoke the temporary Supabase key, pause then delete the Supabase project, and delete the Vercel project. Those external account deletions are intentionally not performed by this code migration.

## Blockers to final retirement
- The linked Supabase connector currently returns no accessible projects, so production schema/row counts/RLS cannot be inspected from this session.
- The linked Vercel deployment context currently returns no linked projects for this repository.
- No Cloudflare account binding/database ID or deploy credentials are available to this session.
- The current Python engine must be containerized for Cloudflare; simply deleting `vercel.json` would break research execution.

## Acceptance criteria
- Zero Supabase URL, key, SDK, REST or runtime references in application source and CI.
- Zero Vercel config, runtime, deploy workflow or project dependency.
- D1 source and destination counts match for all four resources.
- Research API GET/POST flows pass against D1.
- Python research engine executes in Cloudflare Container and matches canonical regression fixtures.
- Production hostname serves only Cloudflare.
- Vercel and Supabase resources are deleted only after verified cutover and retained backup.
