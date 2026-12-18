import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SITE_URL,
  FAQ,
  PRIVATE_PATHS,
  PUBLIC_ROUTES,
  absoluteUrl,
  buildJsonLd,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  getRouteSeo,
  isPrivatePath,
  normalizeSiteUrl,
  serializeJsonLd,
} from "./siteSeo.js";

const SITE = "https://interview.example.com";

test("normalizeSiteUrl strips paths and trailing slashes, rejects bad input", () => {
  assert.equal(normalizeSiteUrl("https://interview.example.com/"), SITE);
  assert.equal(normalizeSiteUrl("https://interview.example.com/app/x"), SITE);
  assert.equal(normalizeSiteUrl(""), DEFAULT_SITE_URL);
  assert.equal(normalizeSiteUrl(undefined), DEFAULT_SITE_URL);
  assert.equal(normalizeSiteUrl("not a url"), DEFAULT_SITE_URL);
  assert.equal(normalizeSiteUrl("javascript:alert(1)"), DEFAULT_SITE_URL);
});

test("absoluteUrl joins origin and path", () => {
  assert.equal(absoluteUrl(SITE, "/"), `${SITE}/`);
  assert.equal(absoluteUrl(SITE, "/connect"), `${SITE}/connect`);
  assert.equal(absoluteUrl(`${SITE}/`, "og-image.png"), `${SITE}/og-image.png`);
});

test("isPrivatePath covers account, report and API paths only", () => {
  for (const path of ["/auth", "/interview", "/dashboard", "/report/abc", "/admin", "/api/health", "/referrals"]) {
    assert.equal(isPrivatePath(path), true, path);
  }
  for (const path of ["/", "/connect", "/privacy-policy", "/terms-of-service", "/refund-policy"]) {
    assert.equal(isPrivatePath(path), false, path);
  }
});

test("no public route is also private", () => {
  for (const route of PUBLIC_ROUTES) {
    assert.equal(isPrivatePath(route.path), false, route.path);
  }
});

test("getRouteSeo indexes public pages with a self canonical", () => {
  const home = getRouteSeo("/", { brand: "PrepVisor", siteUrl: SITE });
  assert.equal(home.robots, "index,follow");
  assert.equal(home.canonical, `${SITE}/`);
  assert.match(home.title, /^PrepVisor/);

  const legal = getRouteSeo("/privacy-policy/", { brand: "PrepVisor", siteUrl: SITE });
  assert.equal(legal.canonical, `${SITE}/privacy-policy`);
  assert.match(legal.title, /\| PrepVisor$/);
});

test("getRouteSeo noindexes private, redirect and unknown paths", () => {
  for (const path of ["/dashboard", "/report/123", "/auth", "/privacy", "/does-not-exist"]) {
    const seo = getRouteSeo(path, { siteUrl: SITE });
    assert.equal(seo.robots, "noindex,nofollow", path);
    assert.equal(seo.canonical, null, path);
  }
});

test("titles stay under 70 characters and descriptions under 165", () => {
  for (const route of PUBLIC_ROUTES) {
    const seo = getRouteSeo(route.path, { brand: "PrepVisor", siteUrl: SITE });
    assert.ok(seo.title.length <= 70, `${route.path} title is ${seo.title.length} chars`);
    assert.ok(seo.description.length <= 165, `${route.path} description is ${seo.description.length} chars`);
  }
});

test("robots.txt blocks private paths, allows AI crawlers on public pages, and lists the sitemap", () => {
  const robots = buildRobotsTxt({ siteUrl: SITE });
  assert.match(robots, /User-agent: \*\nAllow: \//);
  for (const path of PRIVATE_PATHS) assert.ok(robots.includes(`Disallow: ${path}`), path);
  assert.match(robots, /User-agent: GPTBot/);
  assert.match(robots, /User-agent: ClaudeBot/);
  assert.match(robots, /User-agent: PerplexityBot/);
  assert.ok(robots.trimEnd().endsWith(`Sitemap: ${SITE}/sitemap.xml`));
});

test("sitemap.xml lists every public route once and no private route", () => {
  const xml = buildSitemapXml({ siteUrl: SITE, lastmod: "2026-12-19" });
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, PUBLIC_ROUTES.map((r) => absoluteUrl(SITE, r.path)));
  assert.equal(new Set(locs).size, locs.length);
  assert.ok(!xml.includes("/dashboard"));
  assert.match(xml, /<lastmod>2026-12-19<\/lastmod>/);
});

test("JSON-LD has Organization, WebSite, WebApplication and FAQPage that match the visible FAQ", () => {
  const graph = buildJsonLd({ siteUrl: SITE, brand: "PrepVisor" })["@graph"];
  const types = graph.map((node) => node["@type"]);
  assert.deepEqual(types, ["Organization", "WebSite", "WebApplication", "FAQPage"]);

  const faq = graph.find((node) => node["@type"] === "FAQPage");
  assert.equal(faq.mainEntity.length, FAQ.length);
  FAQ.forEach((item, i) => {
    assert.equal(faq.mainEntity[i].name, item.question);
    assert.equal(faq.mainEntity[i].acceptedAnswer.text, item.answer);
  });

  for (const node of graph) assert.equal(new URL(node["@id"]).origin, SITE, node["@id"]);
});

test("JSON-LD has no rating, review or testimonial fields (PRODUCT.md forbids invented proof)", () => {
  const text = JSON.stringify(buildJsonLd({ siteUrl: SITE }));
  assert.doesNotMatch(text, /aggregateRating|"review"|ratingValue/);
});

test("serializeJsonLd cannot close the script tag early", () => {
  const out = serializeJsonLd({ text: "</script><script>alert(1)</script>" });
  assert.ok(!out.includes("</script>"));
  assert.deepEqual(JSON.parse(out), { text: "</script><script>alert(1)</script>" });
});

test("llms.txt names the brand, links every public page and carries the FAQ", () => {
  const text = buildLlmsTxt({ siteUrl: SITE, brand: "PrepVisor" });
  assert.match(text, /^# PrepVisor\n/);
  for (const route of PUBLIC_ROUTES) assert.ok(text.includes(absoluteUrl(SITE, route.path)), route.path);
  for (const item of FAQ) assert.ok(text.includes(item.question), item.question);
});
