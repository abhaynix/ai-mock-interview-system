import {
  DEFAULT_BRAND,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_PATH,
  OG_IMAGE_WIDTH,
  SITE_DESCRIPTION,
  FAQ,
  absoluteUrl,
  buildJsonLd,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  getRouteSeo,
  normalizeSiteUrl,
  serializeJsonLd,
} from "./src/seo/siteSeo.js";

const escapeHtml = (value) =>
  String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Vite plugin: fills the SEO tags in index.html and emits robots.txt,
 * sitemap.xml and llms.txt into the build output.
 *
 * Site URL comes from VITE_SITE_URL (build time). A static SPA cannot know its
 * public origin at runtime, so crawlers get the same canonical URL on every page.
 */
export default function seoAssets(env = {}) {
  const siteUrl = normalizeSiteUrl(env.VITE_SITE_URL);
  const brand = (env.VITE_BRAND_NAME || "").trim() || DEFAULT_BRAND;
  const home = getRouteSeo("/", { brand, siteUrl });

  const tokens = {
    __SITE_URL__: siteUrl,
    __CANONICAL__: absoluteUrl(siteUrl, "/"),
    __BRAND__: escapeHtml(brand),
    __TITLE__: escapeHtml(home.title),
    __DESCRIPTION__: escapeHtml(SITE_DESCRIPTION),
    __OG_IMAGE__: absoluteUrl(siteUrl, OG_IMAGE_PATH),
    __OG_IMAGE_WIDTH__: String(OG_IMAGE_WIDTH),
    __OG_IMAGE_HEIGHT__: String(OG_IMAGE_HEIGHT),
    __JSON_LD__: serializeJsonLd(buildJsonLd({ siteUrl, brand })),
    __NOSCRIPT_FAQ__: FAQ.map(
      (item) => `<h3>${escapeHtml(item.question)}</h3><p>${escapeHtml(item.answer)}</p>`,
    ).join(""),
  };

  return {
    name: "seo-assets",
    transformIndexHtml(html) {
      return Object.entries(tokens).reduce((out, [token, value]) => out.split(token).join(value), html);
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "robots.txt", source: buildRobotsTxt({ siteUrl }) });
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: buildSitemapXml({ siteUrl }) });
      this.emitFile({ type: "asset", fileName: "llms.txt", source: buildLlmsTxt({ siteUrl, brand }) });
    },
    // Serve the same files from `vite dev` and `vite preview`.
    configureServer(server) {
      server.middlewares.use(serveSeoFiles(siteUrl, brand));
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveSeoFiles(siteUrl, brand));
    },
  };
}

function serveSeoFiles(siteUrl, brand) {
  const files = {
    "/robots.txt": ["text/plain; charset=utf-8", () => buildRobotsTxt({ siteUrl })],
    "/sitemap.xml": ["application/xml; charset=utf-8", () => buildSitemapXml({ siteUrl })],
    "/llms.txt": ["text/plain; charset=utf-8", () => buildLlmsTxt({ siteUrl, brand })],
  };
  return (req, res, next) => {
    const entry = files[(req.url || "").split("?")[0]];
    if (!entry) return next();
    res.setHeader("Content-Type", entry[0]);
    res.end(entry[1]());
  };
}
