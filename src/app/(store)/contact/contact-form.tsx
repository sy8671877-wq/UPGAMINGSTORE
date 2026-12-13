"use client";
import { useActionState } from "react";
import { contactAction } from "@/app/actions/support";
import { Field, FormMessage, Input, SubmitButton, Textarea } from "@/components/ui/form";
import type { FormState } from "@/lib/validation";

export function ContactForm({ user }: { user: { name: string; email: string; phone: string } | null }) {
  const [state, action] = useActionState<FormState, FormData>(contactAction, {});
  if (state.ok) return <FormMessage state={state} />;
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" htmlFor="name" required error={e.name}><Input id="name" name="name" defaultValue={user?.name} required /></Field>
      <Field label="Email" htmlFor="email" required error={e.email}><Input id="email" name="email" type="email" defaultValue={user?.email} required /></Field>
      <Field label="Phone" htmlFor="phone" error={e.phone}><Input id="phone" name="phone" type="tel" defaultValue={user?.phone} /></Field>
      <Field label="Order number (if any)" htmlFor="orderNumber" error={e.orderNumber}><Input id="orderNumber" name="orderNumber" className="font-mono uppercase" /></Field>
      <Field label="Subject" htmlFor="subject" required error={e.subject} className="sm:col-span-2"><Input id="subject" name="subject" required /></Field>
      <Field label="Message" htmlFor="message" required error={e.message} className="sm:col-span-2"><Textarea id="message" name="message" rows={5} required /></Field>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      <div className="sm:col-span-2 space-y-3">
        <FormMessage state={state} />
        <SubmitButton pendingText="Sending…">Send message</SubmitButton>
      </div>
    </form>
  );
}
