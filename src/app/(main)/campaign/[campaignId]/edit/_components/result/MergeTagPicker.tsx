"use client";

/**
 * Merge-tag picker (result pages, spec §5): the `{ }` button in the
 * text-formatting toolbar (shown while text is highlighted in an inline
 * edit), and the drill-down it opens. The slash menu's "Merge tag" opens the
 * same picker at the caret.
 *
 * - Root: the groups (Quiz answers, Scores, Lead, Scorecard, Links, Other),
 *   each with "›". Clicking one (or Enter / → on it) drills in; "‹ <group>"
 *   goes back up, and so do ← and Backspace in an empty search.
 * - Every tag shows its bold name with its sample value underneath; score
 *   samples follow the simulator.
 * - Typing searches every tag at once (flat list, best match first, with
 *   where each one lives).
 * - Picking a tag inserts it (`addFieldVariable`), replacing any highlighted
 *   text, and closes.
 *
 * Focus moves into the search field while open (the editor keeps its caret)
 * and goes back to the editor on close, never to the toolbar button. A click
 * back into the canvas (which moves focus into the iframe) closes it.
 * Open state lives in `useMergeTagStore`, so the slash menu's "Merge tag"
 * item can open it too.
 */

import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Command as CommandPrimitive } from "cmdk";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  createMergeTagVariable,
  findMergeTagFolder,
  searchMergeTags,
  type MergeTag,
  type MergeTagCatalog,
  type MergeTagEntry,
} from "@/lib/merge-tags/catalog";
import { useCanvasTextEditorStore } from "@/stores/editor/useCanvasTextEditorStore";
import { useMergeTagStore } from "@/stores/editor/useMergeTagStore";

const ITEM_CLASS =
  "relative flex min-h-7 cursor-default items-center gap-2 rounded-md px-2.5 py-1.5 text-xs/relaxed outline-hidden select-none data-[selected=true]:bg-muted data-[selected=true]:text-foreground";

/** Put the caret back in the inline editor (if it is still editing). */
function refocusEditor(): void {
  const { editor, isEditing } = useCanvasTextEditorStore.getState();
  if (editor && !editor.isDestroyed && isEditing) editor.commands.focus();
}

function insertTag(tag: MergeTag): void {
  const store = useCanvasTextEditorStore.getState();
  if (!store.editor || store.editor.isDestroyed) return;
  store.addFieldVariable(createMergeTagVariable(tag), undefined, undefined, tag.label);
}

function TagRow({
  tag,
  title,
  context,
  onPick,
}: {
  tag: MergeTag;
  title: string;
  /** Where the tag lives, shown in search results. */
  context?: string;
  onPick: (tag: MergeTag) => void;
}) {
  return (
    <CommandPrimitive.Item
      value={`tag:${tag.key}`}
      onSelect={() => onPick(tag)}
      className={cn(ITEM_CLASS, "items-start")}
    >
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-foreground">{title}</div>
        <div className="truncate text-muted-foreground">
          {tag.sample || "—"}
          {context && <span className="opacity-70"> · {context}</span>}
        </div>
      </div>
    </CommandPrimitive.Item>
  );
}

export function MergeTagPickerPanel({
  catalog,
  onPick,
}: {
  catalog: MergeTagCatalog;
  onPick: (tag: MergeTag) => void;
}) {
  const [path, setPath] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  // A folder can disappear (e.g. a question deleted); stop at the last one
  // that still exists.
  const folders = useMemo(() => {
    const found = [];
    for (const id of path) {
      const folder = findMergeTagFolder(catalog, id);
      if (!folder) break;
      found.push(folder);
    }
    return found;
  }, [catalog, path]);
  const current = folders[folders.length - 1] ?? null;
  const entries: MergeTagEntry[] = current ? current.children : catalog.groups;
  const results = useMemo(
    () => (query.trim() ? searchMergeTags(catalog, query) : null),
    [catalog, query],
  );

  const goUp = () => setPath(folders.slice(0, -1).map((folder) => folder.id));
  const openFolder = (id: string) =>
    setPath([...folders.map((folder) => folder.id), id]);

  // The highlighted row (cmdk's value), so → can open a highlighted group.
  const [highlighted, setHighlighted] = useState("");
  const parentName = folders.length > 1 ? folders[folders.length - 2].name : null;

  return (
    <Command
      shouldFilter={false}
      loop
      value={highlighted}
      onValueChange={setHighlighted}
      className="rounded-lg p-0"
      onKeyDown={(event) => {
        if (query) return;
        // Browsing: ← / Backspace go up a level, → opens the highlighted group.
        if ((event.key === "Backspace" || event.key === "ArrowLeft") && folders.length > 0) {
          event.preventDefault();
          goUp();
        } else if (event.key === "ArrowRight" && highlighted.startsWith("folder:")) {
          event.preventDefault();
          openFolder(highlighted.slice("folder:".length));
        }
      }}
    >
      {current && !results && (
        <button
          type="button"
          onClick={goUp}
          aria-label={`Back to ${parentName ?? "all groups"}`}
          className="flex items-center gap-1 px-2 pt-1.5 pb-0.5 text-left text-xs font-medium text-foreground hover:text-foreground/80"
        >
          <ChevronLeft aria-hidden className="size-3.5" />
          <span className="truncate">{current.name}</span>
        </button>
      )}
      <CommandInput
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder="Search merge tags"
        aria-label={current ? `Search merge tags (in ${current.name})` : "Search merge tags"}
      />
      <CommandList className="max-h-80 p-1">
        <CommandEmpty>No merge tags found.</CommandEmpty>
        {results
          ? results.map((tag) => (
              <TagRow
                key={tag.key}
                tag={tag}
                title={tag.label}
                context={tag.path.join(" › ")}
                onPick={onPick}
              />
            ))
          : entries.map((entry) =>
              entry.kind === "folder" ? (
                <CommandPrimitive.Item
                  key={entry.id}
                  value={`folder:${entry.id}`}
                  onSelect={() => openFolder(entry.id)}
                  className={ITEM_CLASS}
                >
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  <span className="sr-only">, group</span>
                  <ChevronRight
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                </CommandPrimitive.Item>
              ) : (
                <TagRow key={entry.key} tag={entry} title={entry.name} onPick={onPick} />
              ),
            )}
      </CommandList>
    </Command>
  );
}

