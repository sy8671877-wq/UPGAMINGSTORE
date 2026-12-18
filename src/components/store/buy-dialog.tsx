"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, HelpCircle, Loader2, QrCode, ShieldCheck, Smartphone, TicketPercent, Wallet, X, Zap } from "lucide-react";
import { quoteCartAction } from "@/app/actions/checkout";
import { quickBuyAction, quickBuyStatusAction, type QuickBuyResult } from "@/app/actions/quick-buy";
import { formatNpr } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";

export type BuyMethodOption = { code: string; name: string; kind: "wallet" | "online" | "manual" };
type QrState = Extract<QuickBuyResult, { next: "qr" }>;

const PAID = ["PAID", "PROCESSING", "COMPLETED"];

export function BuyDialog({
  onClose,
  item,
  packageName,
  quantity,
  totalPaisa: listTotalPaisa,
  details,
  playerName,
  nameCheck,
  methods,
  walletPaisa,
  delivery,
}: {
  onClose: () => void;
  item: { packageId: string; quantity: number; fields: Record<string, string> };
  packageName: string;
  quantity: number;
  totalPaisa: number;
  details: { label: string; value: string }[];
  playerName: string | null;
  nameCheck: boolean;
  methods: BuyMethodOption[];
  walletPaisa: number;
  delivery: string;
}) {
  const router = useRouter();
  // Coupon: the discount and the new total always come from the server, never from the browser.
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; discountPaisa: number; totalPaisa: number } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const totalPaisa = coupon?.totalPaisa ?? listTotalPaisa;
  const walletOk = walletPaisa >= totalPaisa;
  const [method, setMethod] = useState(
    () => (walletOk && methods.find((m) => m.kind === "wallet")) || methods.find((m) => m.kind === "online") || methods.find((m) => m.kind !== "wallet") || methods[0],
  );
  const [phase, setPhase] = useState<"confirm" | "placing" | "qr" | "processing">("confirm");
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<QrState | null>(null);
  const key = useRef<string>(crypto.randomUUID());
  const closeRef = useRef<HTMLButtonElement>(null);

  // A different method means a different order: never replay the old one.
  function choose(m: BuyMethodOption) {
    setMethod(m);
    setError(null);
    key.current = crypto.randomUUID();
  }

  async function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponBusy(true);
    setCouponError(null);
    const q = await quoteCartAction({ items: [item], couponCode: code }).catch(() => ({ error: "Connection problem. Please try again." }));
    setCouponBusy(false);
    if ("error" in q) return setCouponError(q.error);
    if (!q.coupon) return setCouponError(q.couponError ?? "This coupon can't be used.");
    setCoupon({ code: q.coupon.code, discountPaisa: q.discountPaisa, totalPaisa: q.totalPaisa });
    key.current = crypto.randomUUID(); // a different total means a different order
  }
  function removeCoupon() {
    setCoupon(null);
    setCouponInput("");
    setCouponError(null);
    key.current = crypto.randomUUID();
  }

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function close() {
    if (phase === "placing" || phase === "processing") return;
    // Once the order exists, closing takes the customer to it so they can pay later.
    if (qr) router.push(`/orders/${qr.orderNumber}`);
    else onClose();
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function delivered(orderNumber: string) {
    setPhase("processing");
    setTimeout(() => router.push(`/orders/${orderNumber}`), 1800);
  }

  async function pay() {
    if (!method) return;
    setPhase("placing");
    setError(null);
    const res = await quickBuyAction({ idempotencyKey: key.current, paymentMethod: method.code, item, couponCode: coupon?.code }).catch(() => ({ ok: false as const, message: "Connection problem. Please try again." }));
    if (!res.ok) {
      if ("needLogin" in res && res.needLogin) return router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      setError(res.message);
      setPhase("confirm");
      return;
    }
    if (res.next === "paid") return delivered(res.orderNumber);
    if (res.next === "qr") {
      if (!res.qrPng && res.checkoutUrl) {
        window.location.href = res.checkoutUrl; // no QR came back: use the gateway's own page
        return;
      }
      setQr(res);
      setPhase("qr");
      return;
    }
    router.push(`/orders/${res.orderNumber}${res.message ? "" : "?placed=1"}`);
  }

  // While the QR is shown, watch for the payment (webhook + background sync update the order).
  useEffect(() => {
    if (phase !== "qr" || !qr) return;
    let n = 0;
    let stop = false;
    const t = setInterval(async () => {
      n += 1;
      const { status } = await quickBuyStatusAction(qr.orderNumber, n % 4 === 0).catch(() => ({ status: "" }));
      if (stop) return;
      if (PAID.includes(status)) {
        stop = true;
        clearInterval(t);
        delivered(qr.orderNumber);
      } else if (status && status !== "PENDING_PAYMENT" && status !== "unknown") {
        stop = true;
        clearInterval(t);
        router.push(`/orders/${qr.orderNumber}`);
      }
    }, 3000);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, qr]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center" onClick={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-labelledby="buy-title" className="surface relative max-h-[92dvh] w-full max-w-md overflow-y-auto p-5 shadow-glow sm:p-6">
        {phase !== "processing" && phase !== "placing" && (
          <button ref={closeRef} type="button" onClick={close} className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-coal-3 text-muted hover:text-fg" aria-label="Close">
            <X className="size-4" />
          </button>
        )}

        {(phase === "confirm" || phase === "placing") && (
          <>
            <HelpCircle className="mx-auto size-12 text-muted" strokeWidth={1.5} />
            <h2 id="buy-title" className="mt-3 text-center text-xl font-bold">Confirm your order</h2>
            <dl className="mt-5 space-y-3 rounded-xl border border-line bg-coal-2 p-4 text-sm">
              {nameCheck && (
                <Row label="Player name">
                  {playerName ? (
                    <span className="font-semibold tracking-wide text-success">{playerName}</span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-warning"><AlertTriangle className="size-4" /> Not checked</span>
                  )}
                </Row>
              )}
              {details.map((d) => (
                <Row key={d.label} label={d.label}><span className="break-all font-semibold">{d.value}</span></Row>
              ))}
              <Row label="Item package"><span className="font-semibold">{packageName}{quantity > 1 ? ` × ${quantity}` : ""}</span></Row>
              <Row label="Delivery"><span className="font-semibold">{delivery}</span></Row>
              {coupon && (
                <Row label={`Coupon ${coupon.code}`}><span className="font-semibold text-success" data-testid="coupon-discount">− {formatNpr(coupon.discountPaisa)}</span></Row>
              )}
              <div className="border-t border-line pt-3">
                <Row label="Total payable"><span className="font-display text-xl font-bold text-neon-soft">{formatNpr(totalPaisa)}</span></Row>
              </div>
            </dl>

            <div className="mt-4">
              <label htmlFor="buy-coupon" className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"><TicketPercent className="size-4 text-neon-soft" /> Coupon code</label>
              <div className="flex gap-2">
                <Input
                  id="buy-coupon"
                  value={coupon ? coupon.code : couponInput}
                  onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setCouponError(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void applyCoupon(); } }}
                  placeholder="Have a code? Enter it"
                  maxLength={40}
                  readOnly={!!coupon}
                  disabled={phase === "placing"}
                  className="font-mono uppercase"
                />
                {coupon ? (
                  <Button type="button" variant="secondary" onClick={removeCoupon} disabled={phase === "placing"}>Remove</Button>
                ) : (
                  <Button type="button" variant="secondary" onClick={() => void applyCoupon()} disabled={!couponInput.trim() || couponBusy || phase === "placing"}>
                    {couponBusy ? <Loader2 className="size-4 animate-spin" /> : "Apply"}
                  </Button>
                )}
              </div>
              {couponError && <p role="alert" className="mt-1.5 text-xs text-danger">{couponError}</p>}
              {coupon && <p className="mt-1.5 text-xs text-success">Coupon {coupon.code} applied. You save {formatNpr(coupon.discountPaisa)}.</p>}
            </div>

            <p className="mb-2 mt-5 text-sm font-semibold">Payment method</p>
            <div role="radiogroup" aria-label="Payment method" className="space-y-2">
              {methods.map((m) => {
                const short = m.kind === "wallet" && !walletOk;
                const active = method?.code === m.code;
                return (
                  <button
                    key={m.code}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={short || phase === "placing"}
                    onClick={() => choose(m)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border p-3 text-left text-sm transition",
                      active ? "border-neon bg-neon/10" : "border-line bg-coal-2 hover:border-line-strong",
                      short && "cursor-not-allowed opacity-50",
                    )}
                  >
                    {m.kind === "wallet" ? <Wallet className="size-5 text-neon-soft" /> : <QrCode className="size-5 text-neon-soft" />}
                    <span className="flex-1">
                      <span className="block font-semibold">{m.name}</span>
                      {m.kind === "wallet" && (
                        <span className="text-xs text-muted">
                          Balance {formatNpr(walletPaisa)}
                          {short && <> · <Link href="/account/wallet" className="text-neon-soft underline">add money</Link></>}
                        </span>
                      )}
                      {m.kind === "online" && <span className="text-xs text-muted">Fonepay QR, eSewa, Khalti or mobile banking</span>}
                      {m.kind === "manual" && <span className="text-xs text-muted">Scan our QR, then upload the payment screenshot</span>}
                    </span>
                    <span className={cn("size-4 rounded-full border-2", active ? "border-neon bg-neon" : "border-line-strong")} />
                  </button>
                );
              })}
            </div>

            {error && <p role="alert" className="mt-4 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</p>}

            <div className="mt-5 grid grid-cols-[1.4fr_1fr] gap-2">
              <Button type="button" size="lg" onClick={() => void pay()} disabled={!method || phase === "placing"}>
                {phase === "placing" ? <><Loader2 className="size-4 animate-spin" /> Please wait…</> : method?.kind === "wallet" ? <><Zap className="size-4" /> Pay {formatNpr(totalPaisa)}</> : <>Pay Now →</>}
              </Button>
              <Button type="button" size="lg" variant="secondary" onClick={close} disabled={phase === "placing"}>Review</Button>
            </div>
            <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs text-faint">
              <ShieldCheck className="size-3.5" /> Check your player details before paying.
            </p>
            <p className="mt-1 text-center text-[11px] text-faint">
              By paying you accept our <Link href="/terms" className="underline">terms</Link> and <Link href="/refund-policy" className="underline">refund policy</Link>.
            </p>
          </>
        )}

        {phase === "qr" && qr && (
          <div className="text-center">
            <h2 id="buy-title" className="pr-8 text-lg font-bold">Scan to pay {formatNpr(totalPaisa)}</h2>
            <p className="mt-1 text-xs text-muted">Order {qr.orderNumber} · QR valid for 30 minutes</p>
            {qr.qrPng && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr.qrPng} alt={`Payment QR for ${formatNpr(totalPaisa)}`} className="mx-auto mt-4 aspect-square w-56 rounded-xl bg-white p-2" />
            )}
            <p className="mt-3 text-sm text-muted">Scan with any Nepali bank or wallet app (Fonepay).</p>

            <p className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-line bg-coal-2 p-3 text-sm" aria-live="polite">
              <Loader2 className="size-4 animate-spin text-neon-soft" /> Waiting for your payment…
            </p>

            {qr.bankApps.length > 0 && (
              <div className="mt-5 text-left">
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><Smartphone className="size-4 text-neon-soft" /> Paying on this phone? Open your bank app</p>
                <div className="grid grid-cols-2 gap-2">
                  {qr.bankApps.map((a) => (
                    <a key={a.id} href={a.openUrl} className="flex items-center gap-2 rounded-xl border border-line bg-coal-2 p-2 text-xs font-semibold hover:border-neon/50">
                      {a.logoUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={a.logoUrl} alt="" className="size-7 shrink-0 rounded-md bg-white object-contain" />
                      )}
                      <span className="line-clamp-2">{a.name}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-col gap-2 text-sm">
              {qr.checkoutUrl && (
                <a href={qr.checkoutUrl} className="inline-flex items-center justify-center gap-1.5 font-semibold text-neon-soft hover:text-fg">
                  Pay with eSewa or Khalti instead <ExternalLink className="size-3.5" />
                </a>
              )}
              <button type="button" onClick={close} className="text-faint hover:text-fg">I&apos;ll pay later</button>
            </div>
          </div>
        )}

        {phase === "processing" && (
          <div className="py-6 text-center" aria-live="polite">
            <CheckCircle2 className="animate-pop-in mx-auto size-16 text-success" />
            <h2 id="buy-title" className="mt-4 text-xl font-bold">Payment received!</h2>
            <p className="mt-2 flex items-center justify-center gap-2 text-sm text-muted">
              <Loader2 className="size-4 animate-spin" /> Processing your top-up…
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}
