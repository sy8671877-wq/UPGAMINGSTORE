"use client";
import { useActionState, useState } from "react";
import { Star } from "lucide-react";
import { submitReviewAction } from "@/app/actions/reviews";
import { FormMessage, SubmitButton, Textarea } from "@/components/ui/form";
import { cn } from "@/lib/utils";
import type { FormState } from "@/lib/validation";

const LABELS = ["", "Bad", "Not good", "Okay", "Good", "Excellent"];

/** Read-only stars, e.g. 4.5 → four full and one half star. */
export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = Math.max(0, Math.min(1, value - (i - 1)));
        return (
          <span key={i} className="relative inline-block size-[1em]">
            <Star className="absolute inset-0 size-full text-line-strong" strokeWidth={1.5} />
            {fill > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className="size-[1em] fill-amber-400 text-amber-400" strokeWidth={1.5} />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** Shown on a completed order: pick 1–5 stars and optionally write a few words. */
export function ReviewForm({ orderNumber, displayName }: { orderNumber: string; displayName: string }) {
  const [state, action] = useActionState<FormState, FormData>(submitReviewAction, {});
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  if (state.ok) return <FormMessage state={state} />;
  const shown = hover || rating;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="orderNumber" value={orderNumber} />
      <input type="hidden" name="rating" value={rating || ""} />
      <div>
        <div role="radiogroup" aria-label="Your rating" className="flex items-center gap-1" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={rating === i}
              aria-label={`${i} star${i > 1 ? "s" : ""}`}
              onClick={() => setRating(i)}
              onMouseEnter={() => setHover(i)}
              className="rounded-md p-1 transition hover:scale-110"
            >
              <Star className={cn("size-8", i <= shown ? "fill-amber-400 text-amber-400" : "text-line-strong")} strokeWidth={1.5} />
            </button>
          ))}
          <span className="ml-2 text-sm font-semibold text-muted">{LABELS[shown]}</span>
        </div>
      </div>
      <div>
        <label htmlFor="review-comment" className="mb-1.5 block text-sm font-medium">Tell others about it <span className="text-faint">(optional)</span></label>
        <Textarea id="review-comment" name="comment" maxLength={500} placeholder="Fast delivery? Easy to pay?" />
      </div>
      <p className="text-xs text-faint">Shown on the product page as “{displayName}”. Your email, phone and player ID are never shown.</p>
      <FormMessage state={state} />
      <SubmitButton disabled={!rating} pendingText="Sending…">Submit review</SubmitButton>
    </form>
  );
}
