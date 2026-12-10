"use client";

/**
 * Quiz Settings Component
 *
 * Settings panel for `quiz` layers: which quiz collection to render, whether to
 * show every question as steps or a single question, and step behaviour.
 */

import React, { useCallback, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import SettingsPanel from "../SettingsPanel";

import { useQuizLayerData } from "@/hooks/use-quiz-layer-data";
import {
  DEFAULT_QUIZ_LABELS,
  describeQuizStatus,
  ensureQuizParts,
  getMissingQuizPartKeys,
  quizItemTitle,
  resolveQuizQuestions,
  resolveQuizSchema,
  type QuizLabelsResolved,
  type QuizRenderMode,
} from "@/lib/quiz";
import { generateId } from "@/lib/utils";
import { useQuizPreviewStore } from "@/stores/editor/useQuizPreviewStore";
import { useCollectionsStore } from "@/stores/editor/useCollectionsStore";
import type { Layer, QuizSettings as QuizSettingsType } from "@/types/funnel";

const LABEL_FIELDS: Array<{ key: keyof QuizLabelsResolved; label: string }> = [
  { key: "progress", label: "Progress" },
  { key: "previous", label: "Previous" },
  { key: "skip", label: "Skip" },
  { key: "next", label: "Next" },
  { key: "submit", label: "Submit" },
];

/**
 * One UI-string field. Commits on blur / Enter (not per keystroke) so editing a
 * label is a single undo step; clearing it falls back to the default.
 */
function LabelField({
  id,
  label,
  value,
  placeholder,
  onCommit,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  React.useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <div className="grid grid-cols-3 items-center">
      <Label variant="muted" htmlFor={id}>
        {label}
      </Label>
      <div className="col-span-2">
        <Input
          id={id}
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </div>
    </div>
  );
}

interface QuizSettingsPanelProps {
  layer: Layer | null;
  onLayerUpdate: (layerId: string, updates: Partial<Layer>) => void;
}

const MODE_OPTIONS: { value: QuizRenderMode; label: string }[] = [
  { value: "steps", label: "All questions (steps)" },
  { value: "single", label: "Single question" },
];

export default function QuizSettingsPanel({
  layer,
  onLayerUpdate,
}: QuizSettingsPanelProps) {
  const [isOpen, setIsOpen] = useState(true);

  const settings = layer?.settings?.quiz;
  const mode: QuizRenderMode = settings?.mode ?? "steps";

  const collections = useCollectionsStore((s) => s.collections);
  const fieldsByCollection = useCollectionsStore((s) => s.fields);
  const { fields, items, assets } = useQuizLayerData(
    layer?.id ?? "",
    settings?.collectionId,
  );

  // Only quiz-shaped collections can be chosen.
  const quizCollections = useMemo(
    () =>
      collections.filter((c) =>
        resolveQuizSchema(fieldsByCollection[c.id] ?? []),
      ),
    [collections, fieldsByCollection],
  );

  // The chosen mode's outcome (drives the status line) …
  const resolved = useMemo(
    () =>
      fields && items
        ? resolveQuizQuestions({
            fields,
            items,
            mode,
            itemId: settings?.itemId,
            assets,
          })
        : null,
    [fields, items, mode, settings?.itemId, assets],
  );

  // … and every question, for the single-question picker.
  const questionChoices = useMemo(() => {
    if (!fields || !items) return [];
    const all = resolveQuizQuestions({ fields, items, mode: "steps", assets });
    const invalidIds = new Set(all.invalid.map((i) => i.itemId));
    return all.items.map((item) => ({
      id: item.id,
      title: quizItemTitle(all.schema, item),
      valid: !invalidIds.has(item.id),
    }));
  }, [fields, items, assets]);

  const updateQuiz = useCallback(
    (updates: Partial<QuizSettingsType>) => {
      if (!layer) return;
      onLayerUpdate(layer.id, {
        settings: { ...layer.settings, quiz: { ...settings, ...updates } },
      });
    },
    [layer, settings, onLayerUpdate],
  );

  const previewId = useQuizPreviewStore((s) =>
    layer ? s.byLayer[layer.id] : undefined,
  );
  const setPreview = useQuizPreviewStore((s) => s.setPreview);

  const handleLabelCommit = (key: keyof QuizLabelsResolved, value: string) => {
    const next = { ...settings?.labels };
    if (value.trim() === "") delete next[key];
    else next[key] = value;
    updateQuiz({ labels: Object.keys(next).length > 0 ? next : undefined });
  };

  const missingParts = layer ? getMissingQuizPartKeys(layer) : [];
  const handleAddMissingParts = () => {
    if (!layer) return;
    onLayerUpdate(layer.id, {
      children: ensureQuizParts(layer, () => generateId("lyr")),
    });
  };

  const handleCollectionChange = (collectionId: string) =>
    updateQuiz({ collectionId, itemId: undefined });

  const handleModeChange = (next: QuizRenderMode) => {
    if (next === "single") {
      // Start on the first complete question rather than an empty choice.
      const first = questionChoices.find((q) => q.valid) ?? questionChoices[0];
      updateQuiz({ mode: next, itemId: settings?.itemId ?? first?.id });
    } else {
      updateQuiz({ mode: next, itemId: undefined });
    }
  };

  if (!layer || layer.name !== "quiz") return null;

  const hiddenCount = resolved?.invalid.length ?? 0;

  return (
    <SettingsPanel
      title="Quiz"
      isOpen={isOpen}
      onToggle={() => setIsOpen(!isOpen)}
    >
      <div className="flex flex-col gap-2.5">
        <div className="grid grid-cols-3 items-center">
          <Label variant="muted">Quiz</Label>
          <div className="col-span-2">
            <Select
              value={settings?.collectionId ?? ""}
              onValueChange={handleCollectionChange}
              disabled={quizCollections.length === 0}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Choose a quiz" />
              </SelectTrigger>
              <SelectContent>
                {quizCollections.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {quizCollections.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No quiz collections yet. Create one from the Quiz sample in the CMS.
          </p>
        ) : null}

        {settings?.collectionId ? (
          <>
            <div className="grid grid-cols-3 items-center">
              <Label variant="muted">Show</Label>
              <div className="col-span-2">
                <Select
                  value={mode}
                  onValueChange={(v: QuizRenderMode) => handleModeChange(v)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MODE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {mode === "single" ? (
              <div className="grid grid-cols-3 items-center">
                <Label variant="muted">Question</Label>
                <div className="col-span-2">
                  <Select
                    value={settings.itemId ?? ""}
                    onValueChange={(itemId) => updateQuiz({ itemId })}
                    disabled={questionChoices.length === 0}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Choose a question" />
                    </SelectTrigger>
                    <SelectContent>
                      {questionChoices.map((q) => (
                        <SelectItem key={q.id} value={q.id}>
                          {q.valid ? q.title : `${q.title} (incomplete)`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="quiz-auto-advance"
                  checked={!!settings.autoAdvance}
                  onCheckedChange={(checked: boolean) =>
                    updateQuiz({ autoAdvance: checked })
                  }
                />
                <Label
                  variant="muted"
                  htmlFor="quiz-auto-advance"
                  className="cursor-pointer"
                >
                  Auto-advance on single choice
                </Label>
              </div>
            )}

            {resolved?.status === "ok" && resolved.questions.length > 1 ? (
              <div className="grid grid-cols-3 items-center">
                <Label variant="muted">Preview</Label>
                <div className="col-span-2">
                  <Select
                    value={
                      resolved.questions.find((q) => q.id === previewId)?.id ??
                      resolved.questions[0]!.id
                    }
                    onValueChange={(id) => setPreview(layer.id, id)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {resolved.questions.map((q, i) => (
                        <SelectItem key={q.id} value={q.id}>
                          {i + 1}. {q.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : null}

            {resolved && resolved.status !== "ok" ? (
              <p className="text-xs text-muted-foreground">
                {describeQuizStatus(resolved.status)}
              </p>
            ) : null}
            {resolved?.status === "ok" ? (
              <p className="text-xs text-muted-foreground">
                {resolved.questions.length === 1
                  ? "1 question"
                  : `${resolved.questions.length} questions`}
                {hiddenCount > 0 ? ` · ${hiddenCount} hidden (incomplete)` : ""}
              </p>
            ) : null}
          </>
        ) : null}

        {settings?.collectionId ? (
          <div className="flex flex-col gap-2.5 border-t pt-2.5">
            <Label variant="muted">Button &amp; progress text</Label>
            {LABEL_FIELDS.map(({ key, label }) => (
              <LabelField
                key={key}
                id={`quiz-label-${key}`}
                label={label}
                value={settings.labels?.[key] ?? ""}
                placeholder={DEFAULT_QUIZ_LABELS[key]}
                onCommit={(value) => handleLabelCommit(key, value)}
              />
            ))}
            <p className="text-xs text-muted-foreground">
              Use {"{current}"} and {"{total}"} in the progress text.
            </p>
          </div>
        ) : null}

        {missingParts.length > 0 ? (
          <div className="flex flex-col gap-2 border-t pt-2.5">
            <p className="text-xs text-muted-foreground">
              {missingParts.length === 1
                ? "1 style layer is missing."
                : `${missingParts.length} style layers are missing.`}{" "}
              Add them to style the quiz&apos;s parts from the Layers tab.
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={handleAddMissingParts}
            >
              Add style layers
            </Button>
          </div>
        ) : null}
      </div>
    </SettingsPanel>
  );
}
