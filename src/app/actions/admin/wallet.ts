"use server";
import { adminAction, AdminError, str } from "@/server/admin-action";
import { PERMISSIONS } from "@/server/auth/permissions";
import { adjustWallet } from "@/server/wallet/service";
import { formatNpr, nprToPaisa } from "@/lib/money";
import type { FormState } from "@/lib/validation";

/** Staff: add (credit) or remove (debit) wallet money with a reason. Audited. */
export async function adjustWalletAction(_: FormState, fd: FormData) {
  return adminAction(PERMISSIONS.WALLET_MANAGE, async (user) => {
    const userId = str(fd, "userId");
    const direction = str(fd, "direction");
    const reason = str(fd, "reason");
    if (!userId) throw new AdminError("Missing customer.");
    if (direction !== "credit" && direction !== "debit") throw new AdminError("Choose add or remove.");
    if (reason.length < 3) throw new AdminError("Write the reason (it is shown in the audit log and to the customer).");
    let amount: number;
    try {
      amount = nprToPaisa(str(fd, "amount"));
    } catch {
      throw new AdminError("Enter a valid amount, e.g. 100 or 99.50.");
    }
    if (amount <= 0) throw new AdminError("Amount must be more than zero.");
    const row = await adjustWallet({ userId, amountPaisa: direction === "credit" ? amount : -amount, reason: reason.slice(0, 200), actorId: user.id, nonce: str(fd, "nonce") });
    return `${direction === "credit" ? "Added" : "Removed"} ${formatNpr(amount)}. New balance: ${formatNpr(row.balanceAfterPaisa)}.`;
  });
}
