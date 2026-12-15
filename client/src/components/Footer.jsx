import { motion } from "motion/react";
import { Link } from "react-router-dom";
import { BsRobot, BsTwitterX, BsLinkedin, BsGithub, BsEnvelope } from "react-icons/bs";

const navLinks = [
  { label: "Home", href: "/" },
  { label: "Dashboard", href: "/dashboard" },
  { label: "Interview", href: "/interview" },
  { label: "History", href: "/history" },
];

const legalLinks = [
  { label: "Privacy Policy", to: "/privacy-policy" },
  { label: "Terms of Service", to: "/terms-of-service" },
  { label: "Refund Policy", to: "/refund-policy" },
  { label: "Connect", to: "/connect" },
];

const socialLinks = [
  { icon: BsTwitterX, label: "Twitter", href: "#" },
  { icon: BsLinkedin, label: "LinkedIn", href: "#" },
  { icon: BsGithub, label: "GitHub", href: "https://github.com/abhaynix/ai-mock-interview-system" },
  { icon: BsEnvelope, label: "Connect", to: "/connect" },
];

const currentYear = new Date().getFullYear();

function Footer() {
  return (
    <footer className="bg-white dark:bg-gray-900" role="contentinfo">
      <div className="h-px w-full bg-gradient-to-r from-transparent via-green-500 to-transparent" />
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.5 }}
        className="max-w-6xl mx-auto px-6 py-12 md:py-16"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 md:gap-12">
          <div className="lg:col-span-1">
            <Link
              to="/"
              aria-label="InterviewIQ.AI - Back to Home"
              className="inline-flex items-center gap-3 mb-4 cursor-pointer hover:bg-gray-100/80 rounded-xl p-1 -m-1 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 text-left"
            >
              <div className="bg-black dark:bg-gray-700 text-white p-2 rounded-lg shrink-0">
                <BsRobot size={18} />
              </div>
              <span className="font-semibold text-base md:text-lg text-gray-900 dark:text-gray-100">InterviewIQ.AI</span>
            </Link>
            <p className="text-gray-500 dark:text-gray-400 text-sm leading-relaxed">
              AI Powered Mock Interview System
            </p>
          </div>

          <nav aria-label="Main navigation">
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-4">Navigation</h3>
            <ul className="space-y-3">
              {navLinks.map((link) => (
                <li key={link.href}>
                  <Link
                    to={link.href}
                    className="group relative inline-block text-gray-500 dark:text-gray-400 text-sm hover:text-green-600 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-md px-1 -mx-1"
                  >
                    {link.label}
                    <span className="absolute -bottom-0.5 left-0 h-px w-0 bg-emerald-600 transition-all duration-200 group-hover:w-full" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Legal">
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-4">Legal</h3>
            <ul className="space-y-3">
              {legalLinks.map((link) => (
                <li key={link.to}>
                  <Link
                    to={link.to}
                    className="group relative inline-block text-gray-500 dark:text-gray-400 text-sm hover:text-green-600 dark:hover:text-emerald-400 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-md px-1 -mx-1"
                  >
                    {link.label}
                    <span className="absolute -bottom-0.5 left-0 h-px w-0 bg-emerald-600 transition-all duration-200 group-hover:w-full" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h3 className="font-semibold text-gray-900 dark:text-gray-100 mb-4">Connect</h3>
            <div className="flex gap-3">
              {socialLinks.map((social) =>
                social.to ? (
                  <Link
                    key={social.label}
                    to={social.to}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-50 dark:bg-emerald-950/40 text-green-600 dark:text-emerald-400 hover:bg-green-100 dark:hover:bg-emerald-900/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                    aria-label={social.label}
                  >
                    <social.icon size={18} />
                  </Link>
                ) : (
                  <motion.a
                    key={social.label}
                    href={social.href}
                    target={social.href !== "#" ? "_blank" : undefined}
                    rel={social.href !== "#" ? "noopener noreferrer" : undefined}
                    onClick={(e) => {
                      if (social.href === "#") e.preventDefault();
                    }}
                    whileHover={{ scale: 1.08 }}
                    whileTap={{ scale: 0.95 }}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-50 dark:bg-emerald-950/40 text-green-600 dark:text-emerald-400 hover:bg-green-100 dark:hover:bg-emerald-900/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                    aria-label={social.label}
                  >
                    <social.icon size={18} />
                  </motion.a>
                ),
              )}
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-gray-200 dark:border-gray-700 flex flex-col md:flex-row items-center justify-between gap-4">
          <p className="text-gray-500 dark:text-gray-400 text-sm">
            &copy; {currentYear} InterviewIQ.AI. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            {legalLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="text-gray-500 dark:text-gray-400 text-sm hover:text-green-600 dark:hover:text-emerald-400 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-md px-1 -mx-1"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </motion.div>
    </footer>
  );
}

export default Footer;
