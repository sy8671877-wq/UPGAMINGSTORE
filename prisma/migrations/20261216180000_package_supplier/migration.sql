-- AlterTable
ALTER TABLE "ProductPackage" ADD COLUMN     "supplierProvider" TEXT;


-- Only known services (or null = use the product's).
ALTER TABLE "ProductPackage" ADD CONSTRAINT "ProductPackage_supplierProvider_known" CHECK ("supplierProvider" IS NULL OR "supplierProvider" IN ('botuwa', 'karauti'));
