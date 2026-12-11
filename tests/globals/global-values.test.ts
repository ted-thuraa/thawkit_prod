import { describe, expect, it } from "vitest";
import {
  extractGlobalValueRefs,
  isUnsafeUrl,
  validateGlobalValue,
} from "@/lib/editor/write/global-values";

const U = "3f1c0e2a-5b7d-4e8f-9a1b-2c3d4e5f6a7b";
const ok = (type: Parameters<typeof validateGlobalValue>[0], v: string) =>
  expect(validateGlobalValue(type, v), `${type}: ${v}`).toBeNull();
const bad = (type: Parameters<typeof validateGlobalValue>[0], v: string) =>
  expect(validateGlobalValue(type, v), `${type}: ${v}`).toEqual(
    expect.any(String),
  );

describe("validateGlobalValue", () => {
  it("accepts any text", () => {
    ok("text", "Hello\nWorld <b>x</b>");
    ok("text", " leading and trailing ");
  });

  it("rich_text requires a serialized TipTap doc", () => {
    ok("rich_text", JSON.stringify({ type: "doc", content: [] }));
    ok("rich_text", JSON.stringify({ type: "doc" }));
    bad("rich_text", "plain string");
    bad("rich_text", "[]");
    bad("rich_text", JSON.stringify({ type: "paragraph" }));
    bad("rich_text", JSON.stringify({ type: "doc", content: "x" }));
  });

  it("number accepts what <input type=number> emits and nothing else", () => {
    for (const v of ["0", "12", "-3.5", "+4", ".5", "5.", "1e3", "-2E-4", " 7 "]) ok("number", v);
    for (const v of ["abc", "1,000", "1 2", "Infinity", "NaN", "0x10", "1e999", "--1", "", "9".repeat(65)]) bad("number", v);
  });

  it("date requires an ISO-8601 instant with an offset", () => {
    ok("date", "2026-12-11T10:00:00.000Z");
    ok("date", "2026-12-11T10:00Z");
    ok("date", "2026-12-11T10:00:00+03:00");
    bad("date", "2026-12-11");
    bad("date", "2026-12-11T10:00:00"); // no offset
    bad("date", "2026-13-40T10:00:00Z"); // impossible calendar date
    bad("date", "yesterday");
  });

  it("color accepts every format the picker emits", () => {
    for (const v of ["#fff", "#FFFF", "#112233", "#11223344", "#112233/50", "#112233/100", "rgba(1,2,3,0.5)", "rgb(1, 2, 3)", "color:var(--64ddf774a5abc)"]) ok("color", v);
    for (const v of ["red", "#12", "#12345", "#112233/101", "url(x)", "javascript:alert(1)", "color:var(--)", "rgba(1,2,3,2)", "#" + "f".repeat(70)]) bad("color", v);
  });

  it("image requires an asset id", () => {
    ok("image", U);
    bad("image", "not-a-uuid");
    bad("image", "https://evil.example/x.png");
  });

  describe("link", () => {
    it("accepts url, page and asset links", () => {
      ok("link", JSON.stringify({ type: "url", url: "https://example.com/a?b=1#c" }));
      ok("link", JSON.stringify({ type: "url", url: "mailto:a@b.co" }));
      ok("link", JSON.stringify({ type: "url", url: "/relative" }));
      ok("link", JSON.stringify({ type: "url" }));
      ok("link", JSON.stringify({ type: "page", page: { id: "pg_1", collection_item_id: U, anchor_layer_id: null } }));
      ok("link", JSON.stringify({ type: "asset", asset: { id: U } }));
      ok("link", JSON.stringify({ type: "asset", asset: { id: null } }));
    });

    it("rejects malformed structures", () => {
      bad("link", "nope");
      bad("link", "[]");
      bad("link", JSON.stringify({ type: "video" }));
      bad("link", JSON.stringify({ type: "url", extra: 1 }));
      bad("link", JSON.stringify({ type: "asset", asset: { id: "x" } }));
      bad("link", JSON.stringify({ type: "page", page: { id: "" } }));
      bad("link", JSON.stringify({ type: "page", page: { id: "p", collection_item_id: "x" } }));
      bad("link", JSON.stringify({ type: "url", url: "a".repeat(2049) }));
    });

    it("rejects script-executing URL schemes, including obfuscated ones", () => {
      for (const url of [
        "javascript:alert(1)",
        "JaVaScRiPt:alert(1)",
        "  javascript:alert(1)",
        "java\tscript:alert(1)",
        "java\nscript:alert(1)",
        "\u0001javascript:alert(1)",
        "data:text/html,<script>1</script>",
        "vbscript:x",
        "file:///etc/passwd",
        "blob:https://x/y",
      ]) {
        bad("link", JSON.stringify({ type: "url", url }));
        expect(isUnsafeUrl(url), url).toBe(true);
      }
      expect(isUnsafeUrl("https://example.com/javascript:x")).toBe(false);
      expect(isUnsafeUrl("/data:notascheme")).toBe(false);
    });
  });
});

describe("extractGlobalValueRefs", () => {
  it("finds the asset behind an image value", () => {
    expect(extractGlobalValueRefs("image", U)).toEqual({ assetIds: [U], pageIds: [] });
  });
  it("finds asset and page targets of links", () => {
    expect(extractGlobalValueRefs("link", JSON.stringify({ type: "asset", asset: { id: U } }))).toEqual({ assetIds: [U], pageIds: [] });
    expect(extractGlobalValueRefs("link", JSON.stringify({ type: "page", page: { id: "pg_1" } }))).toEqual({ assetIds: [], pageIds: ["pg_1"] });
  });
  it("only follows the member matching the link type", () => {
    expect(extractGlobalValueRefs("link", JSON.stringify({ type: "url", url: "x", asset: { id: U } }))).toEqual({ assetIds: [], pageIds: [] });
  });
  it("yields nothing for other types or unparseable values, and never throws", () => {
    for (const [t, v] of [["text", U], ["number", "1"], ["link", "{"], ["image", "nope"]] as const) {
      expect(extractGlobalValueRefs(t, v)).toEqual({ assetIds: [], pageIds: [] });
    }
  });
});
