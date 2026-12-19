"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Info, Loader2, Minus, Plus, RotateCw, UserCheck, UserX, Zap } from "lucide-react";
import { checkPlayerNameAction, type NameCheckResult } from "@/app/actions/name-check";
import { formatNpr } from "@/lib/money";
import { cn, mediaUrl } from "@/lib/utils";
import { validateFieldValues, type InputFieldDef } from "@/domain/input-fields";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { cart } from "./cart-store";
import { BuyDialog, type BuyMethodOption } from "./buy-dialog";

type Pkg = { id: string; name: string; description: string | null; pricePaisa: number; compareAtPaisa: number | null; stock: number | null; maxPerOrder: number; imageKey?: string | null };
type FieldDef = InputFieldDef & { id: string; placeholder: string | null; helpText: string | null };

/** Same keys the server reads (fulfillment/auto-delivery.ts extractPlayer). */
function playerKeys(values: Record<string, string>) {
  const pick = (keys: string[]) => keys.map((k) => values[k]?.trim()).find((v) => v);
  const raw = pick(["player_id", "user_id", "uid"]) ?? "";
  const m = raw.match(/^(\d{5,15})\s*\((\d{1,6})\)$/);
  const playerId = m ? m[1]! : raw;
  const zoneId = m ? m[2]! : (pick(["zone_id", "server_id", "zone"]) ?? "");
  return { playerId, zoneId };
}

const UNAVAILABLE: NameCheckResult = { ok: false, message: "We couldn't check the name right now. Please double-check your ID." };

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-3 text-base font-semibold sm:mb-4 sm:text-lg">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-neon text-sm font-bold text-ink">{n}</span> {title}
      </h2>
      {children}
    </section>
  );
}

