"use client";

/**
 * The "/" menu's card: group labels, options, the empty state and the
 * screen-reader announcement. Positioning is up to the host menu
 * (`SlashMenu` on the canvas, `RichTextSlashMenu` in the sheet editor).
 *
 * Two looks: `dark` matches the canvas selection toolbar; `light` uses the
 * app's popover tokens, like the dropdowns around the sheet editor.
 */

import React from "react";
import {
  Braces,
  Check,
  Component,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Image as ImageIcon,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Table,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  isSlashMenuItemCurrent,
  SLASH_MENU_GROUP_LABELS,
  type SlashMenuIcon,
} from "@/lib/editor/slash-menu-items";
import type { SlashMenuController } from "@/hooks/use-slash-menu";

const ICONS: Record<SlashMenuIcon, LucideIcon> = {
  paragraph: Pilcrow,
  heading1: Heading1,
  heading2: Heading2,
  heading3: Heading3,
  heading4: Heading4,
  heading5: Heading5,
  heading6: Heading6,
  bulletList: List,
  orderedList: ListOrdered,
  quote: Quote,
  divider: Minus,
  table: Table,
  image: ImageIcon,
  component: Component,
  mergeTag: Braces,
};

const TONES = {
  dark: {
    card: "rounded-xl border border-white/10 bg-neutral-900 text-neutral-200 shadow-[0_8px_30px_rgba(0,0,0,0.35)]",
    list: "p-1.5 [scrollbar-color:rgb(255_255_255/0.2)_transparent]",
    separator: "mx-1 my-1.5 h-px bg-white/10",
    label: "px-2 pt-1 pb-1 text-[11px] font-medium text-neutral-400",
    option: "h-8 gap-2.5 rounded-lg px-2 text-[13px] text-neutral-200",
    optionActive: "bg-white/10 text-white",
    icon: "size-4 text-neutral-400",
    iconActive: "text-white",
    check: "text-neutral-400",
    detail: "text-neutral-500",
    empty: "px-2 py-1.5 text-[13px] text-neutral-400",
  },
  light: {
    card: "rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10",
    list: "p-1",
    separator: "-mx-1 my-1 h-px bg-border/50",
    label: "px-2 py-1.5 text-xs text-muted-foreground",
    option: "min-h-7 gap-2 rounded-md px-2 py-1 text-xs/relaxed",
    optionActive: "bg-accent text-accent-foreground",
    icon: "size-3.5 text-muted-foreground",
    iconActive: "text-accent-foreground",
    check: "text-muted-foreground",
    detail: "text-muted-foreground",
    empty: "px-2 py-1.5 text-xs text-muted-foreground",
  },
} as const;

interface SlashMenuCardProps {
  menu: SlashMenuController;
  tone: keyof typeof TONES;
  /** The card element (the host measures it for placement). */
  cardRef?: React.Ref<HTMLDivElement>;
  /** The scrolling list (also given to `useSlashMenu`). */
  listRef: React.Ref<HTMLDivElement>;
}

export function SlashMenuCard({
  menu,
  tone,
  cardRef,
  listRef,
}: SlashMenuCardProps) {
  const {
    context,
    items,
    sections,
    activeIndex,
    highlightIndex,
    runItem,
    announcement,
    idPrefix,
  } = menu;
  const styles = TONES[tone];
  if (!context) return null;

  return (
    <>
      <div
        ref={cardRef}
        className={cn(
          "flex max-h-[inherit] flex-col overflow-hidden",
          styles.card,
          "animate-in fade-in-0 zoom-in-95 duration-100 motion-reduce:animate-none",
        )}
      >
        <div
          ref={listRef}
          role="listbox"
          aria-label="Slash commands"
          className={cn(
            "relative min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]",
            styles.list,
          )}
        >
          {items.length === 0 ? (
            <div className={styles.empty}>No results</div>
          ) : (
            sections.map((section, sectionIndex) => {
              const labelId = section.group
                ? `${idPrefix}-group-${section.group}`
                : undefined;
              return (
                <React.Fragment key={section.group ?? "results"}>
                  {sectionIndex > 0 && (
                    <div role="separator" className={styles.separator} />
                  )}
                  <div role="group" aria-labelledby={labelId}>
                    {section.group && (
                      <div id={labelId} className={styles.label}>
                        {SLASH_MENU_GROUP_LABELS[section.group]}
                      </div>
                    )}
                    {section.entries.map(({ item, index }, entryIndex) => {
                      const Icon = ICONS[item.icon];
                      const active = index === activeIndex;
                      const current = isSlashMenuItemCurrent(item, context);
                      return (
                        <div
                          key={item.id}
                          id={`${idPrefix}-option-${index}`}
                          role="option"
                          aria-selected={active}
                          data-index={index}
                          data-first-in-group={entryIndex === 0}
                          onMouseMove={() => {
                            if (!active) highlightIndex(index);
                          }}
                          onClick={() => runItem(item)}
                          className={cn(
                            "flex cursor-pointer items-center",
                            styles.option,
                            active && styles.optionActive,
                          )}
                        >
                          <Icon
                            aria-hidden
                            className={cn(
                              "shrink-0",
                              styles.icon,
                              active && styles.iconActive,
                            )}
                          />
                          <span className="truncate">{item.label}</span>
                          {item.detail && !current && (
                            <span
                              className={cn(
                                "ml-auto max-w-[45%] shrink-0 truncate pl-2",
                                styles.detail,
                              )}
                            >
                              {item.detail}
                            </span>
                          )}
                          {current && (
                            <Check
                              aria-label="Current"
                              className={cn(
                                "ml-auto size-3.5 shrink-0",
                                styles.check,
                              )}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </>
  );
}

export default SlashMenuCard;
