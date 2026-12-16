"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, ShieldCheck, Zap } from "lucide-react";
import { checkOnlinePaymentAction, startOnlinePaymentAction } from "@/app/actions/orders";
import type { FormState } from "@/lib/validation";

export function OnlinePayButton({ orderNumber, label }: { orderNumber: string; label: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(startOnlinePaymentAction, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="orderNumber" value={orderNumber} />
      <button
        type="submit"
        disabled={pending}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-neon to-[#cfcfcf] px-5 py-3.5 text-base font-semibold text-ink shadow-[0_0_24px_-8px_rgb(255_255_255/0.45)] transition hover:brightness-110 disabled:opacity-60"
      >
        {pending ? <Loader2 className="size-5 animate-spin" /> : <Zap className="size-5" />}
        {pending ? "Opening secure payment…" : label}
      </button>
      {state.message && !state.ok && <p className="text-sm text-danger" role="alert">{state.message}</p>}
      <p className="flex items-center justify-center gap-1.5 text-xs text-faint">
        <ShieldCheck className="size-3.5" /> Secure checkout by APINepal · confirmed automatically
      </p>
    </form>
  );
}

const POLL_MS = 5000;
const POLL_FOR_MS = 3 * 60 * 1000;

/** Shown after returning from the gateway (or while a payment is open): keeps checking for confirmation. */
export function OnlinePaymentWatcher({ orderNumber, autoStart }: { orderNumber: string; autoStart: boolean }) {
  const router = useRouter();
  const [polling, setPolling] = useState(autoStart);
  const [message, setMessage] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const started = useRef(Date.now());

  function check(manual = false) {
    startCheck(async () => {
      const { status } = await checkOnlinePaymentAction(orderNumber);
      if (status === "paid" || status === "needs_review" || !["pending", "none", "failed", "rate_limited", "unknown"].includes(status)) {
        setPolling(false);
        router.refresh();
        return;
      }
      if (status === "rate_limited") {
        setPolling(false);
        setMessage("Please wait a minute before checking again.");
      } else if (status === "failed") {
        setPolling(false);
        setMessage("The online payment was not completed. You can try again below.");
      } else if (manual) {
        setMessage("No confirmed payment yet. If you have paid, it can take up to a minute.");
      }
    });
  }

  useEffect(() => {
    if (!polling) return;
    const id = setInterval(() => {
      if (Date.now() - started.current > POLL_FOR_MS) {
        setPolling(false);
        setMessage("Still waiting for confirmation. If money left your account, tap “Check again” or contact support with your order number.");
        return;
      }
      check();
    }, POLL_MS);
    check();
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polling]);

  return (
    <div className="rounded-xl border border-neon/30 bg-neon/5 p-4 text-sm" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-medium">
          {polling ? <Loader2 className="size-4 animate-spin text-neon-soft" /> : <ShieldCheck className="size-4 text-neon-soft" />}
          {polling ? "Checking your online payment…" : "Paid online already?"}
        </p>
        <button
          type="button"
          onClick={() => check(true)}
          disabled={checking}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-3 py-1.5 text-xs font-semibold hover:border-neon disabled:opacity-60"
        >
          <RefreshCw className={`size-3.5 ${checking ? "animate-spin" : ""}`} /> Check again
        </button>
      </div>
      {message && <p className="mt-2 text-muted">{message}</p>}
    </div>
  );
}
