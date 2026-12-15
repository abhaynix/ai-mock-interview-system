import { Link } from "react-router-dom";
import LegalPageLayout, { LegalSection } from "../components/LegalPageLayout";
import { appConfig } from "../config";

export default function PrivacyPolicy() {
  const brand = appConfig.brandName;
  const supportEmail = appConfig.supportEmail;

  return (
    <LegalPageLayout
      kicker="Legal"
      title="Privacy Policy"
      summary={`How ${brand} collects, processes, protects, and deletes account, resume, voice, interview, and payment information.`}
      activePath="/privacy-policy"
    >
      <LegalSection number="01" heading="Account Data">
        <p>
          When you sign in with Google via Firebase Authentication, we collect and store your
          display name, verified email address, profile photo URL, and authentication identifier.
          Authenticated sessions are maintained using HTTP-only session cookies so credentials are
          not exposed to client-side scripts.
        </p>
      </LegalSection>

      <LegalSection number="02" heading="Resume & Interview Data">
        <p>
          If you choose to upload a PDF resume during interview setup, the file is parsed in memory
          on the server to extract skills, projects, and role context—uploaded PDF files are never
          permanently written to disk. Extracted resume summaries, generated interview questions,
          your typed or spoken answer transcripts, and AI evaluation scores and feedback are stored
          in our cloud database so you can review your history and performance reports.
        </p>
      </LegalSection>

      <LegalSection number="03" heading="Voice & Microphone Usage">
        <p>
          Live voice-to-text during mock interviews runs strictly through your browser&apos;s
          built-in Web Speech Recognition API and only while you actively enable the microphone. We
          do not record, store, or stream raw audio files to our servers, and we never access your
          microphone in the background.
        </p>
      </LegalSection>

      <LegalSection number="04" heading="Third-Party Processors">
        <p>
          We rely on vetted third-party providers strictly to deliver core platform functionality:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong className="font-semibold text-gray-900 dark:text-gray-100">
              Google Firebase Authentication:
            </strong>{" "}
            Verifies Google sign-in identity tokens.
          </li>
          <li>
            <strong className="font-semibold text-gray-900 dark:text-gray-100">
              Google Gemini API:
            </strong>{" "}
            Processes resume summaries and interview responses to generate tailored questions and
            structured feedback.
          </li>
          <li>
            <strong className="font-semibold text-gray-900 dark:text-gray-100">
              Razorpay (when payments are enabled):
            </strong>{" "}
            Processes credit pack purchases in INR. {brand} never receives or stores your card
            numbers, CVV, net-banking passwords, or UPI PINs—we store only order IDs, payment IDs,
            pack metadata, and credit transaction records.
          </li>
        </ul>
      </LegalSection>

      <LegalSection number="05" heading="Cookies & Local Storage">
        <p>
          We use HTTP-only cookies for authentication and session refresh, and browser local
          storage solely for UI theme preference (light/dark mode) and capturing referral codes
          prior to sign-up. We do not run third-party advertising trackers or sell personal data.
        </p>
      </LegalSection>

      <LegalSection number="06" heading="Your Rights & Indian DPDP / IT Act Compliance">
        <p>
          In accordance with the Digital Personal Data Protection Act, 2023 (DPDP Act) and the
          Information Technology Act, 2000 (India), you may request access to, correction of, or
          permanent deletion of your account profile, resume summaries, and interview history at
          any time.
        </p>
        <p>
          To exercise your privacy rights or contact our Grievance / Data Protection Contact, email{" "}
          <a
            href={`mailto:${supportEmail}?subject=${encodeURIComponent(`${brand} — Privacy / Data Deletion Request`)}`}
            className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-sm"
          >
            {supportEmail}
          </a>{" "}
          or visit our{" "}
          <Link
            to="/connect"
            className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-sm"
          >
            Connect
          </Link>{" "}
          page. Requests are acknowledged within 24–48 business hours.
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
}