export function OrderForm({
  product,
  packages,
  fields,
  nameCheck = false,
  nameCheckNeedsZone = false,
  instructions = [],
  buy,
}: {
  product: { name: string; slug: string };
  packages: Pkg[];
  fields: FieldDef[];
  nameCheck?: boolean;
  nameCheckNeedsZone?: boolean;
  /** Short tips shown under "Enter your ID" (product instructions, store-wide order instructions). */
  instructions?: string[];
  /** Present on the product page: "Buy now" opens the confirm-and-pay popup for signed-in customers. */
  buy?: { signedIn: boolean; guestCheckout: boolean; methods: BuyMethodOption[]; walletPaisa: number; delivery: string };
}) {
  const router = useRouter();
  const firstAvailable = packages.find((p) => p.stock !== 0);
  const [packageId, setPackageId] = useState(firstAvailable?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [nameResult, setNameResult] = useState<NameCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirm, setConfirm] = useState<{ fields: Record<string, string> } | null>(null);
  const cache = useRef(new Map<string, NameCheckResult>());
  const latest = useRef("");

  // Look the in-game name up by itself once the ID looks complete (after a short pause in typing).
  const { playerId, zoneId } = playerKeys(values);
  const ready = /^\d{5,15}$/.test(playerId) && (!nameCheckNeedsZone || /^\d{1,6}$/.test(zoneId));
  const lookupKey = ready ? `${playerId}|${zoneId}` : "";
  async function runCheck(force = false): Promise<NameCheckResult | null> {
    if (!lookupKey) return null;
    latest.current = lookupKey;
    const cached = cache.current.get(lookupKey);
    if (cached && !force) {
      setNameResult(cached);
      return cached;
    }
    setChecking(true);
    const res = await checkPlayerNameAction(product.slug, values).catch(() => UNAVAILABLE);
    // Remember only real answers (a name, or "no such player"); retry the rest next time.
    if (res.ok || res.wrongId) cache.current.set(lookupKey, res);
    if (latest.current === lookupKey) {
      setNameResult(res);
      setChecking(false);
    }
    return res;
  }
  useEffect(() => {
    if (!nameCheck || !lookupKey) return;
    const t = setTimeout(() => void runCheck(), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nameCheck, lookupKey]);
  const pkg = packages.find((p) => p.id === packageId);
  const maxQty = pkg ? Math.min(pkg.maxPerOrder, pkg.stock ?? Infinity) : 1;
  const idField = fields.find((f) => ["player_id", "user_id", "uid"].includes(f.key)) ?? fields[0];
  const wrongId = nameCheck && !!lookupKey && !checking && !!nameResult && !nameResult.ok && !!nameResult.wrongId;
  const missing = fields.find((f) => f.isRequired && !values[f.key]?.trim());
  const total = pkg ? pkg.pricePaisa * quantity : 0;

  function focusField(key: string) {
    const el = document.getElementById(`f-${key}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  }

  function blockWrongId() {
    const key = idField?.key ?? "";
    setErrors({ [key]: "No player found with this ID. Please check it and try again." });
    focusField(key);
  }

  async function submit() {
    if (!pkg) {
      setErrors({ _package: "Choose a package." });
      return;
    }
    const res = validateFieldValues(fields, values);
    if (!res.ok) {
      setErrors(res.errors);
      focusField(Object.keys(res.errors)[0]!);
      return;
    }
    // A wrong player ID can never be bought: check it first if the name lookup hasn't answered yet.
    if (nameCheck && lookupKey) {
      const check = checking || !nameResult ? await runCheck() : nameResult;
      if (check && !check.ok && check.wrongId) return blockWrongId();
    }
    setErrors({});
    const clean = Object.fromEntries(res.values.map((v) => [v.key, v.value]));
    if (buy) {
      if (!buy.signedIn && !buy.guestCheckout) {
        router.push(`/login?next=${encodeURIComponent(`/products/${product.slug}`)}`);
        return;
      }
      if (buy.signedIn && buy.methods.length > 0) {
        setConfirm({ fields: clean });
        return;
      }
    }
    // Guests (and accounts with no instant method to offer in the popup) finish on the checkout page:
    // only this item, with their name, email and phone. Prices are worked out again on the server.
    if (buy && !buy.signedIn) cart.clear();
    cart.add({ packageId: pkg.id, quantity, fields: clean, productName: product.name, packageName: pkg.name, productSlug: product.slug });
    router.push("/checkout");
  }

  if (!packages.length) return <p className="surface p-6 text-muted">No packages are available right now. Please check back soon.</p>;

  // The main button says what to do next, so nobody has to guess why nothing happens.
  const buyLabel = missing
    ? `Enter ${missing.label}`
    : !pkg
      ? "Choose a package"
      : checking
        ? "Checking ID…"
        : wrongId
          ? `Fix ${idField?.label ?? "your ID"}`
          : buy && !buy.signedIn && !buy.guestCheckout
            ? "Sign in to buy"
            : "Buy now";

  return (
    <form className="space-y-7 sm:space-y-8" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
      {/* Who it is for comes first, then what to buy. */}
      {fields.length > 0 && (
        <Step n={1} title={fields.length === 1 || (nameCheckNeedsZone && fields.length === 2) ? `Enter your ${nameCheckNeedsZone ? "User ID and Zone ID" : fields[0]!.label}` : "Enter your account details"}>
          {instructions.length > 0 && (
            <div className="mb-4 flex gap-2.5 rounded-xl border border-info/25 bg-info/5 p-3 text-xs text-muted sm:text-sm">
              <Info className="mt-0.5 size-4 shrink-0 text-info" />
              <div className="space-y-1">{instructions.map((t) => <p key={t}>{t}</p>)}</div>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((f) => (
              <Field key={f.key} label={f.label} htmlFor={`f-${f.key}`} required={f.isRequired} error={errors[f.key]} hint={f.helpText}>
                {f.type === "SELECT" ? (
                  <Select id={`f-${f.key}`} value={values[f.key] ?? ""} onChange={(e) => { setValues({ ...values, [f.key]: e.target.value }); setNameResult(null); setErrors({}); latest.current = ""; setChecking(false); }} aria-invalid={!!errors[f.key]}>
                    <option value="">Select…</option>
                    {f.options.map((o) => <option key={o}>{o}</option>)}
                  </Select>
                ) : (
                  <Input
                    id={`f-${f.key}`}
                    inputMode={f.type === "NUMBER" ? "numeric" : f.type === "PHONE" ? "tel" : undefined}
                    type={f.type === "EMAIL" ? "email" : "text"}
                    autoComplete="off"
                    placeholder={f.placeholder ?? undefined}
                    maxLength={f.maxLength ?? 200}
                    value={values[f.key] ?? ""}
                    onChange={(e) => { setValues({ ...values, [f.key]: e.target.value }); setNameResult(null); setErrors({}); }}
                    aria-invalid={!!errors[f.key] || (wrongId && f.key === idField?.key)}
                  />
                )}
              </Field>
            ))}
          </div>
          {nameCheck && (
            <div
              aria-live="polite"
              data-testid="name-check"
              className={cn(
                "mt-4 flex items-center gap-3 rounded-xl border p-3 text-sm",
                checking ? "border-line bg-coal-2" : nameResult?.ok && lookupKey ? "border-success/40 bg-success/10" : wrongId ? "border-danger/40 bg-danger/10" : nameResult && lookupKey ? "border-warning/40 bg-warning/10" : "border-dashed border-line bg-coal-2",
              )}
            >
              <span
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-full",
                  checking || !lookupKey || !nameResult ? "bg-coal-3 text-muted" : nameResult.ok ? "bg-success/20 text-success" : wrongId ? "bg-danger/20 text-danger" : "bg-warning/20 text-warning",
                )}
              >
                {checking ? <Loader2 className="size-4 animate-spin" /> : nameResult?.ok && lookupKey ? <UserCheck className="size-4" /> : wrongId ? <UserX className="size-4" /> : nameResult && lookupKey ? <AlertTriangle className="size-4" /> : <UserCheck className="size-4" />}
              </span>
              <p className="min-w-0 flex-1">
                {checking ? (
                  <span className="text-muted">Checking player name…</span>
                ) : nameResult?.ok && lookupKey ? (
                  <>
                    <span className="block text-xs text-muted">In-game name: is this you?</span>
                    <strong className="break-words text-base text-success">{nameResult.playerName}</strong>
                  </>
                ) : wrongId ? (
                  <>
                    <strong className="block text-danger">Wrong ID</strong>
                    <span className="text-danger/90">No player has this ID. Check it in your game profile and type it again.</span>
                  </>
                ) : nameResult && !nameResult.ok && lookupKey ? (
                  <span className="text-warning">{nameResult.message}</span>
                ) : (
                  <span className="text-muted">Type your {nameCheckNeedsZone ? "User ID and Zone ID" : (idField?.label ?? "Player ID")}. We&apos;ll show your in-game name so you know it&apos;s the right account.</span>
                )}
              </p>
              {lookupKey && !checking && nameResult && !nameResult.ok && !wrongId && (
                <Button type="button" variant="ghost" size="sm" onClick={() => void runCheck(true)} aria-label="Check player name again">
                  <RotateCw className="size-4" />
                </Button>
              )}
            </div>
          )}
        </Step>
      )}

      <Step n={fields.length > 0 ? 2 : 1} title="Choose a package">
        <div role="radiogroup" aria-label="Package" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {packages.map((p) => {
            const out = p.stock === 0;
            const active = p.id === packageId;
            return (
              <button
                type="button"
                role="radio"
                aria-checked={active}
                key={p.id}
                data-package-id={p.id}
                disabled={out}
                onClick={() => { setPackageId(p.id); setQuantity(1); setErrors({}); }}
                className={cn(
                  "relative rounded-xl border p-3.5 text-left transition",
                  active ? "border-neon bg-neon/10 shadow-glow-sm" : "border-line bg-coal-2 hover:border-line-strong",
                  out && "cursor-not-allowed opacity-45",
                )}
              >
                {active && <Check className="absolute right-2.5 top-2.5 size-4 text-neon-soft" />}
                <span className={cn(p.imageKey && "flex items-center gap-2")}>
                  {p.imageKey && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={mediaUrl(p.imageKey)!} alt="" width={40} height={40} loading="lazy" className="size-10 shrink-0 rounded-lg object-cover" />
                  )}
                  <span className="block min-w-0">
                    <span className="block pr-5 text-sm font-semibold leading-snug">{p.name}</span>
                    <span className="mt-2 block font-display text-base font-bold">{formatNpr(p.pricePaisa)}</span>
                    {p.compareAtPaisa && p.compareAtPaisa > p.pricePaisa && <span className="text-xs text-faint line-through">{formatNpr(p.compareAtPaisa)}</span>}
                    {out ? (
                      <span className="mt-1 block text-[11px] font-semibold text-danger">Out of stock</span>
                    ) : p.stock !== null && p.stock <= 5 ? (
                      <span className="mt-1 block text-[11px] font-semibold text-warning">Only {p.stock} left</span>
                    ) : null}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {errors._package && <p className="mt-2 text-xs text-danger">{errors._package}</p>}
        {pkg && maxQty > 1 && (
          <div className="mt-3 flex items-center justify-between rounded-xl border border-line bg-coal-2 px-3 py-2 text-sm">
            <span className="text-muted">How many?</span>
            <div className="flex items-center" aria-label="Quantity">
              <button type="button" className="grid size-9 place-items-center text-muted hover:text-fg disabled:opacity-30" onClick={() => setQuantity((q) => Math.max(1, q - 1))} disabled={quantity <= 1} aria-label="Decrease quantity">
                <Minus className="size-4" />
              </button>
              <span className="w-8 text-center font-semibold" aria-live="polite">{quantity}</span>
              <button type="button" className="grid size-9 place-items-center text-muted hover:text-fg disabled:opacity-30" onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))} disabled={quantity >= maxQty} aria-label="Increase quantity">
                <Plus className="size-4" />
              </button>
            </div>
          </div>
        )}
      </Step>

      {/* Phones: a bar fixed to the bottom of the screen, always in reach. Wider screens: an ordinary row. */}
      <div className="h-24 sm:hidden" aria-hidden />
      <section className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-coal/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:static sm:z-auto sm:rounded-[var(--radius-card)] sm:border sm:bg-coal-2 sm:p-5">
        <div className="mx-auto flex max-w-xl items-center gap-3 sm:max-w-none sm:justify-between">
          <div className="min-w-0 flex-1 sm:flex-none">
            <span className="block truncate text-xs text-faint">{pkg ? `${pkg.name}${quantity > 1 ? ` × ${quantity}` : ""}` : "Total"}</span>
            <span className="font-display text-xl font-bold">{pkg ? formatNpr(total) : "—"}</span>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button type="submit" variant={wrongId ? "danger" : "primary"} disabled={!pkg || checking} className="min-w-36" data-testid="buy-now">
              {checking ? <Loader2 className="size-4 animate-spin" /> : wrongId ? <UserX className="size-4" /> : <Zap className="size-4" />} {buyLabel}
            </Button>
          </div>
        </div>
        {buy && !buy.signedIn && (
          <p className="mt-2 text-right text-xs text-faint" data-testid="guest-hint">
            {buy.guestCheckout ? (
              <>No account needed. <a href={`/login?next=${encodeURIComponent(`/products/${product.slug}`)}`} className="font-semibold text-neon-soft hover:text-fg">Sign in</a> to use your wallet and keep your orders.</>
            ) : (
              <span className="hidden sm:inline">Sign in with Google or email. Your contact details come from your account.</span>
            )}
          </p>
        )}
      </section>
      {confirm && pkg && buy && (
        <BuyDialog
          onClose={() => setConfirm(null)}
          item={{ packageId: pkg.id, quantity, fields: confirm.fields }}
          packageName={pkg.name}
          quantity={quantity}
          totalPaisa={total}
          details={fields.filter((f) => confirm.fields[f.key]).map((f) => ({ label: f.label, value: confirm.fields[f.key]! }))}
          playerName={nameResult?.ok && lookupKey ? nameResult.playerName : null}
          nameCheck={nameCheck}
          methods={buy.methods}
          walletPaisa={buy.walletPaisa}
          delivery={buy.delivery}
        />
      )}
    </form>
  );
}
