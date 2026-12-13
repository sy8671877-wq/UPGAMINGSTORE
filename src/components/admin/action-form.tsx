"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { FormMessage, SubmitButton } from "@/components/ui/form";
import type { FormState } from "@/lib/validation";
import { cn } from "@/lib/utils";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

/** Generic admin form: server-rendered fields as children, server action handles validation & auth. */
export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  pendingText = "Saving…",
  variant = "primary",
  confirm,
  resetOnSuccess,
  className,
  inline,
  hideMessageOnSuccess,
}: {
  action: Action;
  children?: ReactNode;
  submitLabel?: ReactNode;
  pendingText?: string;
  variant?: "primary" | "secondary" | "danger" | "success" | "ghost";
  confirm?: string;
  resetOnSuccess?: boolean;
  className?: string;
  inline?: boolean;
  hideMessageOnSuccess?: boolean;
}) {
  const [state, formAction] = useActionState<FormState, FormData>(action, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={ref}
      action={formAction}
      className={cn(inline ? "flex flex-wrap items-end gap-2" : "space-y-4", className)}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      {!inline && !(hideMessageOnSuccess && state.ok) && <FormMessage state={state} />}
      <SubmitButton variant={variant} size={inline ? "sm" : "md"} pendingText={pendingText}>
        {submitLabel}
      </SubmitButton>
      {inline && state.message && !(hideMessageOnSuccess && state.ok) && (
        <span className={cn("basis-full text-xs", state.ok ? "text-success" : "text-danger")}>{state.message}</span>
      )}
    </form>
  );
}
