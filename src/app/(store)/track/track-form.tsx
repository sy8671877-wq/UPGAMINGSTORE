"use client";
import { useActionState } from "react";
import { trackOrderAction } from "@/app/actions/orders";
import { Field, FormMessage, Input, SubmitButton } from "@/components/ui/form";
import type { FormState } from "@/lib/validation";

export function TrackForm({ defaultOrder }: { defaultOrder: string }) {
  const [state, action] = useActionState<FormState, FormData>(trackOrderAction, {});
  return (
    <form action={action} className="space-y-4">
      <Field label="Order number" htmlFor="orderNumber" required error={state.errors?.orderNumber}>
        <Input id="orderNumber" name="orderNumber" defaultValue={defaultOrder} placeholder="UPG-261213-XXXXXX" className="font-mono uppercase" autoComplete="off" required />
      </Field>
      <Field label="Email or phone number" htmlFor="contact" required error={state.errors?.contact}>
        <Input id="contact" name="contact" placeholder="you@example.com or 98XXXXXXXX" required />
      </Field>
      <FormMessage state={state} />
      <SubmitButton className="w-full" size="lg" pendingText="Searching…">Track order</SubmitButton>
    </form>
  );
}
