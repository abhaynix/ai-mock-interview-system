import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { appConfig } from "../config";
import { absoluteUrl, getRouteSeo, normalizeSiteUrl } from "./siteSeo";

function upsertMeta(attr, key, content) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href) {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!href) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

/** Applies title, description, canonical, robots and social tags for a route to <head>. */
export function applyRouteSeo(seo, siteUrl) {
  document.title = seo.title;
  upsertMeta("name", "description", seo.description);
  upsertMeta("name", "robots", seo.robots);
  upsertCanonical(seo.canonical);
  const url = seo.canonical || absoluteUrl(siteUrl, window.location.pathname);
  upsertMeta("property", "og:title", seo.title);
  upsertMeta("property", "og:description", seo.description);
  upsertMeta("property", "og:url", url);
  upsertMeta("name", "twitter:title", seo.title);
  upsertMeta("name", "twitter:description", seo.description);
}

/**
 * Keeps <head> in sync with the current route. Public pages get their own
 * title and canonical URL; account pages, redirects and the 404 page are
 * marked noindex so they never show up in results.
 */
export default function useRouteSeo() {
  const { pathname } = useLocation();

  useEffect(() => {
    const siteUrl = normalizeSiteUrl(import.meta.env.VITE_SITE_URL);
    applyRouteSeo(getRouteSeo(pathname, { brand: appConfig.brandName, siteUrl }), siteUrl);
  }, [pathname]);
}
