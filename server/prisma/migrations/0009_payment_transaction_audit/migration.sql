-- Additive only: no rows or columns are dropped or rewritten.
ALTER TABLE "payments"
ADD COLUMN "email" TEXT,
ADD COLUMN "credited_at" TIMESTAMPTZ(6);

-- An attempt is now stored before Razorpay returns an order ID.
ALTER TABLE "payments" ALTER COLUMN "razorpay_order_id" DROP NOT NULL;

ALTER TABLE "payment_events" ADD COLUMN "webhook_event_id" TEXT;

CREATE UNIQUE INDEX "payment_events_webhook_event_id_key" ON "payment_events"("webhook_event_id");
