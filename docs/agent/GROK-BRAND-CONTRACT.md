# Lumenfold portable Grok-brand compatibility contract

This is the repository-owned subset of the historical Grok sandbox contract. It is not a copy or attestation of the externally provisioned Grok skill. The live platform's separate skill remains outside the Git checkout. See [AGENTS.md](../../AGENTS.md). Adapted from the existing [Cadence portable contract](https://github.com/SalesSquad/cadence/blob/40a307db8c2e5ffcc80f412917699814a022feb4/docs/agent/GROK-BRAND-CONTRACT.md).

## Brand-asset pass:

In Grok, the pending marker is `/workspace/.grok/og-pending`; the portable equivalent is `.grok/og-pending` relative to the workspace root. The marker is stale after 10 minutes. No `wait_tasks` or `get_task_output` on the Grok brand worker; do not make platform task completion a prerequisite to independent product verification. If the task is actually a brand pass, validate the tracked assets, not an imaginary completion. Use `node scripts/brand-check.mjs` to self-check a required custom card, or `node scripts/brand-check.mjs --placeholder-ok` for a plain utility.

## Scope

Grok platform helpers retain their original semantics. Test generic template behavior with isolated fixture roots and shipping Lumenfold identity separately. Never manufacture a .grok environment, disable production authentication, or overwrite actual product branding merely to satisfy tests.

## Atomic hand-over recipes

Stage files outside public/ and then hand them over atomically (workspace-relative paths):

`node scripts/write-atomic.mjs .grok/og.jpg.tmp public/og.jpg`

`node scripts/write-atomic.mjs .grok/x-banner.jpg.tmp public/x-banner.jpg`

`node scripts/write-atomic.mjs .grok/site.json.tmp src/lib/og/site.json`
