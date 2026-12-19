import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FAQ } from "./faq.js";
import { getRouteSeo, normalizePath } from "./seoData.js";

test("index.html FAQPage JSON-LD matches faq.js", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const raw = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  const graph = JSON.parse(raw)["@graph"];
  const faq = graph.find((n) => n["@type"] === "FAQPage");
  assert.deepEqual(
    faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]),
    FAQ.map((f) => [f.question, f.answer]),
  );
});

test("public routes are indexable with canonical", () => {
  for (const p of ["/", "/connect", "/privacy-policy", "/terms-of-service", "/refund-policy"]) {
    const s = getRouteSeo(p);
    assert.equal(s.noindex, false);
    assert.equal(new URL(s.canonical).origin, "https://interview.exdevx.in");
    assert.ok(s.description.length >= 70 && s.description.length <= 170, p);
  }
});

test("app and unknown routes are noindex", () => {
  for (const p of ["/auth", "/interview", "/dashboard", "/nope"]) {
    assert.equal(getRouteSeo(p).noindex, true);
    assert.equal(getRouteSeo(p).canonical, null);
  }
});

test("normalizePath strips trailing slash, query and hash", () => {
  assert.equal(normalizePath("/connect/?a=1#x"), "/connect");
  assert.equal(normalizePath(""), "/");
});
