"use client";
import { useActionState, useState } from "react";
import { ImageUp } from "lucide-react";
import { submitPaymentAction } from "@/app/actions/orders";
import { Field, FormMessage, Input, SubmitButton } from "@/components/ui/form";
import type { FormState } from "@/lib/validation";

export function PaymentForm({ orderNumber }: { orderNumber: string }) {
  const [state, action] = useActionState<FormState, FormData>(submitPaymentAction, {});
  const [preview, setPreview] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setFileError(null);
    if (preview) URL.revokeObjectURL(preview);
    if (!f) return setPreview(null);
    if (f.size > 5 * 1024 * 1024) {
      setFileError("Image must be 5 MB or smaller.");
      e.target.value = "";
      return setPreview(null);
    }
    setPreview(URL.createObjectURL(f));
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="orderNumber" value={orderNumber} />
      <Field label="Payment screenshot" htmlFor="screenshot" required error={fileError ?? state.errors?.screenshot} hint="JPG, PNG or WEBP up to 5 MB. Make sure the amount, date and transaction ID are visible.">
        <label htmlFor="screenshot" className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong bg-coal-2 p-5 text-center transition hover:border-neon">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Selected payment screenshot" className="max-h-56 rounded-lg" />
          ) : (
            <>
              <ImageUp className="size-7 text-neon-soft" />
              <span className="text-sm font-semibold">Tap to upload screenshot</span>
            </>
          )}
        </label>
        <input id="screenshot" name="screenshot" type="file" accept="image/jpeg,image/png,image/webp,image/heic" required className="sr-only" onChange={onFile} />
      </Field>
      <Field label="Transaction ID / reference" htmlFor="transactionReference" required error={state.errors?.transactionReference} hint="Shown in your banking app after a successful payment.">
        <Input id="transactionReference" name="transactionReference" autoComplete="off" maxLength={80} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Paid from (name)" htmlFor="payerName" error={state.errors?.payerName}>
          <Input id="payerName" name="payerName" maxLength={80} />
        </Field>
        <Field label="Paid from (phone)" htmlFor="payerPhone" error={state.errors?.payerPhone}>
          <Input id="payerPhone" name="payerPhone" type="tel" maxLength={20} />
        </Field>
      </div>
      <FormMessage state={state} />
      <SubmitButton size="lg" className="w-full" pendingText="Uploading…">Submit payment proof</SubmitButton>
    </form>
  );
}
