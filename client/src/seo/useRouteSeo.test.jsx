import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({ appConfig: { brandName: "PrepVisor" } }));

import useRouteSeo from "./useRouteSeo";

function Probe() {
  useRouteSeo();
  return null;
}

const meta = (selector) => document.head.querySelector(selector)?.getAttribute("content");
const canonical = () => document.head.querySelector('link[rel="canonical"]')?.getAttribute("href");

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Probe />
    </MemoryRouter>,
  );
}

describe("useRouteSeo", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    document.title = "";
  });

  it("indexes the home page with a canonical URL and social tags", () => {
    renderAt("/");
    expect(document.title).toBe("PrepVisor — AI Mock Interview Platform");
    expect(meta('meta[name="robots"]')).toBe("index,follow");
    expect(canonical()).toMatch(/\/$/);
    expect(meta('meta[property="og:title"]')).toBe(document.title);
    expect(meta('meta[name="twitter:title"]')).toBe(document.title);
    expect(meta('meta[name="description"]')).toMatch(/mock interview/i);
  });

  it("gives public inner pages their own title and canonical", () => {
    renderAt("/refund-policy");
    expect(document.title).toBe("Refund and cancellation policy | PrepVisor");
    expect(canonical()).toMatch(/\/refund-policy$/);
    expect(meta('meta[name="robots"]')).toBe("index,follow");
  });

  it("noindexes account pages and removes the canonical link", () => {
    document.head.innerHTML = '<link rel="canonical" href="https://example.com/">';
    renderAt("/dashboard");
    expect(meta('meta[name="robots"]')).toBe("noindex,nofollow");
    expect(canonical()).toBeUndefined();
  });

  it("noindexes unknown URLs that render the 404 page", () => {
    renderAt("/no-such-page");
    expect(meta('meta[name="robots"]')).toBe("noindex,nofollow");
  });

  it("updates an existing tag instead of adding a duplicate", () => {
    document.head.innerHTML = '<meta name="robots" content="index,follow">';
    renderAt("/auth");
    expect(document.head.querySelectorAll('meta[name="robots"]')).toHaveLength(1);
    expect(meta('meta[name="robots"]')).toBe("noindex,nofollow");
  });
});
