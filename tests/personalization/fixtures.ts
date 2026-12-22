import { createDefaultScoreTiers } from "@/lib/scoring";
import type { PersonalizationScores } from "@/lib/personalization";
import type {
  DynamicRichTextVariable,
  DynamicTextVariable,
  ImageSlotValue,
  Layer,
  LinkSettings,
  SectionPersonalization,
} from "@/types/funnel";

/** Low 0–39 · Medium 40–79 · High 80–100 */
export const TIERS = createDefaultScoreTiers();
export const LOW = "tier_low";
export const MEDIUM = "tier_medium";
export const HIGH = "tier_high";

export const CAT_A = "00000000-0000-4000-8000-00000000000a";
export const CAT_B = "00000000-0000-4000-8000-00000000000b";

export const text = (content: string): DynamicTextVariable => ({
  type: "dynamic_text",
  data: { content },
});

export const rich = (content: string): DynamicRichTextVariable => ({
  type: "dynamic_rich_text",
  data: {
    content: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: content }] }],
    },
  },
});

export const urlLink = (url: string): LinkSettings => ({ type: "url", url: text(url) });

export const imageValue = (assetId: string): ImageSlotValue => ({
  src: { type: "asset", data: { asset_id: assetId } },
  alt: text(`alt ${assetId}`),
});

export function heading(id: string, content: string): Layer {
  return {
    id,
    name: "heading",
    classes: "text-xl",
    restrictions: { editText: true },
    variables: { text: text(content) },
  };
}

export function image(id: string, assetId: string, link?: LinkSettings): Layer {
  return {
    id,
    name: "image",
    variables: { image: imageValue(assetId), ...(link ? { link } : {}) },
  };
}

export function button(id: string, label: string, url: string): Layer {
  return {
    id,
    name: "button",
    variables: { link: urlLink(url) },
    children: [
      {
        id: `${id}-label`,
        name: "text",
        restrictions: { editText: true },
        variables: { text: text(label) },
      },
    ],
  };
}

export function div(id: string, children: Layer[], extra: Partial<Layer> = {}): Layer {
  return { id, name: "div", children, ...extra };
}

export function section(
  id: string,
  children: Layer[],
  personalization?: SectionPersonalization,
): Layer {
  return { id, name: "section", children, ...(personalization ? { personalization } : {}) };
}

export function page(...sections: Layer[]): Layer[] {
  return [{ id: "body", name: "body", children: sections }];
}

export const scores = (
  overall: number | null,
  categories: Record<string, number | null> = {},
): PersonalizationScores => ({ overall, categories });

/** Depth-first lookup (test helper). */
export function find(layers: readonly Layer[], id: string): Layer | undefined {
  for (const layer of layers) {
    if (layer.id === id) return layer;
    const hit = layer.children ? find(layer.children, id) : undefined;
    if (hit) return hit;
  }
  return undefined;
}
