import "server-only";
import { db, type Tx } from "./db";
import { getRequestMeta } from "./security/request";
import type { Prisma } from "@/generated/prisma/client";

export async function audit(
  entry: {
    actorId: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    summary: string;
    metadata?: Prisma.InputJsonValue;
  },
  tx: Tx | typeof db = db,
) {
  const { ip, userAgent } = await getRequestMeta().catch(() => ({ ip: "system", userAgent: "" }));
  await tx.adminActivityLog.create({
    data: { ...entry, entityId: entry.entityId ?? null, ipAddress: ip, userAgent },
  });
}
