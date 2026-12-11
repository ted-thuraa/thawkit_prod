import { describe, expect, it } from "vitest";
import {
  containsGlobalBinding,
  GLOBALS_IN_COMPONENT_DESCRIPTION,
  GLOBALS_IN_COMPONENT_TITLE,
} from "@/lib/global-binding-utils";
import { bindableGlobals, buildFieldGroupsForLayer } from "@/lib/collection-field-utils";
import type { GlobalVariable } from "@/types/funnel";

const G1 = "9f1c2a3b-0000-4000-8000-000000000001";
const G2 = "9f1c2a3b-0000-4000-8000-000000000002";
const FIELD = "ffffffff-0000-4000-8000-000000000001";

const g = (id: string, name: string): GlobalVariable => ({
  id, name, key: null, type: "text", value: name, data: {}, order: 0,
  is_published: false, created_at: "", updated_at: "", deleted_at: null,
});

const textLayer = (variable: unknown) => ({
  id: "l1",
  name: "text",
  variables: { text: variable },
});

describe("containsGlobalBinding — shaped bindings (no id list needed)", () => {
  it("detects a FieldVariable that carries a global_id", () => {
    const layer = textLayer({
      type: "field",
      data: { field_id: G1, source: "global", global_id: G1 },
    });
    expect(containsGlobalBinding(layer)).toBe(true);
  });

  it("detects the source:'global' marker even without global_id", () => {
    expect(containsGlobalBinding({ data: { source: "global", field_id: G1 } })).toBe(true);
  });

  it("detects a binding deep inside a layer tree", () => {
    const tree = [{ id: "a", children: [{ id: "b", children: [textLayer({ data: { global_id: G2 } })] }] }];
    expect(containsGlobalBinding(tree)).toBe(true);
  });

  it("detects a binding inside a serialized JSON string (rich text)", () => {
    const doc = JSON.stringify({ type: "doc", content: [{ attrs: { variable: { data: { global_id: G1 } } } }] });
    expect(containsGlobalBinding({ variables: { text: doc } })).toBe(true);
  });

  it("detects a doubly-serialized binding, within the depth budget", () => {
    const inner = JSON.stringify({ data: { global_id: G1 } });
    const outer = JSON.stringify({ wrapped: inner });
    expect(containsGlobalBinding({ v: outer })).toBe(true);
  });
});

describe("containsGlobalBinding — id-only bindings need the known ids", () => {
  // Visibility conditions store a global as a plain collection_field source.
  const condition = {
    conditionalVisibility: {
      groups: [{ conditions: [{ source: "collection_field", fieldId: G1, operator: "is" }] }],
    },
  };

  it("is invisible without the id list (it looks like any collection field)", () => {
    expect(containsGlobalBinding(condition)).toBe(false);
  });

  it("is caught once the funnel's global ids are supplied", () => {
    expect(containsGlobalBinding(condition, [G1])).toBe(true);
    expect(containsGlobalBinding(condition, new Set([G2, G1]))).toBe(true);
  });

  it("does not match a different global's id", () => {
    expect(containsGlobalBinding(condition, [G2])).toBe(false);
  });

  it("does not flag an ordinary collection-field binding", () => {
    const ordinary = textLayer({ type: "field", data: { field_id: FIELD, source: "collection" } });
    expect(containsGlobalBinding(ordinary, [G1, G2])).toBe(false);
  });
});

describe("containsGlobalBinding — no false positives, never throws", () => {
  it("ignores empty / non-string global ids and plain text", () => {
    expect(containsGlobalBinding({ global_id: "" })).toBe(false);
    expect(containsGlobalBinding({ global_id: null })).toBe(false);
    expect(containsGlobalBinding({ source: "global" })).toBe(false); // no field_id
    expect(containsGlobalBinding({ text: "we talk about global warming" })).toBe(false);
    expect(containsGlobalBinding({ text: '{"note":"global"}' })).toBe(false);
  });

  it("handles null, primitives, malformed JSON strings and empty input", () => {
    for (const v of [null, undefined, 0, "x", true, [], {}, "{not json global", "[1,2"]) {
      expect(containsGlobalBinding(v, [G1])).toBe(false);
    }
  });

  it("survives a cyclic structure", () => {
    const a: Record<string, unknown> = { id: "a" };
    a.self = a;
    expect(containsGlobalBinding(a)).toBe(false);
  });

  it("stops at the depth budget instead of overflowing the stack", () => {
    let deep: Record<string, unknown> = { global_id: G1 };
    for (let i = 0; i < 5000; i++) deep = { child: deep };
    expect(() => containsGlobalBinding(deep)).not.toThrow();
    expect(containsGlobalBinding(deep)).toBe(false); // beyond MAX_DEPTH: gives up, not crashes
  });

  it("does not parse serialized documents nested beyond the budget", () => {
    let s = JSON.stringify({ global_id: G1 });
    for (let i = 0; i < 8; i++) s = JSON.stringify({ x: s });
    expect(containsGlobalBinding(s)).toBe(false);
  });

  it("exposes shared user-facing copy", () => {
    expect(GLOBALS_IN_COMPONENT_TITLE).toMatch(/global variables/i);
    expect(GLOBALS_IN_COMPONENT_DESCRIPTION).toMatch(/components/i);
  });
});

describe("bindableGlobals — components never get funnel globals", () => {
  const all = [g(G1, "A"), g(G2, "B")];

  it("returns every global while editing a page", () => {
    expect(bindableGlobals(all, null)).toBe(all);
    expect(bindableGlobals(all, undefined)).toBe(all);
  });

  it("returns none while editing a component", () => {
    expect(bindableGlobals(all, "cmp_1")).toEqual([]);
  });

  it("returns a shared frozen empty list (stable identity for memo deps)", () => {
    const a = bindableGlobals(all, "cmp_1");
    const b = bindableGlobals([g(G2, "B")], "cmp_2");
    expect(a).toBe(b);
    expect(Object.isFrozen(a)).toBe(true);
  });

  it("an empty component-id string still means a page", () => {
    expect(bindableGlobals(all, "")).toBe(all);
  });

  it("feeds buildFieldGroupsForLayer so no 'Global variables' group appears in a component", () => {
    const layers = [{ id: "l1", name: "text" }] as never;
    const labels = (groups: ReturnType<typeof buildFieldGroupsForLayer>) =>
      (groups ?? []).map((x) => x.label);
    const onPage = buildFieldGroupsForLayer("l1", layers, null, {}, [], bindableGlobals(all, null));
    const inComponent = buildFieldGroupsForLayer("l1", layers, null, {}, [], bindableGlobals(all, "cmp_1"));
    expect(labels(onPage).join("|")).toMatch(/global/i);
    expect(labels(inComponent).join("|")).not.toMatch(/global/i);
  });
});
