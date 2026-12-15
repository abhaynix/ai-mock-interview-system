-- AlterEnum
ALTER TYPE "CreditTransactionType" ADD VALUE 'referral_bonus';

-- AlterTable
ALTER TABLE "users"
ADD COLUMN "referral_code" TEXT,
ADD COLUMN "referred_by_id" UUID,
ADD COLUMN "referral_count" INTEGER NOT NULL DEFAULT 0;

-- CheckConstraint
ALTER TABLE "users"
ADD CONSTRAINT "users_referral_count_non_negative" CHECK ("referral_count" >= 0);

-- CreateIndex
CREATE UNIQUE INDEX "users_referral_code_key" ON "users"("referral_code");
CREATE INDEX "users_referral_code_idx" ON "users"("referral_code");
CREATE INDEX "users_referred_by_id_idx" ON "users"("referred_by_id");

-- AddForeignKey
ALTER TABLE "users"
ADD CONSTRAINT "users_referred_by_id_fkey"
FOREIGN KEY ("referred_by_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
