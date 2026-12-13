import type { ReactNode } from "react";
import { LogoMark } from "./logo";

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative overflow-hidden py-12 sm:py-20">
      <div className="absolute left-1/2 top-0 size-[30rem] -translate-x-1/2 rounded-full bg-neon/15 blur-[120px]" aria-hidden />
      <div className="container-x relative max-w-md">
        <div className="surface p-6 shadow-glow sm:p-8">
          <LogoMark className="mx-auto size-12" />
          <h1 className="mt-5 text-center text-2xl font-bold">{title}</h1>
          {subtitle && <p className="mt-2 text-center text-sm text-muted">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
        {footer && <div className="mt-6 text-center text-sm text-muted">{footer}</div>}
      </div>
    </div>
  );
}
