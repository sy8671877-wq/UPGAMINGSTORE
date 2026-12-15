import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/ui/misc";
import { formatNpr } from "@/lib/money";
import { formatDateTime } from "@/lib/utils";

type Row = { orderNumber: string; kind?: string; status: string; totalPaisa: number; createdAt: Date; items: { productName: string; packageName: string; quantity: number }[] };

export function CustomerOrderList({ orders }: { orders: Row[] }) {
  return (
    <ul className="space-y-3">
      {orders.map((o) => (
        <li key={o.orderNumber}>
          <Link href={`/orders/${o.orderNumber}`} className="surface flex items-center gap-4 p-4 transition hover:border-neon/50">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold">{o.orderNumber}</span>
                <StatusBadge status={o.status} />
              </div>
              <p className="mt-1 truncate text-sm text-muted">{o.kind === "WALLET_TOPUP" ? "Wallet top-up" : null}{o.items.map((i) => `${i.productName} – ${i.packageName}${i.quantity > 1 ? ` ×${i.quantity}` : ""}`).join(", ")}</p>
              <p className="mt-0.5 text-xs text-faint">{formatDateTime(o.createdAt)}</p>
            </div>
            <span className="font-display font-bold">{formatNpr(o.totalPaisa)}</span>
            <ChevronRight className="size-4 text-faint" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
