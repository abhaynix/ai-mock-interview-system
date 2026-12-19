import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import TermsOfService from "../TermsOfService";

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/terms-of-service"]}>
      <TermsOfService />
    </MemoryRouter>,
  );
}

describe("TermsOfService", () => {
  it("renders the page title and all eight required sections in order", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: /terms of service/i })).toBeInTheDocument();

    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual([
      "01. Acceptance of Terms",
      "02. Description of Service",
      "03. User Accounts & Security",
      "04. Acceptable Use Policy",
      "05. AI-Generated Content Disclaimer",
      "06. Data, Privacy & Third-Party Services",
      "07. Limitation of Liability & Termination",
      "08. Changes to Terms & Contact Information",
    ]);
  });

  it("shows a machine-readable last updated date at the top", () => {
    const { container } = renderPage();
    const time = container.querySelector("time");
    expect(time).not.toBeNull();
    expect(time).toHaveAttribute("datetime", "2026-12-19");
    expect(time).toHaveTextContent("19 December 2026");
  });

  it("covers account deletion rights and links to the Privacy Policy", () => {
    renderPage();
    expect(screen.getByText(/you can delete your account at any time/i)).toBeInTheDocument();

    const privacyLinks = screen.getAllByRole("link", { name: /^privacy policy$/i });
    expect(privacyLinks.length).toBeGreaterThan(0);
    privacyLinks.forEach((link) => expect(link).toHaveAttribute("href", "/privacy-policy"));
  });

  it("states the AI accuracy disclaimer", () => {
    renderPage();
    const section = screen.getByRole("heading", { name: /ai-generated content disclaimer/i }).closest("section");
    expect(within(section).getByText(/not 100% accurate/i)).toBeInTheDocument();
  });
});
