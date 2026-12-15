-- CreateEnum
CREATE TYPE "SupplierOrderStatus" AS ENUM ('SUBMITTING', 'QUEUED', 'PROCESSING', 'ON_HOLD', 'SUCCESS', 'FAILED');

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "nameCheck" TEXT;

-- CreateTable
CREATE TABLE "SupplierOrder" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "unitIndex" INTEGER NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "externalRef" TEXT NOT NULL,
    "providerOrderId" TEXT,
    "providerNumber" TEXT,
    "productCode" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "zoneId" TEXT,
    "status" "SupplierOrderStatus" NOT NULL DEFAULT 'SUBMITTING',
    "providerStatus" TEXT,
    "holdReason" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "playerName" TEXT,
    "transactionNo" TEXT,
    "feeText" TEXT,
    "costText" TEXT,
    "superseded" BOOLEAN NOT NULL DEFAULT false,
    "lastCheckedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplierOrder_externalRef_key" ON "SupplierOrder"("externalRef");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierOrder_providerOrderId_key" ON "SupplierOrder"("providerOrderId");

-- CreateIndex
CREATE INDEX "SupplierOrder_orderId_idx" ON "SupplierOrder"("orderId");

-- CreateIndex
CREATE INDEX "SupplierOrder_status_idx" ON "SupplierOrder"("status");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierOrder_orderItemId_unitIndex_attempt_key" ON "SupplierOrder"("orderItemId", "unitIndex", "attempt");

-- AddForeignKey
ALTER TABLE "SupplierOrder" ADD CONSTRAINT "SupplierOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierOrder" ADD CONSTRAINT "SupplierOrder_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
