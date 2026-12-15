import { Mail, MapPin, Clock, Bug, CreditCard, Shield, ExternalLink, Globe } from "lucide-react";
import { BsGithub } from "react-icons/bs";
import LegalPageLayout, { LegalSection } from "../components/LegalPageLayout";
import { appConfig } from "../config";

const GITHUB_REPO_URL = "https://github.com/abhaynix/ai-mock-interview-system";
const GITHUB_PROFILE_URL = "https://github.com/abhaynix";

export default function Connect() {
  const brand = appConfig.brandName;
  const supportEmail = appConfig.supportEmail;

  const quickTopics = [
    {
      icon: CreditCard,
      title: "Billing & Razorpay Issues",
      description:
        "Report failed, duplicate, or uncredited credit pack payments (include your Razorpay Payment ID).",
      subject: `${brand} — Billing / Payment Support`,
      cta: "Email Billing Support",
    },
    {
      icon: Bug,
      title: "Report a Bug or Feedback",
      description:
        "Found an issue with interviews, resume upload, or scoring? Share steps to reproduce it.",
      subject: `${brand} — Bug Report`,
      cta: "Report a Bug",
    },
    {
      icon: Shield,
      title: "Privacy & Data Requests",
      description:
        "Request account deletion, data export, or DPDP Act / IT Act privacy assistance.",
      subject: `${brand} — Privacy / Data Deletion Request`,
      cta: "Submit Privacy Request",
    },
  ];

  return (
    <LegalPageLayout
      kicker="Support & Community"
      title="Connect with Us"
      summary={`Get in touch with the ${brand} team for billing support, technical help, privacy requests, or project collaboration.`}
      activePath="/connect"
    >
      <dl className="grid gap-6 sm:grid-cols-[1.45fr_1fr_0.85fr] border-b border-gray-200 dark:border-gray-700 pb-6">
        <div className="min-w-0">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
            <Mail className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Support Email
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100 break-words">
            <a
              href={`mailto:${supportEmail}`}
              className="text-emerald-700 dark:text-emerald-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-sm"
            >
              {supportEmail}
            </a>
          </dd>
        </div>

        <div>
          <dt className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
            <Clock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Response Window
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
            24–48 business hours
          </dd>
          <dd className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            Mon–Fri, 10 AM – 6 PM IST
          </dd>
        </div>

        <div>
          <dt className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
            <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Location
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
            Maharashtra, India
          </dd>
        </div>
      </dl>

      <LegalSection number="01" heading="Direct Support Topics">
        <div className="grid gap-4 sm:grid-cols-3 pt-1">
          {quickTopics.map((topic) => (
            <div
              key={topic.title}
              className="flex flex-col justify-between rounded-2xl border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/40 p-4"
            >
              <div>
                <topic.icon
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <h3 className="mt-2.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {topic.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                  {topic.description}
                </p>
              </div>
              <a
                href={`mailto:${supportEmail}?subject=${encodeURIComponent(topic.subject)}`}
                className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-sm"
              >
                {topic.cta}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          ))}
        </div>
      </LegalSection>

      <LegalSection number="02" heading="Developer & Social Links">
        <p>
          Explore the open-source repository, file GitHub issues, or connect with the creator:
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-4 py-2 text-sm font-medium text-gray-900 dark:text-gray-100 hover:border-emerald-500 dark:hover:border-emerald-500 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <BsGithub size={16} aria-hidden="true" />
            GitHub Repository
          </a>
          <a
            href={GITHUB_PROFILE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-4 py-2 text-sm font-medium text-gray-900 dark:text-gray-100 hover:border-emerald-500 dark:hover:border-emerald-500 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <Globe className="h-4 w-4" aria-hidden="true" />
            Developer Portfolio
          </a>
          <a
            href={`mailto:${supportEmail}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
            Email Support
          </a>
        </div>
      </LegalSection>
    </LegalPageLayout>
  );
}
