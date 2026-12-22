// path: src/lib/personalization/index.ts

/**
 * Result-page personalization: who sees a section, and per-score-tier content
 * versions of the blocks inside it. Pure and isomorphic; the editor and the
 * future public renderer share every rule here. Applies to `result_page`
 * pages only. Other page types never call into this module, and any
 * personalization found on them is pruned on save.
 */

export * from "./model";
export * from "./resolve";
export * from "./versions";
export * from "./route-update";
export * from "./integrity";
export * from "./sanitize";
export * from "./simulation";
export * from "./usage";
export * from "./issues";
