import { expect, test } from "@playwright/test";

function attachRuntimeGuards(page) {
  const consoleErrors = [];
  const pageErrors = [];
  const serverErrors = [];
  const requests = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("request", (req) => {
    requests.push(req.url());
  });
  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return { consoleErrors, pageErrors, serverErrors, requests };
}

test.describe("InterviewIQ E2E smoke & performance", () => {
  test("desktop landing loads cleanly without duplicate session calls or eager heavy chunks", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const guards = attachRuntimeGuards(page);

    await page.goto("/", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: /mock interviews built from your resume/i }),
    ).toBeVisible();

    // No horizontal overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    // At most 1 session check and 1 csrf fetch on page load
    const sessionCalls = guards.requests.filter((u) => u.includes("/api/auth/session"));
    const csrfCalls = guards.requests.filter((u) => u.includes("/api/csrf-token"));
    expect(sessionCalls.length).toBeLessThanOrEqual(1);
    expect(csrfCalls.length).toBeLessThanOrEqual(1);

    // Lazy route/SDK chunks must NOT be fetched on landing page
    const eagerForbidden = guards.requests.filter((u) =>
      /(AdminDashboard|InterviewPage|firebase|jspdf|html2canvas)/i.test(u),
    );
    expect(eagerForbidden).toEqual([]);

    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
    expect(guards.serverErrors).toEqual([]);
  });

  test("demo login, dashboard single-fetch, and core routes work cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const guards = attachRuntimeGuards(page);

    await page.goto("/", { waitUntil: "networkidle" });

    // Sign in via modal & measure interaction responsiveness
    const t0 = Date.now();
    await page.getByRole("button", { name: /^sign in$/i }).click();
    const demoBtn = page.getByRole("button", { name: /continue with demo account/i });
    await expect(demoBtn).toBeVisible({ timeout: 3000 });
    expect(Date.now() - t0).toBeLessThan(3000);

    await demoBtn.click();
    await page.waitForURL(/\/(admin|dashboard)/, { timeout: 10_000 });

    // Navigate to /dashboard and verify at most 1 /api/interview/dashboard fetch
    const dashboardCallsBefore = guards.requests.filter((u) =>
      u.includes("/api/interview/dashboard"),
    ).length;
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /welcome/i })).toBeVisible();
    const dashboardCallsAfter = guards.requests.filter((u) =>
      u.includes("/api/interview/dashboard"),
    ).length;
    expect(dashboardCallsAfter - dashboardCallsBefore).toBe(1);

    // Navigate across key protected routes
    await page.goto("/interview", { waitUntil: "networkidle" });
    await expect(page.getByText(/configure your interview/i)).toBeVisible();

    for (const [path, heading] of [
      ["/history", /interview history/i],
      ["/profile", /^profile$/i],
      ["/settings", /account settings/i],
      ["/referrals", /^referrals$/i],
    ]) {
      await page.goto(path, { waitUntil: "networkidle" });
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
    }

    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
    expect(guards.serverErrors).toEqual([]);
  });

  test("mobile viewport renders cleanly with working mobile navigation menu", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const guards = attachRuntimeGuards(page);

    await page.goto("/auth", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /continue with demo account/i }).click();
    await page.waitForURL(/\/(admin|dashboard)/, { timeout: 10_000 });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    await page.getByRole("button", { name: /open navigation menu/i }).click();
    await page.getByRole("navigation", { name: /mobile navigation/i }).getByRole("link", { name: "Dashboard" }).click();
    await page.waitForURL(/\/dashboard/, { timeout: 10_000 });
    await expect(page.getByRole("heading", { name: /welcome/i })).toBeVisible();

    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
    expect(guards.serverErrors).toEqual([]);
  });
});
