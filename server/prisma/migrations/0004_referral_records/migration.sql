-- CreateEnum
CREATE TYPE "ReferralStatus" AS ENUM ('completed');

-- CreateTable
CREATE TABLE "referrals" (
    "id" UUID NOT NULL,
    "referrer_user_id" UUID NOT NULL,
    "referred_user_id" UUID NOT NULL,
    "referral_code_used" TEXT NOT NULL,
    "status" "ReferralStatus" NOT NULL DEFAULT 'completed',
    "reward_credits" INTEGER NOT NULL DEFAULT 200,
    "registered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reward_processed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "credit_transactions" ADD COLUMN "referral_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "referrals_referred_user_id_key" ON "referrals"("referred_user_id");
CREATE INDEX "referrals_referrer_user_id_registered_at_idx" ON "referrals"("referrer_user_id", "registered_at" DESC);
CREATE INDEX "credit_transactions_referral_id_idx" ON "credit_transactions"("referral_id");

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_user_id_fkey"
FOREIGN KEY ("referrer_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referred_user_id_fkey"
FOREIGN KEY ("referred_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "credit_transactions" ADD CONSTRAINT "credit_transactions_referral_id_fkey"
FOREIGN KEY ("referral_id") REFERENCES "referrals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
