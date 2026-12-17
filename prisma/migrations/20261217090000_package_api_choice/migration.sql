-- Automatic delivery now uses the API chosen on each package. Packages that relied on their
-- product's service get it written on the package, so nothing changes for them.
UPDATE "ProductPackage" AS pk
SET "supplierProvider" = p."fulfillmentProvider"
FROM "Product" AS p
WHERE pk."productId" = p."id"
  AND pk."supplierProvider" IS NULL
  AND p."fulfillmentMode" = 'AUTOMATIC'
  AND p."fulfillmentProvider" IN ('botuwa', 'karauti');
