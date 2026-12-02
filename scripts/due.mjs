// What a story-checks run has to do, worked out before it reads any instructions: the stories
// that are due a check, and the leads still waiting for one. A run with nothing to do stops
// here, cheaply. Plain Node 22, no dependencies.
//
//   node scripts/due.mjs [--leads <path to runs/leads.md>] [--window 20]
//
// Prints one line per due story, per open lead and per lead line it cannot read, then
// "work: yes" or "work: no". A lead line that does not match the format, or names a story that
// does not exist, is printed as "bad lead" and counts as work, so the run fixes it instead of
// the lead being skipped without a word.
// A story is due when its next check is due now or within the window (minutes). A lead is open
// until the story's update log has a row, other than a wording-only one, filed after the lead.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadIncident } from "./validate.mjs";
import { summarize } from "./incident.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// A lead is one line: - `<slug>` · <ISO time it was written> · <what is new, and the link>
const LEAD = /^- `([a-z0-9-]+)` · (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})) · (.+)$/;
export function parseLeads(text) {
  return String(text || "").split("\n").map((l) => l.match(LEAD)).filter(Boolean).map((m) => ({ slug: m[1], at: m[2], text: m[3] }));
}
// Lines that look like a lead (a list item starting with a slug in backticks) but cannot be
// read as one: a missing or malformed time, a wrong separator, or a slug no story has.
export function badLeads(text, slugs = null) {
  return String(text || "").split("\n").map((line, i) => ({ line, n: i + 1 })).filter(({ line }) => /^\s*[-*] `[a-z0-9]/.test(line)).flatMap(({ line, n }) => {
    const m = line.match(LEAD);
    if (!m) return [{ n, line, why: "does not match the format - `<slug>` · <ISO time with offset> · <text>" }];
    if (Number.isNaN(Date.parse(m[2]))) return [{ n, line, why: "the time is not a real date" }];
    if (slugs && !slugs.has(m[1])) return [{ n, line, why: `no story has the slug ${m[1]}` }];
    return [];
  });
}
// Open while no check or update has been filed on the story since the lead was written.
export function leadOpen(lead, log) {
  const since = Date.parse(lead.at);
  return !log.some((r) => r.change_type !== "presentation" && Date.parse(r.logged_at) > since);
}

function main(args) {
  const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
  const windowMs = Number(opt("--window", 20)) * 60e3, now = Date.now();
  const dir = join(ROOT, "data", "incidents");
  const stories = new Map();
  for (const slug of readdirSync(dir).sort()) {
    const loaded = loadIncident(join(dir, slug));
    if (!loaded.errs.length) stories.set(slug, loaded);
  }
  const due = [];
  for (const [slug, loaded] of stories) {
    const next = summarize(loaded).next_check;
    if (next && Date.parse(next.due) <= now + windowMs) due.push({ slug, every: next.every, overdue: (now - Date.parse(next.due)) / 36e5 });
  }
  const leadsPath = opt("--leads", "");
  const leadsText = leadsPath && existsSync(leadsPath) ? readFileSync(leadsPath, "utf8") : "";
  if (leadsPath && !existsSync(leadsPath)) console.log(`bad lead: the leads file ${leadsPath} does not exist`);
  const leads = parseLeads(leadsText).filter((l) => stories.has(l.slug) && stories.get(l.slug).head.status !== "closed" && leadOpen(l, stories.get(l.slug).t.update_log));
  const bad = badLeads(leadsText, new Set(stories.keys()));
  const order = { hour: 0, "6 hours": 1 };
  due.sort((a, b) => (order[a.every] ?? 2) - (order[b.every] ?? 2) || b.overdue - a.overdue);
  for (const d of due) console.log(`due: ${d.slug} (${d.every}, ${d.overdue >= 0 ? `${d.overdue.toFixed(1)} h overdue` : "due within the window"})`);
  for (const l of leads) console.log(`lead: ${l.slug} (${l.at}): ${l.text}`);
  for (const b of bad) console.log(`bad lead: line ${b.n} ${b.why}: ${b.line.trim().slice(0, 160)}`);
  const missing = leadsPath && !existsSync(leadsPath) ? 1 : 0;
  console.log(`work: ${due.length || leads.length || bad.length || missing ? "yes" : "no"} (${due.length} due, ${leads.length} open leads, ${bad.length + missing} bad lead lines)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main(process.argv.slice(2));
