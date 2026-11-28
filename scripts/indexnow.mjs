// Tells search engines which pages a publish changed, using IndexNow (indexnow.org): one
// request that Bing, Yandex, Seznam, Naver and Yep share between them. Google does not take
// part; it reads sitemap.xml on its own schedule.
//
// A page counts as changed when its date in the newly built sitemap.xml differs from its date
// in the sitemap that is live, or when it is new. The sitemap dates a story by its last real
// update, so a check that found nothing announces nothing.
//
//   node scripts/indexnow.mjs changed _site/sitemap.xml   print the changed pages, as JSON
//   node scripts/indexnow.mjs all _site/sitemap.xml       print every page, as JSON
//   node scripts/indexnow.mjs keyfile _site                write <key>.txt into the built site
//   node scripts/indexnow.mjs ping                        send the pages in INDEXNOW_URLS
//
// The key is not in this repository. The deploy takes it from the repository secret
// INDEXNOW_KEY, publishes it as <key>.txt at the site's root (how IndexNow checks that the
// sender owns the site) and passes it to `ping`. Without the secret, nothing is sent.
// Plain Node 22, no dependencies.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const SITE_URL = "https://isitahack.com";
export const ENDPOINT = "https://api.indexnow.org/indexnow";
// IndexNow's own rule for a key: 8 to 128 letters, digits and dashes.
export const KEY_SHAPE = /^[A-Za-z0-9-]{8,128}$/;
const MAX_URLS = 10000;

// A sitemap as a map of page address to its date ("" when the page has none).
export function parseSitemap(xml) {
  const pages = new Map();
  for (const m of String(xml || "").matchAll(/<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]*)<\/lastmod>)?/g)) pages.set(unescapeXml(m[1].trim()), (m[2] || "").trim());
  return pages;
}

const unescapeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

// The pages in the new sitemap that are missing from the live one or carry a different date.
// A live sitemap that could not be read gives an empty list: better to announce nothing
// than to announce every page because a download failed.
export function changedUrls(liveXml, builtXml) {
  const live = parseSitemap(liveXml), built = parseSitemap(builtXml);
  if (live.size === 0) return [];
  return [...built].filter(([url, date]) => !live.has(url) || live.get(url) !== date).map(([url]) => url);
}

export const allUrls = (builtXml) => [...parseSitemap(builtXml).keys()];

// The request IndexNow asks for. Only this site's own pages are sent.
export function pingBody(key, urls, site = SITE_URL) {
  const host = new URL(site).host;
  const urlList = [...new Set(urls)].filter((u) => { try { return new URL(u).host === host; } catch { return false; } }).slice(0, MAX_URLS);
  return { host, key, keyLocation: `${site}/${key}.txt`, urlList };
}

async function liveSitemap() {
  try {
    const res = await fetch(`${SITE_URL}/sitemap.xml`, { signal: AbortSignal.timeout(15000) });
    return res.ok ? await res.text() : "";
  } catch { return ""; }
}

async function main([mode, file]) {
  if (mode === "changed" || mode === "all") {
    const built = readFileSync(file, "utf8");
    console.log(JSON.stringify(mode === "all" ? allUrls(built) : changedUrls(await liveSitemap(), built)));
    return 0;
  }
  const key = (process.env.INDEXNOW_KEY || "").trim();
  if (mode === "keyfile") {
    if (!key) { console.log("No INDEXNOW_KEY is set, so no key file was written."); return 0; }
    if (!KEY_SHAPE.test(key)) { console.error("INDEXNOW_KEY is not 8 to 128 letters, digits and dashes; no key file was written."); return 1; }
    writeFileSync(join(file, `${key}.txt`), key);
    console.log("Wrote the IndexNow key file.");
    return 0;
  }
  if (mode === "ping") {
    if (!key) { console.log("No INDEXNOW_KEY is set, so nothing was sent."); return 0; }
    if (!KEY_SHAPE.test(key)) { console.error("INDEXNOW_KEY is not 8 to 128 letters, digits and dashes; nothing was sent."); return 1; }
    let urls;
    try { urls = JSON.parse(process.env.INDEXNOW_URLS || "[]"); } catch { console.error("INDEXNOW_URLS is not a JSON list; nothing was sent."); return 1; }
    const body = pingBody(key, Array.isArray(urls) ? urls : []);
    if (body.urlList.length === 0) { console.log("No pages changed, so nothing was sent."); return 0; }
    const res = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    // 200: received. 202: received, and the key file is still to be checked.
    console.log(`Sent ${body.urlList.length} page${body.urlList.length === 1 ? "" : "s"} to IndexNow: HTTP ${res.status}`);
    for (const u of body.urlList.slice(0, 20)) console.log(`  ${u}`);
    if (body.urlList.length > 20) console.log(`  and ${body.urlList.length - 20} more`);
    return res.status === 200 || res.status === 202 ? 0 : 1;
  }
  console.error("Usage: node scripts/indexnow.mjs changed|all <sitemap.xml>, keyfile <folder>, or ping");
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) process.exitCode = await main(process.argv.slice(2));
