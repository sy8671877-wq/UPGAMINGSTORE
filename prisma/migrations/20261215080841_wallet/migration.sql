-- CreateEnum
CREATE TYPE "OrderKind" AS ENUM ('PURCHASE', 'WALLET_TOPUP');

-- CreateEnum
CREATE TYPE "WalletTransactionType" AS ENUM ('TOPUP', 'PURCHASE', 'REFUND', 'TOPUP_REFUND', 'ADJUSTMENT');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "kind" "OrderKind" NOT NULL DEFAULT 'PURCHASE';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "walletBalancePaisa" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "WalletTransaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "WalletTransactionType" NOT NULL,
    "amountPaisa" INTEGER NOT NULL,
    "balanceAfterPaisa" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "orderId" TEXT,
    "note" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WalletTransaction_key_key" ON "WalletTransaction"("key");

-- CreateIndex
CREATE INDEX "WalletTransaction_userId_createdAt_idx" ON "WalletTransaction"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletTransaction_orderId_idx" ON "WalletTransaction"("orderId");

-- CreateIndex
CREATE INDEX "Order_kind_status_idx" ON "Order"("kind", "status");

-- AddForeignKey
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The wallet can never go negative, whatever code path touches it.
ALTER TABLE "User" ADD CONSTRAINT "User_walletBalancePaisa_nonnegative" CHECK ("walletBalancePaisa" >= 0);

-- New permission for wallet adjustments: give it to the existing owner/admin roles.
UPDATE "Role" SET "permissions" = array_append("permissions", 'wallet.manage')
WHERE "name" IN ('super_admin', 'admin') AND NOT ('wallet.manage' = ANY("permissions"));

-- Wallet payment method (customers pay from their balance). Admins can switch it off in Payments.
INSERT INTO "PaymentMethod" ("id", "code", "name", "provider", "isManual", "isActive", "instructions", "sortOrder", "createdAt", "updatedAt")
VALUES ('pm_wallet', 'wallet', 'UP Wallet', 'wallet', false, true, 'Pay instantly from your wallet balance.', -1, NOW(), NOW())
ON CONFLICT ("code") DO NOTHING;
