
-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "apiKeyId" TEXT,
ADD COLUMN     "apiReference" TEXT,
ADD COLUMN     "resellerPricing" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ProductPackage" ADD COLUMN     "resellerPricePaisa" INTEGER;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isReseller" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "resellerSince" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ResellerApiKey" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResellerApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResellerApiKey_keyHash_key" ON "ResellerApiKey"("keyHash");

-- CreateIndex
CREATE INDEX "ResellerApiKey_userId_idx" ON "ResellerApiKey"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_userId_apiReference_key" ON "Order"("userId", "apiReference");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "ResellerApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerApiKey" ADD CONSTRAINT "ResellerApiKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A reseller price, when set, is a real price.
ALTER TABLE "ProductPackage" ADD CONSTRAINT "ProductPackage_resellerPrice_positive" CHECK ("resellerPricePaisa" IS NULL OR "resellerPricePaisa" > 0);
