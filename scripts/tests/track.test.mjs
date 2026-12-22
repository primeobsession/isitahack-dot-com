// The analytics script finds parts of the page by class name or id. These tests fail when a
// template drops one it relies on, and prove that personal text is kept out of a search count.
// Run with: node --test scripts/tests/*.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const track = read("assets", "track.js");
const templates = ["build.mjs", "home.mjs", "incident.mjs", "html.mjs"].map((f) => read("scripts", f)).join("\n")
  + readdirSync(join(ROOT, "pages")).map((f) => read("pages", f)).join("\n");

test("every class and id the script looks for is in a template", () => {
  const selectors = [...track.matchAll(/(?:watch\(|\[|querySelector\(|closest\()"([^"]+)"/g)].map((m) => m[1]).filter((s) => /[.#]/.test(s));
  const names = new Set(selectors.flatMap((s) => [...s.replace(/\[[^\]]*\]/g, "").matchAll(/[.#]([a-z][a-z0-9-]*)/g)].map((m) => m[1])));
  assert.ok(names.size > 20, `found only ${names.size} names: the pattern above no longer matches the script`);
  for (const n of names) assert.ok(new RegExp(`(?:class|id|className)\\s*=\\s*\\\\?["'\`][^"'\`]*(?<![a-z0-9-])${n}(?![a-z0-9-])`).test(templates), `nothing in the templates has "${n}"`);
});

test("text that could identify someone is not sent as a search", () => {
  const clean = new Function(`${track.match(/function clean\(text\) \{[\s\S]*?\n  \}/)[0]}; return clean;`)();
  for (const t of ["pat@example.com", "https://example.com/me", "555 010 1234", "(555) 010-1234", "5550101234"]) assert.equal(clean(t), "(removed)");
  assert.equal(clean("  Microsoft  365 "), "microsoft 365");
  assert.equal(clean("faa 2026"), "faa 2026");
  assert.equal(clean("x".repeat(200)).length, 60);
});

test("the script loads on the live site only, after Google's", () => {
  const head = read("scripts", "partials", "head.html");
  assert.ok(head.indexOf("location.hostname") < head.indexOf("gtm.onload") && head.indexOf("gtm.onload") < head.indexOf("/assets/track.js"));
});
