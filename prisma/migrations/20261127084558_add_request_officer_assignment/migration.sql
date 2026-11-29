-- AlterTable
ALTER TABLE "RtiRequest" ADD COLUMN     "assignedOfficerId" TEXT;

-- CreateIndex
CREATE INDEX "RtiRequest_assignedOfficerId_idx" ON "RtiRequest"("assignedOfficerId");

-- AddForeignKey
ALTER TABLE "RtiRequest" ADD CONSTRAINT "RtiRequest_assignedOfficerId_fkey" FOREIGN KEY ("assignedOfficerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
