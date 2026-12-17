import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireAdminPage } from "@/server/auth/guards";
import { PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/db";
import { ActionForm } from "@/components/admin/action-form";
import { Check, F, PageHeader, Panel, Sel, Table } from "@/components/admin/ui";
import { ProductForm } from "@/components/admin/product-form";
import { adjustStockAction, deleteFieldAction, deletePackageAction, deleteProductAction, saveFieldAction, savePackageAction } from "@/app/actions/admin/catalog";
import { saveProductDeliveryAction } from "@/app/actions/admin/delivery";
import { NAME_CHECK_OPTIONS } from "@/server/fulfillment/botuwa";
import { getSupplier, SUPPLIERS } from "@/server/fulfillment/suppliers";
import { Badge } from "@/components/ui/misc";
import { formatNpr, paisaToNprString } from "@/lib/money";
import { formatDateTime, mediaUrl } from "@/lib/utils";

export const metadata = { title: "Edit product" };

const FIELD_TYPES: [string, string][] = [["TEXT", "Text"], ["NUMBER", "Digits only"], ["EMAIL", "Email"], ["PHONE", "Phone"], ["SELECT", "Dropdown"]];

export default async function EditProduct({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  await requireAdminPage(PERMISSIONS.PRODUCTS_MANAGE);
  const { id } = await params;
  const { created } = await searchParams;
  const [product, categories] = await Promise.all([
    db.product.findUnique({
      where: { id },
      include: {
        packages: { orderBy: [{ sortOrder: "asc" }, { pricePaisa: "asc" }], include: { _count: { select: { orderItems: true } } } },
        inputFields: { orderBy: { sortOrder: "asc" } },
        _count: { select: { orderItems: true } },
      },
    }),
    db.category.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  if (!product) notFound();
  const moves = await db.inventoryMovement.findMany({
    where: { packageId: { in: product.packages.map((p) => p.id) } },
    orderBy: { createdAt: "desc" },
    take: 15,
    include: { package: { select: { name: true } }, actor: { select: { name: true } } },
  });

  return (
    <div className="space-y-6">
      <Link href="/admin/products" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" /> Products</Link>
      <PageHeader
        title={product.name}
        description={<>Status: <Badge tone={product.status === "ACTIVE" ? "success" : "warning"}>{product.status}</Badge> · {product._count.orderItems} order lines</>}
        actions={product.status === "ACTIVE" ? <Link href={`/products/${product.slug}`} target="_blank" className="flex items-center gap-1 text-sm text-neon-soft">View in store <ExternalLink className="size-3.5" /></Link> : undefined}
      />
      {created && <p className="rounded-xl border border-success/30 bg-success/10 p-3 text-sm text-success">Product created. Now add its packages and input fields, then set status to Active.</p>}

      <Panel title="Product details"><ProductForm product={product} categories={categories} /></Panel>

      <Panel title="Delivery">
        {(() => {
          const auto = product.fulfillmentMode === "AUTOMATIC";
          const used = [...new Set(product.packages.filter((pk) => pk.isActive).map((pk) => pk.supplierProvider))].map((id) => getSupplier(id)).filter((x) => !!x);
          const notReady = auto ? used.filter((x) => !x.configured()) : [];
          const keys = product.inputFields.map((f) => f.key);
          const playerKey = ["player_id", "user_id", "uid"].find((k) => keys.includes(k)) ?? keys[0];
          const zoneKey = ["zone_id", "server_id", "zone"].find((k) => keys.includes(k));
          return (
            <div className="space-y-4">
              <p className="text-sm text-muted">
                <strong>Automatic</strong>: when an order is paid, each package is topped up through the <strong>API chosen on that package</strong> (Botuwa or Karauti) below, and the order is completed by itself.
                Every package needs its API and that API&apos;s <strong>product code</strong> in “Supplier product code” (Botuwa e.g. <code>UPFF25</code>, Karauti e.g. <code>UNIFF25</code>) — see <Link className="text-neon-soft" href="/admin/delivery">Auto delivery</Link> for the lists.
                Failed top-ups come back to you with the reason.
              </p>
              {notReady.map((x) => (
                <p key={x.id} className="text-sm text-warning">{x.label} is not set up on the server yet ({x.envNames} in .env). Its packages stay with staff until it is.</p>
              ))}
              {auto && (
                <p className="text-xs text-faint">
                  Sends player ID from field <code>{playerKey ?? "—"}</code>{zoneKey ? <> and zone ID from <code>{zoneKey}</code></> : null}.
                </p>
              )}
              <ActionForm action={saveProductDeliveryAction} submitLabel="Save delivery settings">
                <input type="hidden" name="productId" value={product.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Sel
                    label="Delivery"
                    name="mode"
                    defaultValue={auto ? "automatic" : "manual"}
                    options={[["manual", "Manual (staff deliver)"], ["automatic", "Automatic (API chosen on each package)"]]}
                  />
                  <Sel label="Show player name before payment" name="nameCheck" defaultValue={product.nameCheck ?? ""} options={NAME_CHECK_OPTIONS} />
                </div>
              </ActionForm>
            </div>
          );
        })()}
      </Panel>

      <Panel title="Packages, prices & stock">
        <p className="mb-4 text-xs text-muted">Purchase cost is admin-only and is used for profit reports. Leave “Track stock” off for top-ups with unlimited supply.</p>
        <div className="space-y-3">
          {product.packages.map((p) => (
            <details key={p.id} className="rounded-xl border border-line bg-coal-2">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 p-4 text-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.imageKey && <img src={mediaUrl(p.imageKey)!} alt="" className="size-8 rounded-md object-cover" />}
                <span className="min-w-40 font-semibold">{p.name}</span>
                <span>{formatNpr(p.pricePaisa)}</span>
                <span className="text-faint">cost {formatNpr(p.costPaisa)}</span>
                {p.resellerPricePaisa !== null && <span className="text-neon-soft">reseller {formatNpr(p.resellerPricePaisa)}</span>}
                {p.supplierProvider &&
                  (product.fulfillmentMode === "AUTOMATIC" ? (
                    <Badge tone="info">via {getSupplier(p.supplierProvider)?.label ?? p.supplierProvider}</Badge>
                  ) : (
                    <Badge tone="warning">{getSupplier(p.supplierProvider)?.label ?? p.supplierProvider} chosen, but Delivery above is Manual — not sent automatically</Badge>
                  ))}
                {!p.supplierProvider && product.fulfillmentMode === "AUTOMATIC" && p.isActive && <Badge tone="warning">no API chosen</Badge>}
                <span className="text-faint">margin {formatNpr(p.pricePaisa - p.costPaisa)}</span>
                {/* Untracked stock (unlimited top-ups) shows nothing; a counted stock shows how many are left. */}
                {p.stock !== null && <Badge tone={p.stock <= 3 ? "warning" : "neutral"}>{p.stock} in stock</Badge>}
                {!p.isActive && <Badge>hidden</Badge>}
              </summary>
              <div className="grid gap-6 border-t border-line p-4 lg:grid-cols-[1.4fr_1fr]">
                <ActionForm action={savePackageAction} submitLabel="Save package">
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="productId" value={product.id} />
                  <PackageFields p={p} />
                </ActionForm>
                <div className="space-y-6">
                  {p.stock !== null && (
                    <div>
                      <h4 className="mb-2 text-sm font-semibold">Adjust stock (current: {p.stock})</h4>
                      <ActionForm action={adjustStockAction} submitLabel="Apply" resetOnSuccess>
                        <input type="hidden" name="packageId" value={p.id} />
                        <div className="grid grid-cols-2 gap-3"><F label="Change (+/−)" name="change" type="number" placeholder="e.g. 10 or -2" required /><F label="Note" name="note" placeholder="Restocked codes" /></div>
                      </ActionForm>
                    </div>
                  )}
                  {p._count.orderItems === 0 && (
                    <ActionForm action={deletePackageAction} submitLabel="Delete package" variant="danger" confirm={`Delete package "${p.name}"?`}>
                      <input type="hidden" name="id" value={p.id} />
                    </ActionForm>
                  )}
                </div>
              </div>
            </details>
          ))}
        </div>
        <div className="mt-6 rounded-xl border border-dashed border-line-strong p-4">
          <h3 className="mb-3 text-sm font-semibold">Add a package</h3>
          <ActionForm action={savePackageAction} submitLabel="Add package" resetOnSuccess>
            <input type="hidden" name="productId" value={product.id} />
            <PackageFields />
          </ActionForm>
        </div>
      </Panel>

      <Panel title="Customer input fields">
        <p className="mb-4 text-xs text-muted">What the customer must enter to receive this product (Player ID, Server ID, Zone ID, username…). Validated on the server for every order.</p>
        <div className="space-y-3">
          {product.inputFields.map((f) => (
            <details key={f.id} className="rounded-xl border border-line bg-coal-2">
              <summary className="flex cursor-pointer flex-wrap items-center gap-3 p-4 text-sm">
                <span className="font-semibold">{f.label}</span>
                <code className="text-xs text-faint">{f.key}</code>
                <Badge>{f.type}</Badge>
                {f.isRequired ? <Badge tone="neon">required</Badge> : <Badge>optional</Badge>}
                {f.pattern && <code className="text-xs text-faint">/{f.pattern}/</code>}
              </summary>
              <div className="border-t border-line p-4">
                <ActionForm action={saveFieldAction} submitLabel="Save field">
                  <input type="hidden" name="id" value={f.id} />
                  <input type="hidden" name="productId" value={product.id} />
                  <FieldFields f={f} />
                </ActionForm>
                <div className="mt-3">
                  <ActionForm action={deleteFieldAction} submitLabel="Remove field" variant="danger" confirm={`Remove "${f.label}"?`}><input type="hidden" name="id" value={f.id} /></ActionForm>
                </div>
              </div>
            </details>
          ))}
          {product.inputFields.length === 0 && <p className="text-sm text-muted">No input fields — customers won&apos;t be asked for any game details.</p>}
        </div>
        <div className="mt-6 rounded-xl border border-dashed border-line-strong p-4">
          <h3 className="mb-3 text-sm font-semibold">Add a field</h3>
          <ActionForm action={saveFieldAction} submitLabel="Add field" resetOnSuccess>
            <input type="hidden" name="productId" value={product.id} />
            <FieldFields />
          </ActionForm>
        </div>
      </Panel>

      {moves.length > 0 && (
        <Panel title="Inventory history">
          <Table className="border-0 bg-transparent">
            <thead><tr><th>When</th><th>Package</th><th>Change</th><th>After</th><th>Reason</th><th>By</th></tr></thead>
            <tbody>
              {moves.map((m) => (
                <tr key={m.id}>
                  <td className="text-xs text-faint">{formatDateTime(m.createdAt)}</td>
                  <td>{m.package.name}</td>
                  <td className={m.change > 0 ? "text-success" : "text-danger"}>{m.change > 0 ? `+${m.change}` : m.change}</td>
                  <td>{m.stockAfter ?? "—"}</td>
                  <td className="text-xs">{m.reason.replace(/_/g, " ").toLowerCase()}{m.note && ` · ${m.note}`}</td>
                  <td className="text-xs">{m.actor?.name ?? "System"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}

      <Panel title="Danger zone" className="border-danger/30">
        {product._count.orderItems > 0 ? (
          <p className="text-sm text-muted">This product has orders and can&apos;t be deleted. Set its status to <strong>Disabled</strong> to hide it.</p>
        ) : (
          <ActionForm action={deleteProductAction} submitLabel="Delete product permanently" variant="danger" confirm={`Delete "${product.name}" and all its packages?`}>
            <input type="hidden" name="id" value={product.id} />
          </ActionForm>
        )}
      </Panel>
    </div>
  );
}

function PackageFields({ p }: { p?: { name: string; description: string | null; pricePaisa: number; compareAtPaisa: number | null; costPaisa: number; resellerPricePaisa: number | null; stock: number | null; isActive: boolean; sortOrder: number; maxPerOrder: number; supplierProductCode: string | null; supplierProvider: string | null; imageKey: string | null } }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <F label="Package name" name="name" defaultValue={p?.name} required placeholder="e.g. 520 Diamonds" className="sm:col-span-2 xl:col-span-3" />
      <F label="Selling price (NPR)" name="price" defaultValue={p ? paisaToNprString(p.pricePaisa) : ""} required placeholder="699" />
      <F label="Compare-at price (NPR)" name="compareAt" defaultValue={p?.compareAtPaisa ? paisaToNprString(p.compareAtPaisa) : ""} hint="Optional 'was' price" />
      <F label="Purchase cost (NPR) — admin only" name="cost" defaultValue={p ? paisaToNprString(p.costPaisa) : ""} />
      <F label="Reseller price (NPR)" name="resellerPrice" defaultValue={p?.resellerPricePaisa ? paisaToNprString(p.resellerPricePaisa) : ""} hint="Only resellers see and pay this. Empty = normal price" />
      <F label="Max per order" name="maxPerOrder" type="number" defaultValue={p?.maxPerOrder ?? 10} min={1} max={100} />
      <F label="Sort order" name="sortOrder" type="number" defaultValue={p?.sortOrder ?? 0} />
      {p?.stock === null || !p ? <F label="Initial stock (if tracking)" name="initialStock" type="number" defaultValue={0} min={0} /> : <div />}
      <F label="Description (optional)" name="description" defaultValue={p?.description} className="sm:col-span-2" />
      <F label="Supplier product code" name="supplierProductCode" defaultValue={p?.supplierProductCode} placeholder="e.g. UPFF25 or UNIFF25" hint="Code from the API chosen next to it — only for automatic delivery" />
      <Sel
        label="API for this package"
        name="supplierProvider"
        defaultValue={p?.supplierProvider ?? ""}
        options={[["", "None"], ...Object.values(SUPPLIERS).map((s): [string, string] => [s.id, `${s.label}${s.configured() ? "" : " (not set up)"}`])]}
      />
      <div className="flex items-center gap-3 sm:col-span-2 xl:col-span-3">
        {p?.imageKey && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mediaUrl(p.imageKey)!} alt="" className="size-12 shrink-0 rounded-lg border border-line object-cover" />
        )}
        <label className="block min-w-0 flex-1 space-y-1.5">
          <span className="text-xs font-medium text-muted">Small picture on the package (optional, square, e.g. diamonds or membership card)</span>
          <input type="file" name="image" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-coal-3 file:px-3 file:py-2 file:text-fg" />
        </label>
        {p?.imageKey && <Check name="removeImage" label="Remove picture" />}
      </div>
      <div className="flex flex-wrap items-center gap-6 sm:col-span-2 xl:col-span-3">
        <Check name="isActive" label="Active (visible)" defaultChecked={p ? p.isActive : true} />
        <Check name="trackStock" label="Track stock" defaultChecked={p ? p.stock !== null : false} />
      </div>
    </div>
  );
}

function FieldFields({ f }: { f?: { label: string; key: string; type: string; placeholder: string | null; helpText: string | null; isRequired: boolean; minLength: number | null; maxLength: number | null; pattern: string | null; patternError: string | null; options: string[]; sortOrder: number } }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <F label="Label" name="label" defaultValue={f?.label} required placeholder="Player ID" />
      <F label="Key" name="key" defaultValue={f?.key} placeholder="player_id" hint="Auto from label if empty" />
      <Sel label="Type" name="type" defaultValue={f?.type ?? "TEXT"} options={FIELD_TYPES} />
      <F label="Sort order" name="sortOrder" type="number" defaultValue={f?.sortOrder ?? 0} />
      <F label="Placeholder" name="placeholder" defaultValue={f?.placeholder} />
      <F label="Help text / instructions" name="helpText" defaultValue={f?.helpText} className="sm:col-span-1 xl:col-span-3" />
      <F label="Min length" name="minLength" type="number" defaultValue={f?.minLength} />
      <F label="Max length" name="maxLength" type="number" defaultValue={f?.maxLength} />
      <F label="Validation regex (optional)" name="pattern" defaultValue={f?.pattern} placeholder="^[0-9]{8,12}$" />
      <F label="Regex error message" name="patternError" defaultValue={f?.patternError} />
      <F label="Dropdown options (one per line)" name="options" type="textarea" rows={2} defaultValue={f?.options.join("\n")} className="sm:col-span-2" />
      <div className="flex items-center"><Check name="isRequired" label="Required" defaultChecked={f ? f.isRequired : true} /></div>
    </div>
  );
}
