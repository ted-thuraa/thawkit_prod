# Result page editing: handoff

Spec: `docs/result-page-canvas-capabilities.md` (§1–9). Applies to `result_page` pages **only**; other page types must behave exactly as before.
Phases A–F; Phases A, B, a simulator rework, C, D and E are done. **Nothing is committed**: `git status` shows all of it as modified/untracked. Ted commits himself.

## 1. Goal
Funnel builders pre-edit what each respondent sees on the result page, directly on the canvas:
- preview the page as any score tier, and simulate exact overall and category scores (§1–2);
- restrict who sees a section, by score tier (§6);
- give a section a content version per tier (§7–9), with a version pill to peek (§8);
- insert merge tags (respondent data shown as sample values) into text (§4–5).

Done = §1–9 work end to end in the editor, survive reload, and the same pure resolver can drive the future public renderer.

## 2. Current state
- **Done, A (pure core + data model):** `Layer.personalization` types, `src/lib/personalization/*`, the funnel scoring model, and the id remap on duplicate/paste. Unit-tested.
- **Done, B (preview + canvas):**
  - the preview store and the funnel scoring-model hook;
  - the canvas step that applies versions and hides sections;
  - the "viewing as" bar and score simulator, stacked above the bottom-centre `EditorToolbar`.
- **Done, simulator rework:** the simulator now copies Ted's reference app exactly (see §4).
- **Done, C (visibility, §6), 2026-12-22, not yet reviewed by Ted:**
  - toolbar ◇ on result pages (selected section or a block inside one) opens that section's Personalize popover;
  - the popover's "Who sees this?" (Everyone | Some visitors | Nobody; By score level, with By audience and Sign-up disabled; score select; tier chips; live status; preview note; warning for an uncomputable score);
  - Layers badge (◇, plus "Hidden" while the previewed respondent can't see the section);
  - save path: the client prunes the payload, the server sanitizes and logs drops.
- **Done, D (versions, §7–9), 2026-12-22, not yet reviewed by Ted:**
  - popover "Different versions by score": toggle + summary, Based on, rows (Everyone else / tiers / removed tiers) with Add version, Edit, Showing, Reset, Delete; an inline green notice on add; confirm dialogs for turn-off (pick the surviving version) and for Reset/Delete of a version that changes blocks;
  - one write path, `applyEditorLayerUpdate`, used by the canvas (`EditorCanvas.handleCanvasLayerUpdate`) and the right panel (`builderMain.handleLayerUpdate`);
  - the right panel inspects the version-applied tree on result pages;
  - the version pill on the selection, with peek; inline editing can't start in a peeked section.
- **Done, E (merge tags, §4–5), 2026-12-22, not yet reviewed by Ted:**
  - the key grammar, the catalog with sample values (scores follow the simulator) and the detection helpers in `src/lib/merge-tags/`;
  - the canvas resolves tags from the sample values (only layers using tags subscribe);
  - toolbar "Edit text" on result-page text blocks; while editing, the text-formatting toolbar (shown for highlighted text) has `{ }` after Link, which opens the picker (groups, drill-down, search, sample values) and replaces the highlighted text with the tag (Ted, 2026-12-22: not next to the element toolbar's label);
  - the slash menu's "Dynamic data" group ("Merge tag" opens the picker; "/first" inserts First name);
  - the component guard (`containsResultBinding`: merge tags or personalization).
- **Not started:** F: hardening.
- **Checked in a browser:** Ted checked B–D in the app (2026-12-22). E's picker, focus handling, slash insertion and the "Edit text" double-click replay were checked in headless Chrome on a scratchpad test page with the real components; not yet in the app.

## 3. Key files
- `src/types/funnel.ts`: `Layer.personalization`, `SectionPersonalization`, `SectionVisibility`, `SectionVersions`, `BlockContentOverride`, `ScoreRef`.
- `src/lib/personalization/` (barrel `index.ts`; pure, isomorphic):
  - `model.ts`: what counts as a section, a block and a content slot; `locateInSection`, `mapSections`, `applyBlockOverride`, `jsonEqual`, `omitKey`.
  - `resolve.ts`: `evaluateSectionVisibility`, `resolveShownVersion`, `planResultPersonalization` / `applyPersonalizationPlan` (cached), `applyResultPersonalization`; `DEFAULT_VERSION = "default"`.
  - `versions.ts`: the popover's actions (`setSectionVisibility`, `enableVersions`, `setVersionsBasedOn`, `addTierVersion`, `removeTierVersion` (= Reset), `disableVersions(section, keep)`), `summarizeSectionVersions` (rows, "N blocks differ", orphans, pill count) and `listReachableVersions(versions, tiers)` (the pill's list; takes the versions only, so the pill doesn't re-render on block edits).
  - `route-update.ts`: `resolveEditTarget` (base / version / blocked) and `routeLayerUpdate`. Wired through `applyEditorLayerUpdate`.
  - `integrity.ts`: `prunePersonalization(layers, pageType)` (wired in `usePagesStore.runSave`, payload only) and `remapPersonalizationIds` (wired).
  - `sanitize.ts`: Zod `sectionPersonalizationSchema` and `sanitizeLayerPersonalization` (wired in `savePageLayersAction`; drops are logged with `logger.warn`).
  - `simulation.ts`: `linkedCategoryOffsets`, `linkedCategoryScores`, `meanPercent`, `tierPresetPercent`, `scoresFromResult`.
- `src/lib/scoring/funnel-model.ts`: `collectQuizPlacements`, `buildFunnelScoringModel` / `collectFunnelScoringModel`. Questions, categories, max points and the collections to load, from non-result pages' visible quiz layers.
- `src/stores/editor/useResultPreviewStore.ts`: editor-only preview state (overall, ordered `categoryIds`, `categories`, `linked`, `simulatorOpen`, `peek`, `personalizeSectionId` = the open popover), `previewScoreTier(score, tier)` (a popover row's Edit), the exported `finishCanvasTextEditing()`, and the selectors `selectPreviewTier` and `selectPersonalizationContext`.
- `src/stores/editor/apply-editor-layer-update.ts`: `applyEditorLayerUpdate(pageId, layerId, updates)` (the one write path: result page and no component being edited → `resolveEditTarget` + `routeLayerUpdate`; blocked → dropped; else plain `updateLayer`) and `isLayerEditBlocked(layerId)` (peeked section; called by `LayerRenderer.startEditing`).
- `src/lib/merge-tags/` (barrel `index.ts`; pure):
  - `keys.ts`: the key grammar (`mergeTagKey`, `parseMergeTagKey`, `describeMergeTagKey` for context-free labels), `MERGE_TAG_SOURCE = "result"`.
  - `catalog.ts`: `buildMergeTagCatalog(input)` → `{ groups, tags, values }` (the picker tree, every tag in order, key → canvas value); `createMergeTagVariable`, `searchMergeTags`, `findMergeTagFolder`, `buildSampleFunnelUrl`.
  - `binding.ts`: `isMergeTagVariable`, `textUsesMergeTags`, `containsResultBinding` (+ the component-guard copy).
- `src/stores/editor/useMergeTagStore.ts`: `catalog` (null off result pages), `values` (kept by identity when a rebuild changes nothing), `pickerOpen`. Reset on hydrate.
- `src/hooks/use-merge-tag-catalog-sync.ts`: mounted by `EditorCanvas` (enabled = `isPersonalizablePage`); rebuilds the catalog from the scoring model, tiers, preview scores, page metadata, funnel name and timezone; clears it on leaving.
- `_components/result/MergeTagPicker.tsx`: `MergeTagPickerButton` (the toolbar's `{ }` + Radix popover) and `MergeTagPickerPanel` (cmdk, `shouldFilter={false}`).
- `src/hooks/use-funnel-scoring-model.ts`: builds the model and loads its collections. Returns a status of `ready`, `loading` or `error`. `enabled: false` subscribes to nothing (used by LayersTree on every page).
- `src/hooks/use-personalize-toggle.ts`: the toolbar ◇ button's state (open, personalized, toggle).
- `model.ts` also has `findSection(layers, id)`: a non-allocating top-level section lookup for store selectors.
- `src/hooks/use-result-personalization.ts`: the canvas step. Subscribes to the plan **key** only.
- `src/app/(main)/campaign/[campaignId]/edit/_components/result/`:
  - `ResultPreviewBar.tsx`: chips, score, simulator toggle; syncs categories, then starts the session on the first tier.
  - `ScoreSimulatorPanel.tsx`: Radix sliders colored by tier, plus "Relink to overall".
  - `tier-style.ts`: `readableTextColor`.
  - `PersonalizePopover.tsx`: Radix Popover on a **virtual anchor** (a point just inside the section's top-right corner, clamped to the visible canvas; `updatePositionStrategy="always"` follows iframe scroll). Host = lifecycle (closes on page change, unmount, section deleted, selection leaving the section; ignores outside clicks on `[data-personalize-trigger]` and focus moving into the iframe). `PersonalizePanel` = the content: "Who sees this?" then `SectionVersionsPanel`.
  - `SectionVersionsPanel.tsx`: "Different versions by score". Writes the whole section back with `mapSections` + `setLayers` (turning off with a tier kept rewrites blocks). Its AlertDialogs are rendered inside the popover's React tree on purpose (see Gotchas).
  - `VersionPill.tsx`: the pill, mounted by `SelectionOverlay` and positioned imperatively right after the toolbar (same height and flip rules; right-aligned, pushed right of the toolbar if they'd overlap). Non-modal Radix DropdownMenu; radio items set the peek and keep it open; closing, hiding, a section change or unmount end the peek.
  - `personalize-controls.tsx`: `ScoreSelect`, `Notice` (info / warning / success), `TierDot`, shared by both popover sections.
  - `LayersPersonalizationBadge.tsx`: the Layers row marker.
  - `visibility-copy.ts` / `versions-copy.ts`: every visibility and versions string, shared by popover, badge and pill.
- **Touched:**
  - `Canvas.tsx` (the `personalizeResultPage` prop; hidden sections merged into `editorHiddenLayerIds`);
  - `EditorCanvas.tsx` (`isPersonalizablePage`, `personalizeSectionId` via `locateInSection`, passes both; mounts `PersonalizePopover` next to `SelectionOverlay`);
  - `SelectionOverlay.tsx` → `SelectionToolbar.tsx` (`personalizeSectionId` prop; ◇ appended after Edit; `ToolbarButton` now spreads extra button props) and `VersionPill` (same `personalizeSectionId`, hidden with the toolbar);
  - `LayersTree.tsx` (context gets `isResultPage` + `resultCategories`, keyed by content; badge in the row's right icons);
  - `builderMain.tsx` (~404, mounts the bar; `handleLayerUpdate` → `applyEditorLayerUpdate`); `EditorCanvas.handleCanvasLayerUpdate` → `applyEditorLayerUpdate`; `RightPanelContent.tsx` (~407, `useResultPersonalization` on result pages); `LayerRenderer.startEditing` (`isLayerEditBlocked`);
  - `hydrate-editor-stores.ts` (resets the preview store); `layer-utils.ts` and `editor/layer-tree-utils.ts` (the id remap);
  - `usePagesStore.runSave` (prune) and `editor-actions.savePageLayersAction` (sanitize).
  - Phase E: `types/funnel.ts` (`FieldVariable.data.source` adds `"result"`), `cms-variables-utils.ts`, `tiptap-utils.ts`, `layer-utils.ts` (CMS-binding skip + component guard), `dynamic-variable-view.tsx`, `RichTextEditor.tsx` (label refresh), `useCanvasTextEditorStore.addFieldVariable` (optional label), `useEditorBootstrapStore` (`funnelName`), `hydrate-editor-stores.ts`, `LayerRenderer.tsx`, `SelectionToolbar.tsx`, `SelectionOverlay.tsx`, `EditorCanvas.tsx`, `CanvasTextEditor.tsx` (slash `canOpen`), `LayerContextMenu.tsx`, and the slash menu (`slash-menu-items.ts`, `SlashMenu.tsx`, `SlashMenuCard.tsx`).
- **Tests:** `tests/personalization/*` (fixtures in `fixtures.ts`; Phase C adds `visibility-copy`, `personalize-popover` (real stores, jsdom) and `save-prune`; Phase D adds `apply-editor-layer-update`, `section-versions-panel`, `version-pill` (real stores, jsdom) and `versions-copy`) and `tests/scoring/funnel-model.test.ts`. Phase E adds `tests/merge-tags/*` (keys, catalog, binding incl. a real `renderRichText` render, picker UI) and merge-tag cases in `tests/slash-menu/slash-menu-items.test.ts`. Run them with `npx vitest run -c tests/vitest.config.ts tests/personalization tests/scoring tests/merge-tags tests/slash-menu` (412 pass, 2026-12-22).

## 4. Decisions and constraints (Ted's, unless marked mine)
- **Versions are content-only.** A tier version overrides a block's `variables.text`, `variables.link` and `variables.image`. Styles, settings and structure are shared, so structural edits hit every version.
- **Personalization is section-level only**, on a `section` directly under `body`. ◇ on a block opens its **parent section's** popover.
- **The simulator must behave exactly like Ted's reference app.** Capture: `C:\Users\morga\Desktop\thawkit_stuff\scoresimulator flow.png`. Every frame is a test in `simulation.test.ts`.
  - Linked: categories = overall + spread (4 categories: +30/−10/+10/−30), clamped and rebalanced so their mean = overall. Chips, overall drags and "Relink to overall" link.
  - A category drag unlinks; overall = plain mean, rounded half up.
  - Whole percents. Presets are tier midpoints (20/60/90).
  - This replaced an earlier "weighted by max points" decision.
- **Visibility fails closed** (mine; Ted said "choose the best move"). A rule whose score can't be computed (deleted or excluded category) hides the section. Versions fall back to the default content.
- **Merge tags:** all groups now (Quiz answers, Scores, Lead, Scorecard, Links, Other) with editor sample data. Text blocks only (not link URLs or alt). "PDF report URL" and "Landing page URL" have one item each. Sample meanings (accepted defaults): Actual = points earned; Out of 10 = percent ÷ 10, one decimal; Out of 10 rounded = whole; Answer = the option title; Value = the raw answer; lead = John / Smith / john@example.com.
- **Parked (ignore until Ted raises them):** the "Relative percent" tag; whether result-page toolbar buttons are added to or replace the existing ones (default: add); what the "Sign-up" visibility tab means.
- **Defaults Ted accepted:**
  - no score gauge or tier-bar elements, and no comment button;
  - By audience and Sign-up shown as disabled tabs;
  - Reset deletes the tier version;
  - versions of deleted tiers are kept and flagged;
  - peek is view-only, and a row's Edit switches the preview;
  - editing a tier with no version of its own edits "Everyone else";
  - never versioned: component instances, CMS lists, quizzes, forms.
- **Mine, unchallenged:** preview state is funnel-level (kept across result pages, never saved, reset per campaign, starts on the first tier).
- **Process (Ted):**
  - plan, then implement **one phase at a time**, stop and report;
  - edit in place, no `.patch` files;
  - no git unless asked;
  - run only the tests the task needs;
  - ask instead of guessing product decisions.

## 5. How it works
- **Storage:** `personalization` lives in `pages.layers` jsonb, so there is no table and no migration. The section's own tree is "Everyone else". A version is a sparse map `byTier[tierId].blocks[blockLayerId] = { text?, link?, image? }`. A slot set to `null` means "none in this version"; a missing slot follows the default. Tier ids look like `tier_…`, from `funnels.score_tiers` (`useScoreTiersStore.tiers`).
- **Blocks and slots:**
  - A block is any descendant of the section, except anything under a layer with `componentId`, `variables.collection`, or a name of quiz, form, filter or localeSelector.
  - Slots: text if `restrictions.editText`, image if `name === "image"`, link on any block.
- **Render path:** `Canvas.tsx` runs `translateComponentOverrides → serializeLayers → injectTranslatedText → useResultPersonalization`.
  - The hook's store selector returns `planResultPersonalization(...).key`, so a slider tick that changes no section's version or visibility doesn't re-render the iframe (whose `root.render` is expensive).
  - Hidden sections go into `editorHiddenLayerIds` as `[]`: `LayerRenderer` hides them on every breakpoint and reveals them when they or a descendant are selected.
- **Edit routing (`applyEditorLayerUpdate`):**
  - `updateLayer` merges shallowly, and an `updates.variables` **replaces the whole variables object**. Canvas and right-panel editors build it from the *rendered* (version) layer.
  - `routeLayerUpdate` therefore diffs each slot against the on-screen value. Changed slots go to the version; everything else goes to the base; an override equal to the base is dropped.
  - The edit target is the version the block's section shows for the previewed scores (`resolveEditTarget`). A peeked section is `blocked`.
- **Scoring model loading:** `useFunnelScoringModel` loads each needed collection with `useCollectionLayerStore.fetchLayerData("funnel-scoring:<collectionId>", id, undefined, "asc", QUIZ_FETCH_LIMIT, 0)`, the same parameters quiz layers use, so requests are shared. It refetches on `invalidationKey` (CMS edits). Categories come from each quiz's `categories` reference field (`schema.categoriesCollectionId`).
- **Text editing:** the store's actions call `finishTextEditing()` before any preview change, so an inline edit can't land in the wrong version.
- **Merge tags:**
  - Storage: an inline `FieldVariable` with `source: "result"` and `field_id` = the key, inside the text's tiptap doc, with the label baked in at insert time (`addFieldVariable(..., label)`). In the canvas editor a tag is a plain inline token `{Label}` in the text's own font (no badge padding or delete button, Ted 2026-12-22); the sidebar editors keep the badge.
  - Spacing on insert (`addFieldVariable`, slash): a space only where the tag would run into a letter, digit or another tag; never before punctuation. A highlighted range is replaced.
  - Rendering: `LayerRenderer` computes `textUsesMergeTags(layer.variables.text)`; only then does it subscribe to `useMergeTagStore.values`, and it merges them into `textResolutionData`, used by the text branch only (never `sharedRendererProps`). `resolveFieldFromSources` has a `result` branch reading that data, never page data. Published pages render tags empty until the public renderer exists.
  - Not CMS: `getCmsFieldBinding` / `getLayerCmsFieldBinding` skip result tags; `hasComponentOrVariable` ignores them, so a text with tags still edits inline (CMS variables still route to the sheet); `getVariableLabel` describes the key; the sidebar editor's label refresh and the badge's live label/type skip them.
  - Toolbar: "Edit text" replays a `dblclick` at the end of the element's text (`SelectionOverlay.endOfTextPoint`), so every double-click rule applies (rich text → sheet, component → master). The element toolbar hides during inline editing, as before.
  - Picker: `MergeTagPickerButton` lives in `TextSelectionToolbar` (the host passes its own trigger). Opened from the slash menu (`setPickerOpen(true, "caret")`), it hangs from the caret through a virtual `PopoverAnchor`, because that toolbar is hidden when nothing is highlighted. The search field takes focus; closing refocuses the editor; the parent window's `blur` (focus moving into the iframe) or the end of inline editing closes it.

## 6. Gotchas
- **Two id regenerators:** there are two copies of `regenerateIdsWithInteractionRemapping`. The `layer-utils.ts` copy is used by the context menu and components store; the `editor/layer-tree-utils.ts` copy by the pages store and LayersTree. Change both.
- **Right panel:** `RightPanelContent.tsx` (~407) reads the effective (version-applied) tree on result pages through `useResultPersonalization`. Any new right-panel read of page layers must go through that tree too, or it will show and overwrite default content.
- **Write paths:** both, `EditorCanvas.handleCanvasLayerUpdate` (inline text, text toolbar) and `builderMain.handleLayerUpdate` (right panel), call `applyEditorLayerUpdate`. A new editor that writes layer content must call it too, never `updateLayer` directly. Structural edits (add, move, delete, paste) stay on their own store actions and always hit the base tree. Inline editing starts on double-click (`LayerRenderer` `startEditing`).
- **No `<Toaster />` is mounted anywhere in the app**, so every `toast()` call (sonner) is silently invisible, including existing ones in Settings and the CMS. Phase D shows its "Added a … version" confirmation inline in the popover instead.
- **Shared `ui/switch.tsx` and `ui/radio-group.tsx`** style `data-checked` / `data-unchecked`, which Radix never sets (it sets `data-state`), so they render as permanently unchecked. Phase D styles the Radix primitives directly. Neither wrapper was used before.
- **Dialogs inside the popover:** `SectionVersionsPanel`'s AlertDialogs are React children of `PopoverContent` (though portaled), so Radix treats pointer and focus events inside them as "inside" the popover. Rendering them anywhere else would close the popover, and with it the dialog.
- **jsdom and the pill:** without layout the pill stays `display: none` and its menu gets Radix's detached styling, so pill tests query with `hidden: true`. Radix menus open from the keyboard in tests (`keyDown Enter`); jsdom's pointer events lack `button`.
- **Save path:** `savePageLayersAction` (`src/actions/editor/editor-actions.ts`) stores layers unvalidated and whole-tree, last write wins. There's no undo (`handleUndo` is a no-op), so destructive actions need confirmation.
- **Writing a section's rules:** the `versions.ts` functions return the new section. Write it back with `usePagesStore.getState().updateLayer(pageId, sectionId, { personalization: next.personalization })`. `undefined` clears it.
- **Tests:** store and component tests need `vi.mock("@/lib/auth/auth", …)` (the editor stores reach auth, which validates env vars at import). UI tests are `.test.ts` files using `createElement` with `// @vitest-environment jsdom`, and import `tests/file-manager/jsdom-polyfills`.
- **`requestFinish`** in `useCanvasTextEditorStore` also clears the active text-style key, so call it only while `isEditing`.
- **Zod 4** `z.record` silently drops `__proto__` keys. That's safe; reserved ids are also rejected by `sanitize.ts`.
- **Slider tracks:** the reference app's dark/light unfilled track comes from Chrome's native range `accent-color`. It was intentionally not copied.
- **Companion spec:** the capabilities doc cites `result-page-editor-ui-ux-spec.md` for visual detail. It isn't in the repo, so match the concepts, not the exact UI (Ted).
- **Baselines:** `npx tsc --noEmit` has about 130 pre-existing errors (check only touched files). `quiz-item-sheet.test.ts` can time out under full-suite load but passes alone.
- **Unverified:**
  - Dragging the overall slider while unlinked: I made it relink; the capture doesn't show it.
  - `useCollectionLayerStore.clearAllLayerData` doesn't clear `layerConfig`, so a refetch could be skipped if the same synthetic key and collection recur; no impact seen.

## 7. Next steps
**Phase C choices (mine, flag if Ted disagrees):**
- The popover hangs from the section's **top-right corner, inside it** (sections are usually full-width, so there's no room "next to" them).
- "Some visitors" starts with **no tiers selected** (a note says nobody sees it until one is picked); switching back to it from Everyone restores the last rule set in that popover session.
- The popover stays open while the selection moves within its section, and closes when it leaves.
- A preview note explains that a hidden section stays on the canvas while selected (otherwise a rule looks like it did nothing).
- The score select is a native `<select>`; tier chips write current tier ids only (dropping deleted tiers' ids).

**Phase D choices (mine, flag if Ted disagrees):**
- The "Added a … version" confirmation is an inline green notice in the popover (6 s), not a toast, because no Toaster is mounted (see Gotchas). Adding a version doesn't switch the preview (the spec shows "Showing" only "if Low is the tier being previewed").
- Reset and deleting a removed tier's version ask first, but only when the version changes blocks (no undo). An unchanged version goes at once.
- Turning versions off with no own versions (only removed tiers' versions, or none) doesn't ask: there's nothing to pick. The prompt's default pick is Everyone else, and it offers current tiers' versions only.
- "Everyone else" also gets an Edit when it isn't showing: it previews the first tier that follows it.
- Row Edit is disabled (with a tooltip) while Based on is a score that can't be calculated.
- The pill shows only for sections with at least one tier version (spec §7 step 5), not for visibility-only sections. It names the version on the canvas ("Everyone else" when the preview follows the default), and shows "Peeking" instead of the count during a peek.
- Picking, in the pill's list, the version the preview already shows ends the peek rather than starting one, so "Peeking" always means the canvas differs from the preview.
- Peeking ends when the list closes, which includes clicking into the canvas (the menu is non-modal, so wheel-scrolling the canvas keeps it open). The pill is hidden, and any peek ends, while inline text editing (it hides with the toolbar).

**Phase E choices (mine, flag if Ted disagrees):**
- "Edit text" uses a text-cursor icon, not ✎: the toolbar's existing "Edit" (opens the right panel) already uses the pencil. It sits before ◇.
- `{ }` is in the text-formatting toolbar, which only shows for highlighted text, so the picked tag replaces that text. At a plain caret, tags come from "/" ("Merge tag" opens the same picker at the caret, or "/first" inserts directly).
- Percent includes the sign ("60%"). Out of 10 always has one decimal ("6.0").
- Badge labels name what the tag is for ("Overall · Tier", "Budget? · Answer", question titles cut at 28 characters); they're baked in at insert time, so renaming a question or category later leaves old badges' labels stale (the rendered value stays right).
- Slash menu "Dynamic data": "Merge tag" (opens the picker) shows while browsing; the tags themselves only when searching, with their sample on the right. Inserting from "/" adds a trailing space at the end of the line or before a word, not before a space or punctuation. Inline text (button labels) gets merge tags too.
- URLs are placeholders (`https://<funnel-name>.<NEXT_PUBLIC_DOMAIN or thawkit.com>/result/<slug>`), since the public URL scheme is open (product overview, Appendix A item 3). "Dynamic result page" shows the default result page (no End Logic yet). Response count "128" and UTM values are fixed samples.
- Tags with nothing to show (a deleted question, no scored categories for highest/lowest) render empty on the canvas.
- Not in E: the Rich Text sheet editor has no merge-tag picker yet (its tags survive and show as badges), and the component-guard toast is invisible like every toast (no `<Toaster />`).

**Phase F: hardening:** delete orphaned tier versions from the popover; Settings → Score tiers warns when deleting a tier that sections use (a new `score_tier` target in `collection-usage-scan.ts`); check publish (`publishFunnelAction` copies layers raw, which is OK); a performance pass with about 200 layers; accessibility.
