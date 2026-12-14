-- CreateEnum
CREATE TYPE "GatewayPaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "GatewayPayment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerPaymentId" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "amountPaisa" INTEGER NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'live',
    "status" "GatewayPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "checkoutUrl" TEXT,
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "reviewReason" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "paymentRecordId" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GatewayPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GatewayPayment_providerPaymentId_key" ON "GatewayPayment"("providerPaymentId");

-- CreateIndex
CREATE INDEX "GatewayPayment_orderId_idx" ON "GatewayPayment"("orderId");

-- CreateIndex
CREATE INDEX "GatewayPayment_status_idx" ON "GatewayPayment"("status");

-- CreateIndex
CREATE INDEX "GatewayPayment_needsReview_idx" ON "GatewayPayment"("needsReview");

-- AddForeignKey
ALTER TABLE "GatewayPayment" ADD CONSTRAINT "GatewayPayment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
