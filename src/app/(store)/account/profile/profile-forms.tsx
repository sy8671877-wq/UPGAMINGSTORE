"use client";
import { useActionState } from "react";
import { changePasswordAction, updateProfileAction } from "@/app/actions/auth";
import { Field, FormMessage, Input, SubmitButton } from "@/components/ui/form";
import { Card } from "@/components/ui/misc";
import type { FormState } from "@/lib/validation";

export function ProfileForms({ user }: { user: { name: string; email: string; phone: string } }) {
  const [p, profileAction] = useActionState<FormState, FormData>(updateProfileAction, {});
  const [pw, passwordAction] = useActionState<FormState, FormData>(changePasswordAction, {});
  return (
    <div className="space-y-6">
      <Card>
        <h2 className="mb-5 text-lg font-semibold">Profile</h2>
        <form action={profileAction} className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="name" error={p.errors?.name}><Input id="name" name="name" defaultValue={user.name} required /></Field>
          <Field label="Phone" htmlFor="phone" error={p.errors?.phone}><Input id="phone" name="phone" type="tel" defaultValue={user.phone} required /></Field>
          <Field label="Email" htmlFor="email" hint="Contact support to change your email." className="sm:col-span-2"><Input id="email" value={user.email} disabled readOnly /></Field>
          <div className="space-y-3 sm:col-span-2"><FormMessage state={p} /><SubmitButton>Save profile</SubmitButton></div>
        </form>
      </Card>
      <Card>
        <h2 className="mb-5 text-lg font-semibold">Change password</h2>
        <form action={passwordAction} className="grid gap-4 sm:grid-cols-2">
          <Field label="Current password" htmlFor="currentPassword" className="sm:col-span-2"><Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required /></Field>
          <Field label="New password" htmlFor="newPassword" error={pw.errors?.newPassword}><Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" required /></Field>
          <Field label="Confirm new password" htmlFor="confirmPassword" error={pw.errors?.confirmPassword}><Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required /></Field>
          <div className="space-y-3 sm:col-span-2"><FormMessage state={pw} /><SubmitButton>Update password</SubmitButton></div>
        </form>
      </Card>
    </div>
  );
}
