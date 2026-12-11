// The pure scanner behind "is this global still bound anywhere?". Shapes below
// are the ones the editor really writes (see FieldVariable, buildFieldVariableData,
// text-format-utils, VisibilityCondition).
import { describe, expect, it } from "vitest";
import {
  referencesTarget,
  scanRows,
  type ReferenceTarget,
} from "@/lib/collection-usage-scan";

const G = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const target: ReferenceTarget = { kind: "global", id: G };

const fieldVariable = (id: string, source = "global") => ({
  type: "field",
  data: {
    field_id: id,
    field_type: "text",
    relationships: [],
    source,
    ...(source === "global" ? { global_id: id } : {}),
  },
});

describe("referencesTarget → global", () => {
  it("finds a text-layer binding (FieldVariable with source global)", () => {
    const layers = [{ id: "l1", variables: { text: fieldVariable(G) } }];
    expect(referencesTarget(layers, target)).toBe(true);
  });

  it("finds it by global_id alone (field_id remapped, e.g. component instances)", () => {
    const v = { type: "field", data: { field_id: "remapped", source: "global", global_id: G } };
    expect(referencesTarget([{ variables: { text: v } }], target)).toBe(true);
  });

  it("finds an image / link / attribute binding anywhere in the tree", () => {
    const layers = [{ children: [{ children: [{ variables: { image: { src: fieldVariable(G) } } }] }] }];
    expect(referencesTarget(layers, target)).toBe(true);
    expect(referencesTarget([{ settings: { href: { variable: fieldVariable(G) } } }], target)).toBe(true);
  });

  it("finds a visibility condition on a global (stored under fieldId)", () => {
    const layers = [
      {
        variables: {
          conditionalVisibility: {
            groups: [{ id: "g", conditions: [{ id: "c", source: "collection_field", fieldId: G, operator: "is_not_empty" }] }],
          },
        },
      },
    ];
    expect(referencesTarget(layers, target)).toBe(true);
  });

  it("finds an inline variable inside a TipTap document held as an object", () => {
    const doc = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "dynamicVariable", attrs: { variable: fieldVariable(G) } }] }],
    };
    expect(referencesTarget([{ variables: { text: { type: "dynamic_rich_text", data: { content: doc } } } }], target)).toBe(true);
  });

  it("finds an inline variable inside a SERIALIZED document (a JSON string)", () => {
    const doc = JSON.stringify({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "dynamicVariable", attrs: { variable: fieldVariable(G) } }] }],
    });
    expect(referencesTarget([{ text: doc }], target)).toBe(true);
  });

  it("matches page settings and component variants / variables shapes", () => {
    expect(referencesTarget({ seo: { title: fieldVariable(G) } }, target)).toBe(true);
    expect(referencesTarget([{ id: "v", overrides: { text: fieldVariable(G) } }], target)).toBe(true);
  });

  it("does NOT match another global, a plain string, or unrelated keys holding the id", () => {
    expect(referencesTarget([{ variables: { text: fieldVariable(OTHER) } }], target)).toBe(false);
    // The id merely appearing as text / under an unrelated key is not a binding.
    expect(referencesTarget([{ text: `see ${G}` }], target)).toBe(false);
    expect(referencesTarget([{ note: G, name: G }], target)).toBe(false);
    expect(referencesTarget([{ asset_id: G }], target)).toBe(false);
  });

  it("is a no-op for an empty target id and for malformed input", () => {
    expect(referencesTarget([{ global_id: "" }], { kind: "global", id: "" })).toBe(false);
    expect(referencesTarget(null, target)).toBe(false);
    expect(referencesTarget(undefined, target)).toBe(false);
    expect(referencesTarget("not json {", target)).toBe(false);
    expect(referencesTarget(42, target)).toBe(false);
  });

  it("terminates on pathologically deep data instead of overflowing the stack", () => {
    let deep: unknown = { global_id: G };
    for (let i = 0; i < 5_000; i++) deep = { child: deep };
    expect(() => referencesTarget(deep, target)).not.toThrow();
  });

  it("a global binding is not reported as a use of a collection or of an unrelated field", () => {
    const layers = [{ variables: { text: fieldVariable(G) } }];
    expect(referencesTarget(layers, { kind: "collection", id: G })).toBe(false);
    expect(referencesTarget(layers, { kind: "field", id: OTHER })).toBe(false);
  });
});

describe("scanRows → global", () => {
  it("reports each row once, by name order, however many bindings it has", () => {
    const bound = { variables: { text: fieldVariable(G) } };
    const rows = [
      { id: "p2", name: "Pricing", data: [[bound, bound], {}] },
      { id: "p1", name: "Landing", data: [[bound], { cms: fieldVariable(G) }] },
      { id: "p3", name: "Unrelated", data: [[{ variables: { text: fieldVariable(OTHER) } }], {}] },
    ];
    expect(scanRows(rows, target)).toEqual([
      { id: "p1", name: "Landing" },
      { id: "p2", name: "Pricing" },
    ]);
  });

  it("finds a binding that lives only in the second data column (settings / variants)", () => {
    const rows = [{ id: "c1", name: "Hero", data: [[], [{ text: fieldVariable(G) }], {}] }];
    expect(scanRows(rows, target)).toEqual([{ id: "c1", name: "Hero" }]);
  });
});
