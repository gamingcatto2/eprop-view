"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  analyzeImageWithDeepSeek,
  analyzeARSnapshotWithDeepSeek,
  type DeepAnalysisResult,
} from "@/app/actions/deepseek-analysis";
import {
  isActionResult,
  isSanitisedServerError,
  SANITISED_SERVER_MESSAGE,
} from "@/app/lib/action-result";
import {
  AiRecommendationCard,
  RECOMMENDATION_NEEDS_DEEPSEEK,
} from "@/components/ai/ai-recommendation";
import { DEEPSEEK_DATA_NOTICE as DATA_NOTICE } from "@/app/lib/ai/notices";

/** Deliberate submission only: live camera frames never call a paid/remote model. */
export function DeepAnalysisButton({
  imageId,
  anchorId,
}: {
  imageId?: string;
  anchorId?: string;
}) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<DeepAnalysisResult | null>(null);
  const [error, setError] = useState("");
  const analyze = async () => {
    setPending(true);
    setError("");
    setResult(null);
    try {
      const outcome = anchorId
        ? await analyzeARSnapshotWithDeepSeek(anchorId)
        : await analyzeImageWithDeepSeek(imageId!);
      if (!isActionResult(outcome) || !outcome.ok) {
        setError(
          isActionResult(outcome) && !outcome.ok
            ? outcome.error
            : "Analysis failed. Existing findings have been retained.",
        );
        return;
      }
      setResult(outcome.data);
      // Show the result at once. The page lists refresh in the background;
      // waiting for all of them kept the button on "Analyzing" long after
      // the analysis had finished.
      setPending(false);
      void Promise.all(
        [
          "ai-jobs",
          "ai-detections",
          "ai-detections-inspection",
          "all-ai-detections",
          "inspection-images",
          "inspections",
          "stats",
          "ar-anchors",
        ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      ).catch(() => {});
    } catch (caught) {
      const raw = caught instanceof Error ? caught.message : "";
      setError(
        raw && isSanitisedServerError(raw)
          ? SANITISED_SERVER_MESSAGE
          : raw || "Analysis failed. Existing findings have been retained.",
      );
    } finally {
      setPending(false);
    }
  };
  return (
    <section className="space-y-2 border-t border-slate-200 pt-3">
      <p className="text-xs text-slate-600">{DATA_NOTICE}</p>
      <p className="text-xs text-slate-600">
        Visual suggestions require engineer review. Photos do not measure crack
        width, concrete strength, tilt or settlement.
      </p>
      <button
        type="button"
        disabled={pending || (!imageId && !anchorId)}
        onClick={analyze}
        className="min-h-11 rounded-md border border-primary px-4 py-2 text-xs font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
      >
        {pending ? "Analyzing saved photo…" : "Deep AI analysis"}
      </button>
      <div role="status" className="space-y-2">
        {result && (
          <>
            <p className="text-xs text-slate-700 whitespace-pre-line">
              {result.provenance === "deepseek"
                ? `DeepSeek (${result.model})`
                : "Heuristic fallback (non-ML)"}
              : {result.summary}
              {result.fallbackReason ? ` ${result.fallbackReason}` : ""}
            </p>
            {result.recommendation ? (
              <AiRecommendationCard
                recommendation={result.recommendation}
                model={result.model}
              />
            ) : (
              <p className="text-xs text-slate-600">
                {RECOMMENDATION_NEEDS_DEEPSEEK}
              </p>
            )}
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
