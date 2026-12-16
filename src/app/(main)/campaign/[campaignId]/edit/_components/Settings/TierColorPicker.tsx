"use client";

/**
 * TierColorPicker
 *
 * Compact swatch button → popover with the tier palette and a hex field.
 * Deliberately NOT the canvas ColorPicker: that one offers color variables,
 * gradients and opacity, none of which a tier color (a plain `#rrggbb`
 * stored with the funnel and shown to respondents) can hold.
 */

import { useState } from "react";
import Icon from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SCORE_TIER_COLOR_PATTERN, SCORE_TIER_PALETTE } from "@/lib/scoring";
import { cn } from "@/lib/utils";

interface TierColorPickerProps {
  value: string;
  onChange: (color: string) => void;
  /** Accessible name, e.g. "Color for Low". */
  label: string;
  disabled?: boolean;
  invalid?: boolean;
}

/** "#ABC" / "abc123" → "#aabbcc" / "#abc123"; null when not a hex color. */
export function parseHexColor(input: string): string | null {
  const raw = input.trim().replace(/^#/, "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  const hex = `#${full}`.toLowerCase();
  return SCORE_TIER_COLOR_PATTERN.test(hex) ? hex : null;
}

export default function TierColorPicker({
  value,
  onChange,
  label,
  disabled,
  invalid,
}: TierColorPickerProps) {
  const [open, setOpen] = useState(false);
  // What the user is typing in the hex field; null shows the current value.
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const hexText = hexDraft ?? value;

  const commitHex = () => {
    const parsed = hexDraft === null ? null : parseHexColor(hexDraft);
    if (parsed && parsed !== value) onChange(parsed);
    setHexDraft(null);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setHexDraft(null);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={invalid ? `${label} (invalid color)` : label}
          className={cn(
            "flex size-7 cursor-pointer items-center justify-center rounded-md outline-none",
            "hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring/50",
            "disabled:cursor-not-allowed disabled:opacity-50",
            invalid && "ring-2 ring-destructive/60",
          )}
        >
          <span
            className="size-5 rounded-[6px] outline -outline-offset-1 outline-black/10 dark:outline-white/10"
            style={{ backgroundColor: value }}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-3">
        <div
          role="listbox"
          aria-label="Tier colors"
          className="grid grid-cols-6 gap-1.5"
        >
          {SCORE_TIER_PALETTE.map((color) => {
            const selected = color === value.toLowerCase();
            return (
              <button
                key={color}
                type="button"
                role="option"
                aria-selected={selected}
                aria-label={color}
                onClick={() => {
                  onChange(color);
                  setOpen(false);
                }}
                className={cn(
                  "flex size-7 cursor-pointer items-center justify-center rounded-md outline-none",
                  "outline -outline-offset-1 outline-black/10 dark:outline-white/10",
                  "focus-visible:ring-2 focus-visible:ring-ring/50",
                  selected && "ring-2 ring-foreground/70 ring-offset-1 ring-offset-background",
                )}
                style={{ backgroundColor: color }}
              >
                {selected && <Icon name="check" className="size-3 text-white" />}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span
            aria-hidden
            className="size-6 shrink-0 rounded-md outline -outline-offset-1 outline-black/10 dark:outline-white/10"
            style={{ backgroundColor: parseHexColor(hexText) ?? value }}
          />
          <Input
            aria-label="Hex color"
            value={hexText}
            maxLength={7}
            spellCheck={false}
            disableKeyboardStep
            onChange={(e) => setHexDraft(e.target.value)}
            onBlur={commitHex}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitHex();
              } else if (e.key === "Escape") {
                setHexDraft(null);
              }
            }}
            aria-invalid={parseHexColor(hexText) === null || undefined}
            className="font-mono"
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
