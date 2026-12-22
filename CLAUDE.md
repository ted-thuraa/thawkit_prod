@AGENTS.md

# ThawKit

AI-powered interactive funnel platform (lead magnets, scorecards, assessments, waitlists, onboarding). Core = a visual campaign/funnel editor (canvas, Layers tab, right style panel) + a per-funnel CMS. Funnels publish as immutable versions. Much of the campaign editor is benchmarked from Ycode (https://github.com/ycode/ycode/) and tailored to ThawKit.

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

## Context files

Read the following files to get the full context of the project.

@context/Thawkit_product_overview.md
@context\result-page.md
