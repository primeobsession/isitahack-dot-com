// What a story-checks run has to do, worked out before it reads any instructions: the stories
// that are due a check, and the leads still waiting for one. A run with nothing to do stops
// here, cheaply. Plain Node 22, no dependencies.
//
//   node scripts/due.mjs [--leads <path to runs/leads.md>] [--window 20]
//
// Prints one line per due story and per open lead, then "work: yes" or "work: no".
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
  const leads = leadsPath && existsSync(leadsPath)
    ? parseLeads(readFileSync(leadsPath, "utf8")).filter((l) => stories.has(l.slug) && stories.get(l.slug).head.status !== "closed" && leadOpen(l, stories.get(l.slug).t.update_log))
    : [];
  const order = { hour: 0, "6 hours": 1 };
  due.sort((a, b) => (order[a.every] ?? 2) - (order[b.every] ?? 2) || b.overdue - a.overdue);
  for (const d of due) console.log(`due: ${d.slug} (${d.every}, ${d.overdue >= 0 ? `${d.overdue.toFixed(1)} h overdue` : "due within the window"})`);
  for (const l of leads) console.log(`lead: ${l.slug} (${l.at}): ${l.text}`);
  console.log(`work: ${due.length || leads.length ? "yes" : "no"} (${due.length} due, ${leads.length} open leads)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main(process.argv.slice(2));
