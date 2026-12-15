"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Minus, Plus, RotateCw, ShoppingCart, UserCheck, UserX, Zap } from "lucide-react";
import { checkPlayerNameAction, type NameCheckResult } from "@/app/actions/name-check";
import { formatNpr } from "@/lib/money";
import { cn } from "@/lib/utils";
import { validateFieldValues, type InputFieldDef } from "@/domain/input-fields";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { cart } from "./cart-store";
import { BuyDialog, type BuyMethodOption } from "./buy-dialog";

type Pkg = { id: string; name: string; description: string | null; pricePaisa: number; compareAtPaisa: number | null; stock: number | null; maxPerOrder: number };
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

export function OrderForm({
  product,
  packages,
  fields,
  nameCheck = false,
  nameCheckNeedsZone = false,
  buy,
}: {
  product: { name: string; slug: string };
  packages: Pkg[];
  fields: FieldDef[];
  nameCheck?: boolean;
  nameCheckNeedsZone?: boolean;
  /** Present on the product page: "Buy now" opens the confirm-and-pay popup for signed-in customers. */
  buy?: { signedIn: boolean; methods: BuyMethodOption[]; walletPaisa: number; delivery: string };
}) {
  const router = useRouter();
  const firstAvailable = packages.find((p) => p.stock !== 0);
  const [packageId, setPackageId] = useState(firstAvailable?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [added, setAdded] = useState(false);
  const [nameResult, setNameResult] = useState<NameCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirm, setConfirm] = useState<{ fields: Record<string, string> } | null>(null);
  const cache = useRef(new Map<string, NameCheckResult>());
  const latest = useRef("");

  // Look the in-game name up by itself once the ID looks complete (after a short pause in typing).
  const { playerId, zoneId } = playerKeys(values);
  const ready = /^\d{5,15}$/.test(playerId) && (!nameCheckNeedsZone || /^\d{1,6}$/.test(zoneId));
  const lookupKey = ready ? `${playerId}|${zoneId}` : "";
  async function runCheck(force = false) {
    if (!lookupKey) return;
    latest.current = lookupKey;
    const cached = cache.current.get(lookupKey);
    if (cached && !force) return setNameResult(cached);
    setChecking(true);
    const res = await checkPlayerNameAction(product.slug, values).catch(() => ({ ok: false as const, message: "Name check is unavailable right now. You can still order." }));
    if (res.ok || !/unavailable|Too many/i.test(res.message)) cache.current.set(lookupKey, res);
    if (latest.current === lookupKey) {
      setNameResult(res);
      setChecking(false);
    }
  }
  useEffect(() => {
    if (!nameCheck || !lookupKey) return;
    const t = setTimeout(() => void runCheck(), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nameCheck, lookupKey]);
  const pkg = packages.find((p) => p.id === packageId);
  const maxQty = pkg ? Math.min(pkg.maxPerOrder, pkg.stock ?? Infinity) : 1;

  function submit(goToCheckout: boolean) {
    if (!pkg) {
      setErrors({ _package: "Choose a package." });
      return;
    }
    const res = validateFieldValues(fields, values);
    if (!res.ok) {
      setErrors(res.errors);
      document.getElementById(`f-${Object.keys(res.errors)[0]}`)?.focus();
      return;
    }
    setErrors({});
    const clean = Object.fromEntries(res.values.map((v) => [v.key, v.value]));
    if (goToCheckout && buy) {
      if (!buy.signedIn) {
        router.push(`/login?next=${encodeURIComponent(`/products/${product.slug}`)}`);
        return;
      }
      if (buy.methods.length > 0) {
        setConfirm({ fields: clean });
        return;
      }
    }
    cart.add({ packageId: pkg.id, quantity, fields: clean, productName: product.name, packageName: pkg.name, productSlug: product.slug });
    if (goToCheckout) router.push("/checkout");
    else {
      setAdded(true);
      setTimeout(() => setAdded(false), 2500);
    }
  }

  if (!packages.length) return <p className="surface p-6 text-muted">No packages are available right now. Please check back soon.</p>;

  return (
    <form className="space-y-8" onSubmit={(e) => { e.preventDefault(); submit(true); }} noValidate>
      <section>
        <h2 className="mb-4 flex items-center gap-3 text-lg font-semibold">
          <span className="grid size-7 place-items-center rounded-lg bg-neon/15 text-sm text-neon-soft">1</span> Select package
        </h2>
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
                disabled={out}
                onClick={() => { setPackageId(p.id); setQuantity(1); }}
                className={cn(
                  "relative rounded-xl border p-3.5 text-left transition",
                  active ? "border-neon bg-neon/10 shadow-glow-sm" : "border-line bg-coal-2 hover:border-line-strong",
                  out && "cursor-not-allowed opacity-45",
                )}
              >
                {active && <Check className="absolute right-2.5 top-2.5 size-4 text-neon-soft" />}
                <span className="block pr-5 text-sm font-semibold leading-snug">{p.name}</span>
                <span className="mt-2 block font-display text-base font-bold">{formatNpr(p.pricePaisa)}</span>
                {p.compareAtPaisa && p.compareAtPaisa > p.pricePaisa && <span className="text-xs text-faint line-through">{formatNpr(p.compareAtPaisa)}</span>}
                {out ? (
                  <span className="mt-1 block text-[11px] font-semibold text-danger">Out of stock</span>
                ) : p.stock !== null && p.stock <= 5 ? (
                  <span className="mt-1 block text-[11px] font-semibold text-warning">Only {p.stock} left</span>
                ) : null}
              </button>
            );
          })}
        </div>
        {errors._package && <p className="mt-2 text-xs text-danger">{errors._package}</p>}
      </section>

      {fields.length > 0 && (
        <section>
          <h2 className="mb-4 flex items-center gap-3 text-lg font-semibold">
            <span className="grid size-7 place-items-center rounded-lg bg-neon/15 text-sm text-neon-soft">2</span> Enter account details
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((f) => (
              <Field key={f.key} label={f.label} htmlFor={`f-${f.key}`} required={f.isRequired} error={errors[f.key]} hint={f.helpText}>
                {f.type === "SELECT" ? (
                  <Select id={`f-${f.key}`} value={values[f.key] ?? ""} onChange={(e) => { setValues({ ...values, [f.key]: e.target.value }); setNameResult(null); latest.current = ""; setChecking(false); }} aria-invalid={!!errors[f.key]}>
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
                    onChange={(e) => { setValues({ ...values, [f.key]: e.target.value }); setNameResult(null); }}
                    aria-invalid={!!errors[f.key]}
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
                checking ? "border-line bg-coal-2" : nameResult?.ok ? "border-success/40 bg-success/10" : nameResult ? "border-warning/40 bg-warning/10" : "border-dashed border-line bg-coal-2",
              )}
            >
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", nameResult?.ok && !checking ? "bg-success/20 text-success" : nameResult && !checking ? "bg-warning/20 text-warning" : "bg-coal-3 text-muted")}>
                {checking ? <Loader2 className="size-4 animate-spin" /> : nameResult?.ok ? <UserCheck className="size-4" /> : nameResult ? <UserX className="size-4" /> : <UserCheck className="size-4" />}
              </span>
              <p className="min-w-0 flex-1">
                {checking ? (
                  <span className="text-muted">Checking player name…</span>
                ) : nameResult?.ok && lookupKey ? (
                  <>
                    <span className="block text-xs text-muted">In-game name</span>
                    <strong className="break-words text-base text-success">{nameResult.playerName}</strong>
                  </>
                ) : nameResult && !nameResult.ok && lookupKey ? (
                  <span className="text-warning">{nameResult.message}</span>
                ) : (
                  <span className="text-muted">Enter your {nameCheckNeedsZone ? "User ID and Zone ID" : "Player ID"} and we&apos;ll show your in-game name, so you can be sure it&apos;s the right account.</span>
                )}
              </p>
              {lookupKey && !checking && nameResult && (
                <Button type="button" variant="ghost" size="sm" onClick={() => void runCheck(true)} aria-label="Check player name again">
                  <RotateCw className="size-4" />
                </Button>
              )}
            </div>
          )}
        </section>
      )}

      <section className="surface sticky bottom-3 z-10 flex flex-col gap-4 p-4 sm:static sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex items-center gap-4">
          <div className="flex items-center rounded-xl border border-line bg-coal-2" aria-label="Quantity">
            <button type="button" className="grid size-10 place-items-center text-muted hover:text-fg disabled:opacity-30" onClick={() => setQuantity((q) => Math.max(1, q - 1))} disabled={quantity <= 1} aria-label="Decrease quantity">
              <Minus className="size-4" />
            </button>
            <span className="w-8 text-center font-semibold" aria-live="polite">{quantity}</span>
            <button type="button" className="grid size-10 place-items-center text-muted hover:text-fg disabled:opacity-30" onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))} disabled={quantity >= maxQty} aria-label="Increase quantity">
              <Plus className="size-4" />
            </button>
          </div>
          <div>
            <span className="block text-xs text-faint">Total</span>
            <span className="font-display text-xl font-bold">{pkg ? formatNpr(pkg.pricePaisa * quantity) : "—"}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button type="button" variant="secondary" onClick={() => submit(false)} disabled={!pkg}>
            {added ? <><Check className="size-4" /> Added</> : <><ShoppingCart className="size-4" /> Add to cart</>}
          </Button>
          <Button type="submit" disabled={!pkg}>
            <Zap className="size-4" /> Buy now
          </Button>
        </div>
      </section>
      <p className="sr-only" aria-live="polite">{added ? "Added to cart" : ""}</p>
      {buy && !buy.signedIn && <p className="-mt-4 text-center text-xs text-faint sm:text-right">Sign in (Google or email) to buy. Your details come from your account.</p>}
      {confirm && pkg && buy && (
        <BuyDialog
          onClose={() => setConfirm(null)}
          item={{ packageId: pkg.id, quantity, fields: confirm.fields }}
          packageName={pkg.name}
          quantity={quantity}
          totalPaisa={pkg.pricePaisa * quantity}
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
