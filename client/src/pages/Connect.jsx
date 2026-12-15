import { Mail, MapPin, Clock, Bug, CreditCard, Shield, ExternalLink, Globe } from "lucide-react";
import { BsGithub } from "react-icons/bs";
import LegalPageLayout, { LegalSection } from "../components/LegalPageLayout";
import { appConfig } from "../config";
import { Button } from "@/components/ui/button";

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
      <dl className="grid gap-6 sm:grid-cols-[1.45fr_1fr_0.85fr] border-b border-border pb-6">
        <div className="min-w-0">
          <dt className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            <Mail className="size-3.5 text-primary" aria-hidden="true" />
            Support Email
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-foreground break-words">
            <a href={`mailto:${supportEmail}`} className="text-link hover:underline">
              {supportEmail}
            </a>
          </dd>
        </div>

        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            <Clock className="size-3.5 text-primary" aria-hidden="true" />
            Response Window
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-foreground">
            24–48 business hours
          </dd>
          <dd className="mt-0.5 text-xs text-muted-foreground">Mon–Fri, 10 AM – 6 PM IST</dd>
        </div>

        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            <MapPin className="size-3.5 text-primary" aria-hidden="true" />
            Location
          </dt>
          <dd className="mt-1.5 text-sm font-semibold text-foreground">Maharashtra, India</dd>
        </div>
      </dl>

      <LegalSection number="01" heading="Direct Support Topics">
        <div className="grid gap-4 sm:grid-cols-3 pt-1">
          {quickTopics.map((topic) => (
            <div
              key={topic.title}
              className="flex flex-col justify-between border border-border bg-muted/30 p-4"
            >
              <div>
                <topic.icon className="size-4 text-primary" aria-hidden="true" />
                <h3 className="mt-2.5 text-xs font-semibold tracking-wider text-foreground uppercase">
                  {topic.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {topic.description}
                </p>
              </div>
              <a
                href={`mailto:${supportEmail}?subject=${encodeURIComponent(topic.subject)}`}
                className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-link hover:underline"
              >
                {topic.cta}
                <ExternalLink className="size-3" aria-hidden="true" />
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
          <Button
            variant="outline"
            render={
              <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" />
            }
          >
            <BsGithub className="size-3.5" aria-hidden="true" />
            GitHub Repository
          </Button>
          <Button
            variant="outline"
            render={
              <a href={GITHUB_PROFILE_URL} target="_blank" rel="noopener noreferrer" />
            }
          >
            <Globe className="size-3.5" aria-hidden="true" />
            Developer Portfolio
          </Button>
          <Button render={<a href={`mailto:${supportEmail}`} />}>
            <Mail className="size-3.5" aria-hidden="true" />
            Email Support
          </Button>
        </div>
      </LegalSection>
    </LegalPageLayout>
  );
}
