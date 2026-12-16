import { ActionForm } from "@/components/admin/action-form";
import { Check } from "@/components/admin/ui";
import { Badge } from "@/components/ui/misc";
import { recheckSupplierOrderAction, retrySupplierOrderAction } from "@/app/actions/admin/delivery";
import { explainFailure, UNSURE_FAILURE_CODES } from "@/server/fulfillment/auto-delivery";
import { supplierLabel } from "@/server/fulfillment/suppliers";
import { formatDateTime } from "@/lib/utils";

export type SupplierOrderView = {
  id: string;
  externalRef: string;
  provider: string;
  productCode: string;
  playerId: string;
  zoneId: string | null;
  playerName: string | null;
  status: string;
  providerStatus: string | null;
  holdReason: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  transactionNo: string | null;
  providerNumber: string | null;
  costText: string | null;
  feeText: string | null;
  superseded: boolean;
  attempt: number;
  createdAt: Date;
  completedAt: Date | null;
};

const TONES: Record<string, "neutral" | "neon" | "success" | "warning" | "danger" | "info"> = {
  SUBMITTING: "info",
  QUEUED: "info",
  PROCESSING: "neon",
  ON_HOLD: "warning",
  SUCCESS: "success",
  FAILED: "danger",
};
const LABELS: Record<string, string> = {
  SUBMITTING: "Sending…",
  QUEUED: "Queued",
  PROCESSING: "Delivering",
  ON_HOLD: "On hold",
  SUCCESS: "Delivered",
  FAILED: "Failed",
};

export function SupplierOrderStatus({ status }: { status: string }) {
  return <Badge tone={TONES[status] ?? "neutral"}>{LABELS[status] ?? status}</Badge>;
}

/** One automatic top-up, with Re-check and (for failed ones) Retry. */
export function SupplierOrderCard({ s, canAct, orderProcessing }: { s: SupplierOrderView; canAct: boolean; orderProcessing: boolean }) {
  const unsure = UNSURE_FAILURE_CODES.has(s.errorCode ?? "");
  const name = supplierLabel(s.provider);
  return (
    <div className={`rounded-xl border border-line bg-coal-2 p-4 ${s.superseded ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <SupplierOrderStatus status={s.status} />
        <code className="text-xs">{s.productCode}</code>
        <span>
          Player {s.playerId}
          {s.zoneId ? ` (${s.zoneId})` : ""}
          {s.playerName && <strong className="ml-1 text-fg">· {s.playerName}</strong>}
        </span>
        {s.superseded && <Badge>replaced by a retry</Badge>}
        <span className="ml-auto text-xs text-faint">{formatDateTime(s.createdAt)}</span>
      </div>
      <p className="mt-1 text-xs text-faint">
        ref {s.externalRef}
        {s.providerNumber && ` · ${name} ${s.providerNumber}`}
        {s.transactionNo && ` · transaction ${s.transactionNo}`}
        {s.costText && ` · cost ${s.costText}`}
        {s.feeText && ` · fee Rs ${s.feeText}`}
      </p>
      {s.status === "FAILED" && <p className="mt-2 text-sm text-danger">{explainFailure(s.errorCode, s.errorMessage, s.provider)}</p>}
      {s.status === "ON_HOLD" &&
        (s.provider === "karauti" ? (
          <p className="mt-2 text-sm text-warning">Karauti is confirming with the supplier whether this went through{s.holdReason ? `: ${s.holdReason}` : ""}. It may already be delivered: don&apos;t buy it again or refund yet — it updates by itself.</p>
        ) : (
          <p className="mt-2 text-sm text-warning">Waiting for you in the Botuwa console{s.holdReason ? `: ${s.holdReason}` : ""}. Don&apos;t buy it again until you have checked.</p>
        ))}
      {s.status === "SUBMITTING" && s.errorMessage && <p className="mt-2 text-xs text-muted">{s.errorMessage}</p>}
      {canAct && !s.superseded && (
        <div className="mt-3 flex flex-wrap items-start gap-3">
          {s.status !== "SUCCESS" && (
            <ActionForm action={recheckSupplierOrderAction} submitLabel={`Re-check with ${name}`} variant="secondary" inline>
              <input type="hidden" name="supplierOrderId" value={s.id} />
            </ActionForm>
          )}
          {s.status === "FAILED" && orderProcessing && (
            <ActionForm action={retrySupplierOrderAction} submitLabel="Retry (buy again)" variant="secondary" confirm={`Send this top-up to ${name} again? This places a NEW purchase.`}>
              <input type="hidden" name="supplierOrderId" value={s.id} />
              {unsure && <Check name="confirmNotDelivered" label="I checked my UniPin / Smile One history: it was NOT delivered" />}
            </ActionForm>
          )}
        </div>
      )}
    </div>
  );
}
