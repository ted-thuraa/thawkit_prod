# ThawKit — Handoff for Claude Code

Context carried over from the claude.ai "thawkit" project (Sept–Dec 2026). It covers what is **not** obvious from the code. Last checked against the code at commit `1b04c78` ("phase 6 updates", 2026-12-12).

> Everything below the "Read first" block comes from past chats. Lines marked **(verify)** may have changed since they were last discussed.

**Read first**
- **Local project path (Windows, PowerShell):** `C:\Users\morga\Desktop\Thawkit\thawkit_prod`
- **Work on the project files directly.** Edit the code in place. Don't produce `.patch` files.
- **No routine git.** Don't `git pull`, commit or push at the start or end of a task. Only do it when Ted asks.
- `AGENTS.md` (imported by `CLAUDE.md`): this is Next.js 16, so read `node_modules/next/dist/docs/` before writing Next-specific code.
- Ycode (https://github.com/ycode/ycode/, an open-source visual site builder) is the reference implementation for much of the editor's features and architecture. Past tasks pinned specific Ycode commits (`09f9e9b`, `b65c051`, `7de3724`). "Benchmark against Ycode, then tailor to ThawKit" is the normal way of working.

---

## 1. Product

**What it is:** ThawKit is an AI-powered, interactive funnel platform. It turns paid (or any) traffic into conversions: leads, appointments, applicants, sales and so on. Funnel formats include:
- interactive lead magnets (scorecards, assessments, audits, file downloads)
- pre-sales audits and qualification assessments
- waitlists, webinars and client onboarding

Its core is a visual campaign/funnel editor (canvas, Layers tab, right-hand style panel) plus a per-campaign CMS. Funnels are published as immutable versions.

**Core capabilities (product scope):**
- Building funnels: funnel creation, AI generation, templates, multiple question types, question categorization
- Scoring and results: weighted scoring, multiple scores, score tiers, dynamic result pages, dynamic PDFs
- Respondents and data: respondent segmentation, charts, analytics, response data, UTM tracking
- Platform: workspaces, custom domains, direct integrations

Most of these are not built yet. See "Shipped" and "Planned" below.

**Who it's for:** Coaches, consultants, agencies, service businesses, creators, B2B SaaS companies and growing companies. The strongest segment is a business that sells a considered service, program, expert offer or complex solution. Tenancy is per workspace: a better-auth `organization` is a ThawKit Workspace. (verify: no detailed ICP has been written down)

**Shipped:**
- Campaign editor: pages and layers, page list (select/add/duplicate), canvas hover outlines, URL-addressable editor state
- Floating text-formatting toolbar for inline text editing (TipTap 3)
- Asset management: UploadThing image and custom SVG uploads, external video links (YouTube/Loom only), asset folders
- CMS collections, built as an EAV model ported from Ycode and then remediated
- Sample collections "Quiz Categories" and "Quiz"
- `quiz` editor element (Phases 1–3): renders Quiz CMS items, with styleable locked child layers
- CMS Global Variables, Phases 1–6 (see §3)
- Auth (better-auth with organizations, 2FA, passkeys), Polar.sh billing (`subscription` table), Resend email

**Planned or not built:**
- Public funnel renderer / runtime (submissions, contacts, answers). **Blocks several deferred items**, listed in §3.
- Quiz page type
- AI funnel generation: an LLM fills 20+ immutable section templates using Zod discriminated unions and Vercel AI SDK `generateObject`. It was designed but has no implementation; multi-agent orchestration was still being evaluated. (verify)
- Image proxy route `/a/…` for assets
- AI and live-collaboration features in the editor were **deliberately stripped** in the refactor and will return later.

---

## 2. Decisions

| Area | Chosen | Why / rejected alternatives |
|---|---|---|
| Database | PostgreSQL through `pg` (node-postgres) | Migrated off MySQL/`mysql2`. Runs locally on Ted's PC in dev; production is Docker on a self-hosted **Coolify VPS** (not Vercel). |
| ORM | `drizzle-orm` / `drizzle-kit` **1.0.0-rc.4**, relations via **RQBv2 `defineRelations`** in `src/drizzle/relations.ts` | Upgraded from 0.44.7. `drizzle.config.ts` deliberately excludes `relations.ts` so the barrel isn't loaded twice. |
| Tenancy | better-auth `organization` = Workspace | `src/drizzle/db/queries/tenant-scope.ts` used to centralise org scoping but **has been deleted**. (verify how org scoping is enforced now; `asset_folders` has Postgres RLS enabled) |
| Publishing | Immutable `funnel_versions` rows with an `is_current` flag (index `version_current_idx`), which runtime submissions resolve against | Submissions stay tied to the exact version a visitor saw. |
| Editor state | `usePagesStore.pages` = page **metadata only**; `pagesByPageId` = in-memory working copy of every page's layer tree (`{id, page_id, layers, is_published:false, …}`) | Replaced the old `draftsByPageId` and legacy page logic. Flow: read entry → modify layers in memory → write back → autosave after a 2 s debounce → publish only on an explicit user action. |
| Index page | `pageType === "landing_page"` marks the index page | Replaced all `is_index` logic. The slug is extracted for translation only on this page type. |
| Editor routing | `/campaign/{id}/edit/pages/{pageId}?view=&tab=&layer=` (+ `edit=` for page settings) | The `layers/[pageId]` route was removed. The left sidebar tab lives in the store (`activeSidebarTab`, default `"layers"`), not in the URL. |
| Editor init | Read path: DB fetch → mapper/transform → Zustand hydration (`src/lib/editor/bootstrap`, `src/stores/editor/hydrate-editor-stores.ts`). Assets load as: referenced assets + all folders + the first library page. | Loading the whole asset library was rejected as too heavy. Asset `public_url` passes through unchanged until the `/a/` proxy exists (flag-gated). |
| On-demand reads | Server actions (`src/actions/editor/editor-read-actions.ts`) | They replace the dead `/ycode/api` fetches for assets and collections. |
| Assets | Org-scoped `assets` + `asset_folders` (self-referencing tree), composite PK `(id, is_published)`, `content_hash`, soft delete, partial indexes | Benchmarked from Ycode's Knex tables. Uploads go through UploadThing. **No** video files, fonts, audio, PDFs or generic files. |
| CMS model | EAV: `collections`, `collection_fields`, `collection_items`, `collection_item_values`, `collection_imports`, with hard composite FKs on `(id, is_published)` | Ownership level (organization vs campaign vs funnel) was reasoned through before the tables were created. (verify which level is in `collections-schema.ts`) |
| CMS item status | The per-item Draft/Staged/Published workflow was **removed** | Seen as needless complexity. Deletes are **hard deletes**. |
| CMS permissions | Collection, field and item management goes through the existing `editCampaignContent` server gate | A separate schema-edit permission was rejected. |
| Quiz rendering | One `quiz` **element**, not a component | Modeled on the shadcn questionnaire. Question types: `single_choice`, `multiple_choice`, `text`, `numeric`, `sliding_scale`. Answer options carry scores; scoring rules are not defined yet. |
| Quiz styling | Quiz parts (progress text, question title/description, answers block, answer title/description, Next/Previous/Submit) are **locked, style-only child layers**, like the form element | All content comes from the CMS. Button labels are the only editable text. A slider is a single layer. Existing quiz layers get a way to add the child layers. |
| Respondent data | Quiz answers must **never** be stored in CMS records | They belong to the runtime submission tables (not built yet). |
| Global variables | Bindings are allowed on pages and **restricted inside components** (not offered in component pickers) | "Restrict inside components" was chosen over allowing them everywhere. |
| Text toolbar | A floating dark pill **below** the selection (Ycode puts it on top). Shows only for a non-empty selection. "P" = block-type menu. Sup/sub are keyboard shortcuts only. On heading layers, list/quote buttons are visible but disabled. | Taken from Ted's screenshot spec. |

---

## 3. In-progress work

**Current focus: the funnel/campaign visual editor (builder).** Features and architecture are benchmarked from Ycode and tailored to ThawKit. Implemented so far:
- funnel pages: creation, editing and saving
- the funnel assets manager
- funnel CMS systems: Quiz, Quiz Categories, custom collections, global variables

The work-streams below are what's partly done.

**CMS Global Variables** (roadmap from the Dec 10 gap analysis against Ycode)
- Done: Phase 1 schema + migration (`6dc3e3e`, `src/drizzle/schemas/globals-schema.ts`, migration `20261210205845_global_variables`), Phase 2 server actions/validation (`f1abcc6`), Phase 3 `useGlobalsStore` rewiring + failure UX (`3c4d1c3`), Phase 4 bootstrap hydration + image-asset preload (`1ce00f6`), Phase 5 usage tracking + delete protection (`4ad7041`), and Phase 6 `/cms/globals` section + component restriction (`1b04c78`, see `src/lib/global-binding-utils.ts`, `src/lib/editor/cms-url.ts`).
- **Next:** Phase 7, publishing globals into `compiledSchema`. **Deferred** until the public renderer exists.

**Postgres migration**
- Active on Postgres: auth, campaigns, assets, collections, design-system (`component`, `layerStyle`), funnel content (`funnelVersions`, `page`), globals.
- **Not ported:** `src/drizzle/schemas/runtime-schema.ts` is still almost entirely commented-out **`mysqlTable`** definitions (`contacts`, `submissions`, `answers`, `answerSelections`, `audienceMemberships`). The same is true of `questionCategories` and `audiences` in `funnel-content-schema.ts`.
- **Next step:** port them to `pgTable` when the public renderer and submission work starts. Check first whether `questionCategories` is now superseded by the Quiz Categories CMS collection. (verify)

**Editor-init refactor:** Phases 1–5 are done (the read path only).
- **Next:** write paths through the new tables, and the publish pipeline (e.g. `getPublishedItems`). Neither has been started.

**Dead Ycode API calls:** `/ycode/api` fetches remain in `useFontsStore`, `useLayerStylesStore`, `useComponentsStore`, `useLocalisationStore`, `useVersionsStore`, `src/hooks/use-undo-redo.ts`, `src/components/editor/LayerRenderer.tsx`, `LoadMoreCollection.tsx` and `FilterableCollection.tsx`.
- **Next:** replace them with server actions the same way the assets/collections reads were replaced. Not yet scheduled.

**Quiz:** Phases 1–3 are done.
- **Open:** where answers are stored and submitted (deferred to the renderer), scoring rules, and the quiz page type.

**Next.js 16 / dependency upgrade:** done (next `^16.3.5`, React 19.3, better-auth 1.7.5, Zod 4, Tailwind 4). See §5 for leftover mismatches.

---

## 4. Conventions

- **Table naming:** DB tables use plural snake_case and Drizzle exports use singular camelCase (`campaign` → `"campaigns"`, `funnel` → `"funnels"`, `page` → `"pages"`). better-auth tables stay singular (`user`, `session`, `organization`, `member`…), following better-auth's own convention. Exception: `funnelVersions` is exported in the plural. (verify whether to rename it)
- **Schemas:** one file per domain in `src/drizzle/schemas/`, with relations only in `src/drizzle/relations.ts` (RQBv2). Migrations live in `src/drizzle/migrations/`.
- **Tenant scoping:** every org-owned query must be scoped to the active organization. `tenant-scope.ts` was deleted, so check how existing queries scope before you add new ones. (verify)
- **Server actions** handle editor reads and writes (`src/actions/editor/`). Don't add REST/API routes for editor data.
- **Terminology:** never say "drafts" for page working copies. The working copy lives in `pagesByPageId`.
- **The CMS holds content only.** It never stores user or respondent data.
- **Pruned features stay commented out**, not deleted: `useExternalPasteStore`, `ImportHtml`, `ExportHtml`. `layerToExportHtml` in `src/lib/html-layer-converter.ts` still exists.
- **Ignore these known missing modules** unless a task targets them: BuilderMain casing, `ComponentCard`, `RenameComponentDialog`, `use-localization-mode`, `PagesContent`, `PageSettingsPanel`, `PageStatusBadge`, `pageEditorStore`/types.
- **Working style Ted expects:**
  - Plan first for non-trivial work: benchmark against Ycode, list gaps, then give a phased, production-grade plan. He's open to questions before you implement.
  - Implement one phase at a time.
  - Edit the project files directly. No `.patch` files. Put a plan in `docs/` when Ted asks for one.
  - **No `git pull`, commit or push unless Ted asks.**
  - Some tasks explicitly say "no tests" or "diagnosis only, no file edits". Respect the scope given.
- **Tests:** Vitest, in `tests/<feature>/*.test.ts`, with config at `tests/vitest.config.ts`. `server-only` is stubbed. DB-backed tests are gated on `TEST_DATABASE_URL`.

---

## 5. Known issues & gotchas

- **Stale `.next` cache (Windows/PowerShell dev):** random 404s on editor routes after a cold `next dev` restart. Fix with `Remove-Item -Recurse -Force .next`.
- **Vitest isn't in `package.json`:** there is no `vitest` devDependency and no `test` script. Run tests with something like `npx vitest run -c tests/vitest.config.ts`. (verify how Ted runs them)
- **`eslint-config-next` is `16.2.4`** while `next` is `^16.3.5`. Align them when convenient.
- **`effect` is pinned to `3.17.7`** with an `overrides` entry forcing drizzle-orm to use the same copy. Don't bump or remove it without testing drizzle.
- **better-auth 1.7.x:** passkey lives in the separate `@better-auth/passkey` package, and the Drizzle adapter is `@better-auth/drizzle-adapter`.
- **Floating text toolbar didn't appear** in local dev after its phases shipped (Oct 18). A diagnosis report was produced, but there's no record of the fix landing. (verify on localhost before touching `useCanvasTextEditorStore` / `tests/text-toolbar`)
- **Fixed regression:** the right panel threw `TypeError: onLayerUpdate is not a function` (Oct 17); regression tests are in `tests/right-panel`.
- **`CollectionFieldType` has an unused `"icon"` member**, added by Ted in `f0d11dd`.
- **`CollectionLinkFieldInput.tsx` still references `is_index`/`draftsByPageId`-era logic.** (verify)
- **Leftover planning docs:** `docs/asset-management-implementation-plan.md` and `docs/editor-area-navigation-implementation.md` are historical.
