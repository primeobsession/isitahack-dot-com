// Tests for scripts/indexnow.mjs: which pages a publish announces to search engines.
// Nothing here touches the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSitemap, changedUrls, allUrls, pingBody, KEY_SHAPE } from "../indexnow.mjs";

const sitemap = (rows) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.map(([loc, lastmod]) => `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`;
const HOME = "https://isitahack.com/", A = "https://isitahack.com/incidents/a.html", B = "https://isitahack.com/incidents/b.html", ABOUT = "https://isitahack.com/about.html";
const LIVE = sitemap([[HOME, "2026-11-28T09:00:00-05:00"], [A, "2026-11-28T09:00:00-05:00"], [B, "2026-11-27T12:00:00-05:00"], [ABOUT]]);

test("a sitemap is read as page and date, and a page with no date has an empty one", () => {
  const pages = parseSitemap(LIVE);
  assert.equal(pages.size, 4);
  assert.equal(pages.get(B), "2026-11-27T12:00:00-05:00");
  assert.equal(pages.get(ABOUT), "");
});

test("an address with an ampersand is read back unescaped", () => {
  assert.deepEqual(allUrls(sitemap([["https://isitahack.com/x?a=1&amp;b=2"]])), ["https://isitahack.com/x?a=1&b=2"]);
});

test("a publish that changes nothing announces nothing", () => {
  assert.deepEqual(changedUrls(LIVE, LIVE), []);
});

test("an updated story is announced with the front page, and the untouched story is not", () => {
  const built = sitemap([[HOME, "2026-11-28T10:00:00-05:00"], [A, "2026-11-28T10:00:00-05:00"], [B, "2026-11-27T12:00:00-05:00"], [ABOUT]]);
  assert.deepEqual(changedUrls(LIVE, built), [HOME, A]);
});

test("a new story is announced", () => {
  const C = "https://isitahack.com/incidents/c.html";
  const built = sitemap([[HOME, "2026-11-28T09:00:00-05:00"], [A, "2026-11-28T09:00:00-05:00"], [B, "2026-11-27T12:00:00-05:00"], [C, "2026-11-28T09:30:00-05:00"], [ABOUT]]);
  assert.deepEqual(changedUrls(LIVE, built), [C]);
});

test("a live sitemap that could not be read announces nothing, not everything", () => {
  assert.deepEqual(changedUrls("", LIVE), []);
  assert.deepEqual(changedUrls("<html>502 Bad Gateway</html>", LIVE), []);
});

test("every page can be listed for a first announcement", () => {
  assert.deepEqual(allUrls(LIVE), [HOME, A, B, ABOUT]);
});

test("the request names the site, the key and where the key file is", () => {
  const body = pingBody("abc12345", [HOME, A]);
  assert.deepEqual(body, { host: "isitahack.com", key: "abc12345", keyLocation: "https://isitahack.com/abc12345.txt", urlList: [HOME, A] });
});

test("the request drops repeats, other sites' pages and anything that is not an address", () => {
  const body = pingBody("abc12345", [A, A, "https://example.com/page.html", "not a url", 7]);
  assert.deepEqual(body.urlList, [A]);
});

test("a key is 8 to 128 letters, digits and dashes", () => {
  assert.ok(KEY_SHAPE.test("0123456789abcdef0123456789abcdef"));
  assert.ok(!KEY_SHAPE.test("short"));
  assert.ok(!KEY_SHAPE.test("../../etc/passwd"));
  assert.ok(!KEY_SHAPE.test("has space in it"));
});
