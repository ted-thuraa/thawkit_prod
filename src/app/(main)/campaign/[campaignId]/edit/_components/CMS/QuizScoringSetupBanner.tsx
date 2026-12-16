"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import Icon from "@/components/ui/icon";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QUIZ_CATEGORY_EXCLUDE_KEY } from "@/lib/quiz";
import { useCollectionsStore } from "@/stores/editor/useCollectionsStore";

/**
 * Shown above a Quiz collection that was created before scoring existed (it
 * has no "Categories" field). One click adds "Scoring enabled" and
 * "Categories", pointing at the chosen categories collection — by default the
 * funnel's Quiz Categories collection, or a new one.
 */

const NEW_COLLECTION = "__new__";

interface QuizScoringSetupBannerProps {
  quizCollectionId: string;
}

export default function QuizScoringSetupBanner({
  quizCollectionId,
}: QuizScoringSetupBannerProps) {
  const collections = useCollectionsStore((s) => s.collections);
  const fields = useCollectionsStore((s) => s.fields);
  const addQuizScoringFields = useCollectionsStore((s) => s.addQuizScoringFields);
  const [isSaving, setIsSaving] = useState(false);

  const candidates = useMemo(
    () => collections.filter((c) => c.id !== quizCollectionId),
    [collections, quizCollectionId],
  );
  // A collection already set up as quiz categories is the natural default.
  const defaultChoice = useMemo(
    () =>
      candidates.find((c) =>
        (fields[c.id] ?? []).some((f) => f.key === QUIZ_CATEGORY_EXCLUDE_KEY),
      )?.id ?? NEW_COLLECTION,
    [candidates, fields],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const choice =
    picked &&
    ((picked === NEW_COLLECTION && defaultChoice === NEW_COLLECTION) ||
      candidates.some((c) => c.id === picked))
      ? picked
      : defaultChoice;

  const setUp = async () => {
    setIsSaving(true);
    try {
      await addQuizScoringFields(
        quizCollectionId,
        choice === NEW_COLLECTION ? null : choice,
      );
      toast.success("Scoring is set up", {
        description: "Tag each question with its categories in the question editor.",
      });
    } catch (error) {
      toast.error("Couldn't set up scoring", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="mx-4 mt-4 flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2.5"
      data-testid="quiz-scoring-setup"
    >
      <Icon name="info" className="size-3.5 shrink-0 text-muted-foreground" />
      <p className="text-xs text-muted-foreground flex-1 min-w-48">
        This quiz was made before category scoring. Add the scoring fields to
        tag questions with categories and turn scoring on or off per question.
      </p>
      <Select
        value={choice}
        onValueChange={setPicked}
        disabled={isSaving}
      >
        <SelectTrigger className="w-56" aria-label="Categories collection">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {/* The server reuses an existing Quiz Categories collection when
              given none, so "new" is offered only when there isn't one. */}
          {defaultChoice === NEW_COLLECTION && (
            <SelectItem value={NEW_COLLECTION}>
              New Quiz Categories collection
            </SelectItem>
          )}
          {candidates.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              Categories from “{c.name}”
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button size="sm" onClick={setUp} disabled={isSaving}>
        {isSaving ? "Setting up…" : "Add scoring fields"}
      </Button>
    </div>
  );
}
