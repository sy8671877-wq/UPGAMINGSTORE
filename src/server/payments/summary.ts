import "server-only";
import { db } from "@/server/db";
import { getApiNepalConfig } from "./apinepal";

/** Payment methods a customer can actually use right now, for storefront wording (same rule as checkout). */
export async function getStorePaymentSummary() {
  const methods = await db.paymentMethod.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
    select: { name: true, isManual: true, provider: true },
  });
  const gatewayReady = !!getApiNepalConfig();
  const payable = methods.filter((m) => m.provider === "wallet" || m.isManual || gatewayReady);
  return {
    names: payable.map((m) => m.name),
    hasManual: payable.some((m) => m.isManual),
    hasOnline: payable.some((m) => !m.isManual && m.provider !== "wallet"),
  };
}
