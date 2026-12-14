import Link from "next/link";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { db } from "@/server/db";
import { ActionForm } from "./action-form";
import { approvePaymentAction, rejectPaymentAction } from "@/app/actions/admin/orders";
import { F, Check } from "./ui";
import { Badge } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";

type Payment = {
  id: string;
  status: string;
  amountPaisa: number;
  transactionReference: string | null;
  payerName: string | null;
  payerPhone: string | null;
  createdAt: Date;
  rejectionReason: string | null;
  adminNote: string | null;
  verifiedAt: Date | null;
  verifiedBy: { name: string } | null;
  screenshots: { id: string; sha256: string; width: number | null; height: number | null }[];
};

/** Shows one payment submission with screenshot, fraud hints and approve/reject controls. */
export async function PaymentReview({ payment, orderTotal, orderId, canVerify }: { payment: Payment; orderTotal: number; orderId: string; canVerify: boolean }) {
  const hashes = payment.screenshots.map((s) => s.sha256);
  const [dupShots, dupRefs] = await Promise.all([
    db.paymentScreenshot.findMany({
      where: { sha256: { in: hashes }, paymentId: { not: payment.id } },
      select: { payment: { select: { order: { select: { id: true, orderNumber: true } } } } },
    }),
    payment.transactionReference
      ? db.paymentRecord.findMany({
          where: { transactionReference: { equals: payment.transactionReference, mode: "insensitive" }, id: { not: payment.id } },
          select: { order: { select: { id: true, orderNumber: true } } },
        })
      : [],
  ]);
  const tone = payment.status === "APPROVED" ? "success" : payment.status === "REJECTED" ? "danger" : "warning";

  return (
    <div className="rounded-xl border border-line bg-coal-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={tone}>{payment.status === "SUBMITTED" ? "Awaiting verification" : payment.status === "APPROVED" ? "Approved" : "Rejected"}</Badge>
        <span className="text-xs text-faint">Submitted {formatDateTime(payment.createdAt)}</span>
      </div>

      {(dupShots.length > 0 || dupRefs.length > 0) && (
        <div className="mt-3 space-y-1 rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
          <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="size-4" /> Possible reused payment proof</p>
          {dupShots.map((d, i) => <p key={`s${i}`}>Same screenshot used on <Link className="underline" href={`/admin/orders/${d.payment.order.id}`}>{d.payment.order.orderNumber}</Link></p>)}
          {dupRefs.map((d, i) => <p key={`r${i}`}>Same transaction reference on <Link className="underline" href={`/admin/orders/${d.order.id}`}>{d.order.orderNumber}</Link></p>)}
        </div>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-[200px_1fr]">
        <div className="space-y-2">
          {payment.screenshots.map((s) => (
            <a key={s.id} href={`/api/admin/payment-screenshots/${s.id}`} target="_blank" rel="noopener noreferrer" className="group relative block overflow-hidden rounded-lg border border-line bg-ink">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/admin/payment-screenshots/${s.id}`} alt="Payment screenshot" className="max-h-72 w-full object-contain" />
              <span className="absolute bottom-1 right-1 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px]"><ExternalLink className="size-3" /> Full size</span>
            </a>
          ))}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-faint">Amount due</dt>
          <dd className="font-display text-lg font-bold">{formatNpr(payment.amountPaisa)}{payment.amountPaisa !== orderTotal && <span className="ml-2 text-xs text-warning">(order total now {formatNpr(orderTotal)})</span>}</dd>
          <dt className="text-faint">Transaction ref</dt>
          <dd className="break-all font-mono">{payment.transactionReference ?? "—"}</dd>
          <dt className="text-faint">Payer</dt>
          <dd>{[payment.payerName, payment.payerPhone].filter(Boolean).join(" · ") || "—"}</dd>
          {payment.verifiedBy ? (<><dt className="text-faint">Reviewed by</dt><dd>{payment.verifiedBy.name} · {payment.verifiedAt && formatDateTime(payment.verifiedAt)}</dd></>) : payment.verifiedAt ? (<><dt className="text-faint">Reviewed by</dt><dd>System (automatic) · {formatDateTime(payment.verifiedAt)}</dd></>) : null}
          {payment.rejectionReason && (<><dt className="text-faint">Reason</dt><dd className="text-danger">{payment.rejectionReason}</dd></>)}
          {payment.adminNote && (<><dt className="text-faint">Staff note</dt><dd>{payment.adminNote}</dd></>)}
        </dl>
      </div>

      {payment.status === "SUBMITTED" && canVerify && (
        <div className="mt-5 grid gap-4 border-t border-line pt-4 lg:grid-cols-2">
          <div className="rounded-lg border border-success/25 bg-success/5 p-4">
            <h4 className="mb-3 text-sm font-semibold text-success">Approve payment</h4>
            <ActionForm action={approvePaymentAction} submitLabel="Approve payment" variant="success" pendingText="Approving…">
              <input type="hidden" name="paymentId" value={payment.id} />
              <input type="hidden" name="orderId" value={orderId} />
              <F label="Internal note (optional)" name="note" placeholder="e.g. matched in Fonepay merchant app" />
              <Check name="confirmed" label={`I checked our account: ${formatNpr(payment.amountPaisa)} was received with this reference.`} />
            </ActionForm>
          </div>
          <div className="rounded-lg border border-danger/25 bg-danger/5 p-4">
            <h4 className="mb-3 text-sm font-semibold text-danger">Reject payment</h4>
            <ActionForm action={rejectPaymentAction} submitLabel="Reject payment" variant="danger" pendingText="Rejecting…" confirm="Reject this payment?">
              <input type="hidden" name="paymentId" value={payment.id} />
              <F label="Reason (customer sees this)" name="reason" required placeholder="e.g. Screenshot unclear / amount not received" />
              <F label="Internal note (optional)" name="internalNote" />
              <Check name="allowResubmit" label="Let the customer upload a new proof (order returns to Pending Payment)" defaultChecked />
            </ActionForm>
          </div>
        </div>
      )}
    </div>
  );
}
