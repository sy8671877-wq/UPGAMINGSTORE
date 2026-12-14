-- DropForeignKey
ALTER TABLE "OrderNote" DROP CONSTRAINT "OrderNote_authorId_fkey";

-- AlterTable
ALTER TABLE "OrderNote" ALTER COLUMN "authorId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
