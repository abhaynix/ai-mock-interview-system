import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { appConfig } from "../config";
import { getRouteSeo, OG_IMAGE_PATH, SITE_URL } from "../utils/seoData";

function upsert(selector, create, apply) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  apply(el);
}

function setMeta(attr, key, content) {
  upsert(
    `meta[${attr}="${key}"]`,
    () => {
      const el = document.createElement("meta");
      el.setAttribute(attr, key);
      return el;
    },
    (el) => el.setAttribute("content", content),
  );
}

// Keeps <title>, description, canonical, robots and share tags in step with the
// current route. index.html carries the home page values for crawlers that do
// not run JavaScript; this updates them for client-side navigation.
export default function RouteSeo() {
  const { pathname } = useLocation();

  useEffect(() => {
    const seo = getRouteSeo(pathname, appConfig.brandName);
    document.title = seo.title;
    setMeta("name", "description", seo.description);
    setMeta("name", "robots", seo.noindex ? "noindex, nofollow" : "index, follow");
    setMeta("property", "og:title", seo.title);
    setMeta("property", "og:description", seo.description);
    setMeta("name", "twitter:title", seo.title);
    setMeta("name", "twitter:description", seo.description);
    setMeta("property", "og:image", `${SITE_URL}${OG_IMAGE_PATH}`);

    const canonical = document.head.querySelector('link[rel="canonical"]');
    if (seo.canonical) {
      upsert(
        'link[rel="canonical"]',
        () => {
          const el = document.createElement("link");
          el.setAttribute("rel", "canonical");
          return el;
        },
        (el) => el.setAttribute("href", seo.canonical),
      );
      setMeta("property", "og:url", seo.canonical);
    } else if (canonical) {
      canonical.remove();
    }
  }, [pathname]);

  return null;
}
