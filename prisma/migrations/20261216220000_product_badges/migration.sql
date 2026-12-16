-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "dealBadge" TEXT NOT NULL DEFAULT 'auto',
ADD COLUMN     "instantBadge" TEXT NOT NULL DEFAULT 'auto';


-- Only the three choices the admin form offers.
ALTER TABLE "Product" ADD CONSTRAINT "Product_instantBadge_choice" CHECK ("instantBadge" IN ('auto', 'show', 'hide'));
ALTER TABLE "Product" ADD CONSTRAINT "Product_dealBadge_choice" CHECK ("dealBadge" IN ('auto', 'show', 'hide'));
