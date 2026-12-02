// The sources the desk could not read because the site blocks automated access, as a
// checklist for a person to open from an ordinary connection. Sources an answer rests on come
// first. Plain Node 22, no dependencies.
//
//   node scripts/blocked.mjs            print the list as Markdown
//   node scripts/blocked.mjs <file>     write it to <file>, keeping that file's
//                                       "Not yet a source" section
//
// A source is listed while its link_status is "blocked". Once it has been read in an ordinary browser on Justin's own connection, the desk
// sets link_status to "read_in_browser" with the time in retrieved_at, and it drops off.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadIncident } from "./validate.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const KEEP = "## Not yet a source";

// Every blocked source of one story, with what rests on it. A source "decides" when a claim
// that rests on it is one the main answer, `known` or the service state rests on, and that
// claim has no other source that could be read.
export function blockedSources({ head, t }) {
  const sources = new Map(t.sources.map((s) => [s.source_id, s]));
  const main = t.questions.find((q) => q.question_id === head.main_question_id);
  const top = new Set([...(main?.claim_ids || []), ...(head.known || []).map((k) => k.claim_id), head.service?.claim_id].filter(Boolean));
  const readable = (id) => ["ok", "archived", "read_in_browser"].includes(sources.get(id)?.link_status);
  return t.sources.filter((s) => s.link_status === "blocked").map((s) => {
    const claims = t.claims.filter((c) => c.source_ids.includes(s.source_id));
    const decides = claims.filter((c) => top.has(c.claim_id) && !c.source_ids.some((id) => id !== s.source_id && readable(id)));
    return { source: s, claims, decides: decides.length > 0, top: claims.some((c) => top.has(c.claim_id)) };
  });
}

const line = (slug, title, b) => {
  const c = b.claims.map((x) => `${x.claim_id} (${x.label}): ${x.claim_text}`).slice(0, 3).join("; ");
  const more = b.claims.length > 3 ? `; and ${b.claims.length - 3} more` : "";
  const why = b.claims.length ? `Supports ${c}${more}.` : "No claim cites it yet.";
  return `- [ ] **${title}**, ${b.source.source_id}: [${b.source.source_name}](${b.source.source_url})${b.source.source_date ? `, ${b.source.source_date.slice(0, 10)}` : ""}. ${why} Story: \`${slug}\`.`;
};

export function blockedList(stories) {
  const rows = stories.flatMap(({ slug, title, items }) => items.map((b) => ({ slug, title, b })));
  const decides = rows.filter((r) => r.b.decides), top = rows.filter((r) => !r.b.decides && r.b.top), rest = rows.filter((r) => !r.b.decides && !r.b.top);
  const section = (name, intro, list) => `## ${name} (${list.length})\n\n${intro}\n\n${list.length ? list.map((r) => line(r.slug, r.title, r.b)).join("\n") : "None."}\n`;
  return `# Pages the desk cannot read

Sources the desk marked \`blocked\`: the site refused automated access, so the desk could not read them again. Open each in an ordinary browser on your own connection, or have it opened there for you, and check it still says what the story says.

**How to record a check:** tick the box and add what you found after the line, for example \`(checked Dec 2: still says "unauthorised access")\` or \`(checked Dec 2: page now says something else: ...)\`. The Editor-in-Chief run applies ticked lines to the stories: \`link_status\` becomes \`read_in_browser\`, \`retrieved_at\` becomes your check time, and anything that changed is filed as an update. The line then drops off this list.

This file is written by \`node scripts/blocked.mjs\` in the site repository from every story's \`sources.csv\`. Only the last section is kept by hand.

${rows.length} blocked sources in ${new Set(rows.map((r) => r.slug)).size} stories.

${section("1. An answer rests on it, with no other readable source", "A main answer, a \"Known so far\" line or a service state depends on these, and nothing readable backs the same claim. Check these first.", decides)}
${section("2. An answer rests on it, but another source can be read", "The claim also rests on a source the desk can read.", top)}
${section("3. Supporting detail", "Claims further down the page.", rest)}`;
}

function main(out) {
  const dir = join(ROOT, "data", "incidents");
  const stories = readdirSync(dir).sort().flatMap((slug) => {
    const loaded = loadIncident(join(dir, slug));
    if (loaded.errs.length) return [];
    const items = blockedSources(loaded);
    return items.length ? [{ slug, title: loaded.head.title, items }] : [];
  });
  let text = blockedList(stories);
  if (out) {
    const before = existsSync(out) ? readFileSync(out, "utf8") : "";
    const kept = before.includes(KEEP) ? before.slice(before.indexOf(KEEP)) : `${KEEP}\n\nPages that matter but are not a story's source yet, because the desk could not read them. A run adds one line each: the story's slug, the link, why it matters and the date.\n`;
    writeFileSync(out, `${text}\n${kept.trimEnd()}\n`);
    console.log(`Wrote ${out}`);
  } else console.log(text);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main(process.argv[2]);
