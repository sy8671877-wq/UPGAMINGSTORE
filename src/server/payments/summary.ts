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

/** Methods a customer can choose when buying (same rule as checkout: the wallet only when signed in). */
export async function getBuyMethods(signedIn: boolean) {
  const methods = await db.paymentMethod.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
    select: { code: true, name: true, isManual: true, provider: true },
  });
  const gatewayReady = !!getApiNepalConfig();
  return methods
    .filter((m) => (m.provider === "wallet" ? signedIn : m.isManual || gatewayReady))
    .map((m) => ({ code: m.code, name: m.name, kind: m.provider === "wallet" ? ("wallet" as const) : m.isManual ? ("manual" as const) : ("online" as const) }));
}
export type BuyMethod = Awaited<ReturnType<typeof getBuyMethods>>[number];
