@AGENTS.md

# ThawKit

AI-powered interactive funnel platform (lead magnets, scorecards, assessments, waitlists, onboarding). Core = a visual campaign/funnel editor (canvas, Layers tab, right style panel) + a per-funnel CMS. Funnels publish as immutable versions. Much of the editor is benchmarked from Ycode (https://github.com/ycode/ycode/) and tailored to ThawKit.

Longer history and rationale: `handoff.md` (untracked, from claude.ai chats; some of it is stale, see "Known issues").

## Status (Dec 2026)

- **Built:** auth (better-auth + orgs, 2FA, passkeys), Polar billing, Resend email, workspace/campaign list, campaign editor (pages, layers, canvas, URL state, autosave), asset manager (UploadThing images + SVG, YouTube/Loom links, folders), CMS collections (EAV), sample "Quiz"/"Quiz Categories" collections, `quiz` editor element, CMS Global Variables phases 1–6.
- **Not built:** public funnel renderer/runtime (submissions, contacts, answers), quiz page type, scoring rules, AI funnel generation (no AI SDK or LLM code exists), `/a/…` asset proxy, live collaboration.
- **Deferred until the renderer exists:** globals Phase 7 (snapshot globals into `compiledSchema`), runtime tables, quiz answer storage.

## Stack

Next.js 16.3 (App Router, `src/proxy.ts` replaces middleware) · React 19.3 · TypeScript strict · Tailwind 4 + shadcn/Radix/Base UI · Zustand 5 · TipTap 3 · dnd-kit · Zod 4 · PostgreSQL via `pg` · drizzle-orm / drizzle-kit **1.0.0-rc.4** (RQBv2) · better-auth 1.7 (`@better-auth/drizzle-adapter/relations-v2`, `@better-auth/passkey`) · Polar (`@polar-sh/better-auth`) · Resend · UploadThing v7.

Deploy target: Docker on a self-hosted Coolify VPS (not Vercel). Dev DB: local Postgres.

## Commands

```
npm run dev        # next dev
npm run build      # next build
npm run lint       # eslint
npm test           # vitest run -c tests/vitest.config.ts (Vitest 3.2 + jsdom + Testing Library)
npm run test:watch
npx tsc --noEmit   # typecheck (currently ~130 pre-existing errors, see below)
npx drizzle-kit generate --name <name>   # new migration from src/drizzle/schemas/*.ts
npx drizzle-kit generate --explain       # dry run; renames need --hints '<json>' (no interactive prompt here)
npx drizzle-kit migrate
```

Only run tests when a task needs them; Ted doesn't run them routinely. Vitest is held at 3.x because 4+/5 need `@types/node` >= 22 and the project pins `^20`.

Stale `.next` cache on Windows causes random 404s on editor routes after a cold dev restart: `Remove-Item -Recurse -Force .next`.

## Env vars (names only)

Validated in `src/lib/env.ts`: `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, `POLAR_SUCCESS_URL`, `POLAR_SERVER`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `UPLOADTHING_TOKEN` (+ optional legacy `UPLOADTHING_SECRET`/`_APP_ID`), `NODE_ENV`.
Read directly via `process.env`: `DATABASE_URL`, `DATABASE_POOL_SIZE`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GITHUB_CLIENT_ID/SECRET`, `DISCORD_CLIENT_ID/SECRET`, `NEXT_PUBLIC_DOMAIN`, `PLAYRIGHT_PREVIEW_SECRET_TOKEN`. Tests: `TEST_DATABASE_URL`.

## Layout

```
src/app/(auth)/                     login, signup
src/app/(main)/workspace/           campaign list, org switcher
src/app/(main)/campaign/[campaignId]/edit/
  pages/[pageId]/                   editor  (?view=&tab=&layer=&edit=)
  cms/ , cms/[collectionId]/        CMS; cms/globals = Global Variables (reserved segment, see lib/editor/cms-url.ts)
  forms/, settings/
  _components/                      all editor UI (Canvas, LayersTree, RightPanel, editorRightPanel/*, CMS/*)
src/app/api/auth/[...all]           better-auth handler
src/app/api/uploadthing/            UploadThing router
src/actions/editor/                 server actions: editor-actions (pages, save, publish), editor-read-actions,
                                    asset-actions, collection-actions, global-actions
src/actions/workspace/              campaign creation, team, org overview
src/lib/editor/                     bootstrap (read path), read/ (queries, guards), write/ (mutations, zod schemas),
                                    editor-url / cms-url, element catalog/templates
src/lib/auth/                       auth.ts (better-auth config), require-org-permission, require-campaign-permission
src/lib/assets/, src/lib/quiz/      asset pipeline; quiz normalize/resolve/validate
src/stores/editor/                  Zustand stores; hydrate-editor-stores.ts
src/drizzle/                        db.ts, schema.ts (barrel), relations.ts (RQBv2), schemas/*, migrations/
src/types/funnel.ts                 Layer, PageType, collection/global types
tests/<feature>/*.test.ts           vitest
```

## Data model

- Tenancy: better-auth `organization` = Workspace. `campaign` (org-owned) 1:1 `funnel` (`funnels.campaign_id` UNIQUE).
- Org-scoped (`organization_id`): `campaigns`, `funnels`, `assets`, `asset_folders` (RLS enabled on asset_folders only), `component`, `layer_style`.
- Funnel-scoped (`funnel_id`, no org column; scope via join to `funnels`): `pages` (layer tree in `layers` jsonb), `funnel_versions` (export `funnelVersion`), `collections` (+ fields/items/item_values/imports, EAV), `global_variables`.
- Dual-row composite PK `(id, is_published)` + soft delete: assets, asset_folders, collections* tables. Globals are single-row, hard delete.
- Publishing: `publishFunnelAction` (editor-actions.ts) is the only publish path. It snapshots pages into `funnel_versions.compiled_schema` and flips `is_current`.
- Question categories are the "Quiz Categories" CMS collection; there is no `question_category` table. `audiences` is still a commented-out WIP stub in funnel-content-schema.ts.
- Runtime tables (contacts, submissions, answers) don't exist; write them fresh for Postgres when the renderer work starts.
- Migrations: `src/drizzle/migrations/` (initial `20261028082426_needy_norrin_radd`, `20261210205845_global_variables`, `20261212214919_rename_funnel_versions`). `drizzle.config.ts` globs `schemas/*.ts` and excludes `relations.ts` on purpose.

## Conventions

- **Authorization:** every server action starts with a gate. Campaign content: `requireCampaignEditPermission` / `requireCampaignScope` (`lib/editor/read/guards.ts`) → returns `{organizationId, funnelId}` derived server-side. Child resources: `requirePageInCampaign`, `requireCollectionInFunnel`. Never trust client-supplied org/funnel ids. Missing and foreign resources both throw the same `NotFoundError`.
- Editor data goes through server actions, not API routes. Actions return `ActionResult<T>` (`{success, data} | {success:false, error}`).
- Table names plural snake_case, exports singular camelCase (`campaign` → `"campaigns"`); better-auth tables singular. Remaining exceptions: `component`, `layer_style`.
- One schema file per domain; relations only in `src/drizzle/relations.ts`. `db.query.<key>` keys = barrel export names.
- Editor state: `usePagesStore.pages` = page metadata; `pagesByPageId` = in-memory working copy of each page's layers. Never call these "drafts". Autosave debounce 2 s (`AUTOSAVE_DEBOUNCE_MS`), publish only on explicit action. `pageType === "landing_page"` is the index page (no `is_index`).
- CMS holds content only, never respondent data. Quiz answers belong in future runtime tables.
- Global variable bindings allowed on pages, not offered inside components.
- Quiz parts are locked, style-only child layers; content comes from the CMS.
- Pruned features stay commented out, not deleted (`useExternalPasteStore`, `ImportHtml`, `ExportHtml`).
- Tests: `tests/<feature>/*.test.ts`, `server-only` stubbed, DB tests gated on `TEST_DATABASE_URL`.

## Working with Ted

- Plan first for non-trivial work (benchmark against Ycode, list gaps, phased plan); implement one phase at a time. Plans go in `docs/` when asked.
- Edit files in place; no `.patch` files.
- No `git pull` / commit / push unless asked.
- Respect scoped instructions ("no tests", "diagnosis only").

## Known issues & gotchas

- **Typecheck is red (~130 errors, Dec 13).** Main sources: `actions/workspace/team.ts` (pre-RQBv2 `where` + missing `@/lib/emails/admin-email-change-request`); `html-layer-converter.ts`; `lib/templates/*` (`@/types/editor/*` missing); shadcn components importing `@/src/ui/*`; editor components `PageSelector`, `RichTextEditor`, `LinkSettings`, `ImageSettings`, `InputSettings`.
- `/ycode/api` fetch calls left over from Ycode are slated for removal; don't build on them.
- `src/drizzle/schemas/enums.ts` is still all `mysqlEnum` and unused, but sits in drizzle-kit's schema glob.
- Polar client in `lib/auth/auth.ts` hardcodes `server: "sandbox"` and reads `process.env` instead of `env.POLAR_SERVER`.
- `effect` pinned to 3.17.7 with an `overrides` entry for drizzle-orm. Don't bump without testing drizzle.
- `eslint-config-next` 16.2.4 vs `next` 16.3.5.
- npm 11 skips dependency install scripts by default (esbuild, unrs-resolver, msgpackr-extract were skipped on the Vitest install). Run `npm install-scripts ls` if a native tool misbehaves.
- Floating text toolbar fix (Oct 2026) never confirmed working; verify on localhost before touching `useCanvasTextEditorStore`.
- `docs/*.md` plans are historical.