interface Measurable {
  getBoundingClientRect: () => DOMRect;
}

/**
 * The text-formatting toolbar's `{ }` button and its picker. Renders nothing
 * when the page offers no merge tags.
 *
 * Opened from the button, the picker hangs below it and the tag replaces the
 * highlighted text. Opened from the slash menu ("Merge tag"), nothing is
 * highlighted and the toolbar is hidden, so it hangs from the caret instead
 * (mapped out of the zoomed canvas iframe).
 */
export function MergeTagPickerButton({
  renderTrigger,
  iframeElement,
  zoom,
}: {
  /** The toolbar's own button; `pressed` while the picker hangs from it. */
  renderTrigger: (pressed: boolean) => React.ReactElement;
  /** The canvas iframe (for the caret anchor). */
  iframeElement: HTMLIFrameElement | null;
  /** Canvas zoom percentage (for the caret anchor). */
  zoom: number;
}) {
  const catalog = useMergeTagStore((s) => s.catalog);
  const open = useMergeTagStore((s) => s.pickerOpen);
  const anchor = useMergeTagStore((s) => s.pickerAnchor);
  const setOpen = useMergeTagStore((s) => s.setPickerOpen);
  const isEditing = useCanvasTextEditorStore((s) => s.isEditing);

  // The caret, in this window's coordinates. Read lazily by the popover.
  const frameRef = useRef({ iframeElement, zoom });
  useLayoutEffect(() => {
    frameRef.current = { iframeElement, zoom };
  });
  const caretAnchor = useRef<Measurable>({
    getBoundingClientRect: () => {
      const { editor } = useCanvasTextEditorStore.getState();
      const { iframeElement: frame, zoom: currentZoom } = frameRef.current;
      if (!editor || editor.isDestroyed || !frame) return new DOMRect();
      try {
        const coords = editor.view.coordsAtPos(editor.state.selection.from);
        const box = frame.getBoundingClientRect();
        const scale = currentZoom / 100;
        return new DOMRect(
          box.left + coords.left * scale,
          box.top + coords.top * scale,
          0,
          (coords.bottom - coords.top) * scale,
        );
      } catch {
        return new DOMRect();
      }
    },
  });

  // Inline editing ended (or this toolbar went away): close the picker.
  useEffect(() => {
    if (!isEditing) useMergeTagStore.getState().setPickerOpen(false);
  }, [isEditing]);
  useEffect(() => () => useMergeTagStore.getState().setPickerOpen(false), []);

  // Clicking back into the canvas moves focus into the iframe, which the
  // popover can't see: close on the parent window's blur instead.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, [open, setOpen]);

  if (!catalog) return null;

  return (
    <Popover open={open} onOpenChange={(next) => setOpen(next)}>
      <PopoverTrigger asChild>
        {renderTrigger(open && anchor === "toolbar")}
      </PopoverTrigger>
      {anchor === "caret" && <PopoverAnchor virtualRef={caretAnchor} />}
      <PopoverContent
        align="start"
        sideOffset={6}
        // Follow the toolbar (or caret), which moves as the canvas scrolls.
        updatePositionStrategy="always"
        className="w-72 gap-0 p-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          refocusEditor();
        }}
      >
        <MergeTagPickerPanel
          catalog={catalog}
          onPick={(tag) => {
            setOpen(false);
            insertTag(tag);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
