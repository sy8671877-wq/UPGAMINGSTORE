"use client";
import Link from "next/link";
import { useActionState, useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { forgotPasswordAction, loginAction, registerAction, resetPasswordAction } from "@/app/actions/auth";
import { Field, FormMessage, Input, SubmitButton } from "@/components/ui/form";
import type { FormState } from "@/lib/validation";

/** A password box with a "show" button, so nobody has to type it twice to be sure. */
function PasswordInput(props: ComponentProps<typeof Input>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? "text" : "password"} className="pr-12" />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-fg"
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const [state, action] = useActionState<FormState, FormData>(loginAction, {});
  return (
    <form action={action} className="space-y-4">
      {notice && <FormMessage state={{ ok: true, message: notice }} />}
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Email" htmlFor="email" error={state.errors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label={<span className="flex justify-between">Password <Link href="/forgot-password" className="text-xs font-normal text-neon-soft hover:text-fg">Forgot password?</Link></span>} htmlFor="password" error={state.errors?.password}>
        <PasswordInput id="password" name="password" autoComplete="current-password" required />
      </Field>
      <FormMessage state={state} />
      <SubmitButton className="w-full" size="lg" pendingText="Signing in…">Sign in</SubmitButton>
    </form>
  );
}

export function RegisterForm({ next }: { next?: string }) {
  const [state, action] = useActionState<FormState, FormData>(registerAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Full name" htmlFor="name" error={e.name} required><Input id="name" name="name" autoComplete="name" required /></Field>
      <Field label="Email" htmlFor="email" error={e.email} required><Input id="email" name="email" type="email" autoComplete="email" required /></Field>
      <Field label="Phone number" htmlFor="phone" error={e.phone} required hint="Your mobile number, e.g. 98XXXXXXXX"><Input id="phone" name="phone" type="tel" autoComplete="tel" required /></Field>
      <Field label="Password" htmlFor="password" error={e.password} required hint="At least 10 letters and numbers, e.g. gamer2026np. Tap the eye to see what you typed."><PasswordInput id="password" name="password" autoComplete="new-password" required /></Field>
      <FormMessage state={state} />
      <SubmitButton className="w-full" size="lg" pendingText="Creating account…">Create account</SubmitButton>
      <p className="text-center text-xs text-faint">By registering you agree to our <Link href="/terms" className="underline">Terms</Link> and <Link href="/privacy" className="underline">Privacy Policy</Link>.</p>
    </form>
  );
}

export function ForgotForm() {
  const [state, action] = useActionState<FormState, FormData>(forgotPasswordAction, {});
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className="space-y-4">
      <Field label="Email" htmlFor="email" error={state.errors?.email}><Input id="email" name="email" type="email" autoComplete="email" required /></Field>
      <FormMessage state={state} />
      <SubmitButton className="w-full" size="lg" pendingText="Sending…">Send reset link</SubmitButton>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action] = useActionState<FormState, FormData>(resetPasswordAction, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <Field label="New password" htmlFor="password" error={state.errors?.password} hint="At least 10 characters, with letters and numbers."><Input id="password" name="password" type="password" autoComplete="new-password" required /></Field>
      <Field label="Confirm password" htmlFor="confirmPassword" error={state.errors?.confirmPassword}><Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required /></Field>
      <FormMessage state={state} />
      <SubmitButton className="w-full" size="lg" pendingText="Saving…">Set new password</SubmitButton>
    </form>
  );
}
