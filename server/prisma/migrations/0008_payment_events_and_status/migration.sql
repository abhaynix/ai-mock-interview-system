-- AlterEnum
ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'cancelled';

-- AlterTable
ALTER TABLE "payments"
ADD COLUMN "pack_name" TEXT,
ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'INR',
ADD COLUMN "error_code" TEXT,
ADD COLUMN "error_reason" TEXT,
ADD COLUMN "last_event" TEXT,
ADD COLUMN "event_metadata" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "payment_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payment_id" UUID,
    "user_id" UUID NOT NULL,
    "event_name" TEXT NOT NULL,
    "pack_id" TEXT NOT NULL,
    "pack_name" TEXT NOT NULL,
    "amount_inr" INTEGER NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "credits_added" INTEGER NOT NULL DEFAULT 0,
    "razorpay_order_id" TEXT,
    "razorpay_payment_id" TEXT,
    "status" "PaymentStatus" NOT NULL,
    "error_code" TEXT,
    "error_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_events_user_id_created_at_idx" ON "payment_events"("user_id", "created_at" DESC);
CREATE INDEX "payment_events_razorpay_order_id_idx" ON "payment_events"("razorpay_order_id");
CREATE INDEX "payment_events_event_name_created_at_idx" ON "payment_events"("event_name", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "payment_events"
ADD CONSTRAINT "payment_events_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events"
ADD CONSTRAINT "payment_events_payment_id_fkey"
FOREIGN KEY ("payment_id") REFERENCES "payments"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
