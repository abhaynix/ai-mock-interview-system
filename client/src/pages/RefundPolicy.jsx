import { Link } from "react-router-dom";
import LegalPageLayout, { LegalSection } from "../components/LegalPageLayout";
import { appConfig } from "../config";

export default function RefundPolicy() {
  const brand = appConfig.brandName;
  const supportEmail = appConfig.supportEmail;

  return (
    <LegalPageLayout
      kicker="Billing & Refunds"
      title="Refund & Cancellation Policy"
      summary={`Transparent refund terms for ${brand} AI interview credit packs purchased via Razorpay.`}
      activePath="/refund-policy"
    >
      <LegalSection number="01" heading="Digital Consumables — Non-Refundable Once Used">
        <p>
          {brand} interview credit packs are digital consumables provisioned instantly to your
          account upon server-side payment verification. Because credits are delivered immediately
          and pay for real-time AI interview generation and evaluation,{" "}
          <strong className="font-semibold text-foreground">
            credit packs are non-refundable once any credits from the pack have been used
          </strong>
          .
        </p>
      </LegalSection>

      <LegalSection number="02" heading="Failed, Duplicate, or Uncredited Payments">
        <p>
          If your bank, card, or UPI account was debited during a Razorpay transaction that failed,
          resulted in a duplicate charge, or did not credit your {brand} account balance, please
          reach out to our support team with your registered email address and your Razorpay
          Payment ID (starting with <span className="font-mono">pay_</span>) or Order ID (starting
          with <span className="font-mono">order_</span>).
        </p>
        <p>
          We will investigate every reported discrepancy against Razorpay settlement records and
          either credit the missing pack to your account or initiate a full refund to your original
          payment method within{" "}
          <strong className="font-semibold text-foreground">
            5–7 business days
          </strong>
          .
        </p>
      </LegalSection>

      <LegalSection number="03" heading="Cancellations">
        <p>
          All credit packs on {brand} are one-time purchases—there are no recurring subscriptions
          or automatic renewals to cancel. Purchased credits remain in your account without
          expiration while your account stays active.
        </p>
      </LegalSection>

      <LegalSection number="04" heading="Contact Billing Support">
        <p>
          To report a failed, duplicate, or uncredited charge, email{" "}
          <a
            href={`mailto:${supportEmail}?subject=${encodeURIComponent(`${brand} — Billing / Refund Inquiry`)}`}
            className="font-medium text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {supportEmail}
          </a>{" "}
          or visit our{" "}
          <Link
            to="/connect"
            className="font-medium text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Connect
          </Link>{" "}
          page with your Razorpay Payment ID and transaction date.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
