// Proves that each rule in validate.mjs still catches what it is there to catch.
// Every case copies the made-up sample incident, breaks one thing, and expects the
// validator to name it. Run with: node --test scripts/tests/*.test.mjs
//
// If you change a rule, change its case here in the same commit. Never delete a
// case to get a green run.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { validateIncident, loadIncident } from "../validate.mjs";
import { isBuiltPage } from "../build.mjs";
import { incidentPicture, nextCheck, cadenceText, quietChecks, dueText, byDay, foldLog, renderIncident, incidentMarkdown } from "../incident.mjs";
import { clip } from "../html.mjs";
import { emptyUpdates } from "../changes.mjs";
import { renderPlate } from "../plate.mjs";
import { blockedSources, blockedList } from "../blocked.mjs";
import { parseLeads, leadOpen, badLeads } from "../due.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SLUG = "2026-01-example-city-water-portal";
const SAMPLE = join(ROOT, "format", "sample", SLUG);

// Copies the sample, lets `change` break it, and returns the validator's problems.
function problems(change) {
  const base = mkdtempSync(join(tmpdir(), "isitahack-test-"));
  const dir = join(base, SLUG);
  try {
    cpSync(SAMPLE, dir, { recursive: true });
    const tools = {
      dir,
      // Replace text in a file. The text must be there, or the test itself is wrong.
      swap(file, from, to) {
        const before = readFileSync(join(dir, file), "utf8");
        assert.ok(before.includes(from), `test setup: ${file} does not contain ${JSON.stringify(from)}`);
        writeFileSync(join(dir, file), before.replace(from, to));
      },
      head(fn) {
        const path = join(dir, "incident.json");
        const head = JSON.parse(readFileSync(path, "utf8"));
        fn(head);
        writeFileSync(path, JSON.stringify(head, null, 2) + "\n");
      },
    };
    change(tools);
    return validateIncident(dir);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
const expectProblem = (errs, pattern) => assert.ok(errs.some((e) => pattern.test(e)), `expected a problem matching ${pattern}, got:\n  ${errs.join("\n  ") || "(none)"}`);
const rule = (name, change, pattern) => test(name, () => expectProblem(problems(change), pattern));

test("the sample incident passes every check", () => {
  assert.deepEqual(problems(() => {}), []);
});

// ---------- shape of the files ----------
rule("an unknown field in incident.json is rejected", (t) => t.head((h) => { h.severity = "high"; }), /incident\.json\.severity: unknown field/);
// ---------- a screenshot shows the organisation's own page ----------
const asScreenshot = (sourceId) => (t) => t.head((h) => { const img = h.images.find((x) => x.id === h.lead_image); img.rights = "screenshot"; delete img.source_url; if (sourceId) img.source_id = sourceId; else delete img.source_id; });
test("a screenshot of a Tier 1 page the story cites is allowed", () => { assert.ok(!problems(asScreenshot("s001")).some((e) => /screenshot/.test(e))); });
rule("a screenshot that does not say which page it shows", asScreenshot(null), /a screenshot names the page it shows with source_id/);
rule("a screenshot of a news article", asScreenshot("s003"), /a screenshot may only show the organisation's own page \(a Tier 1 source\); s003 is Tier 2/);

// ---------- a new incident has a photograph, or says why not ----------
// The sample was opened in January 2026, before the rule; moving its log to December puts it after.
const openedLater = (more = () => {}) => (t) => { const log = join(t.dir, "update_log.csv"); writeFileSync(log, readFileSync(log, "utf8").replaceAll("2026-01-", "2026-12-")); t.head((h) => { delete h.lead_image; more(h); }); };
const PHOTO = /incident\.json\.lead_image: an incident opened on or after 2026-11-26 needs a photograph/;
rule("a new incident with no photograph and no reason", openedLater(), PHOTO);
test("a new incident may have no photograph if it says where the desk looked", () => {
  const errs = problems(openedLater((h) => { h.no_photo = "Looked on Wikimedia Commons and the utility's own site; the only images are logos."; }));
  assert.ok(!errs.some((e) => PHOTO.test(e)), errs.join("\n"));
});
test("an incident opened before the rule may still be waiting for its photograph", () => { assert.ok(!problems((t) => t.head((h) => { delete h.lead_image; })).some((e) => PHOTO.test(e))); });
rule("a reason for no photograph on an incident that has one", (t) => t.head((h) => { h.no_photo = "Looked on Wikimedia Commons and found nothing usable at all."; }), /incident\.json\.no_photo: the incident has a photograph/);
rule("a description of the subject with no page behind it", (t) => t.head((h) => { delete h.subject.about_url; }), /incident\.json\.subject: about needs about_url/);
rule("a page for the subject with no description", (t) => t.head((h) => { delete h.subject.about; }), /incident\.json\.subject: about_url needs about/);
rule("a description of the subject too short to say anything", (t) => t.head((h) => { h.subject.about = "A water utility."; }), /incident\.json\.subject\.about: /);
test("an incident may leave the description of its subject out", () => { assert.deepEqual(problems((t) => t.head((h) => { delete h.subject.about; delete h.subject.about_url; })), []); });
rule("a missing required field is named", (t) => t.head((h) => { delete h.who_is_affected; }), /who_is_affected: missing \(required\)/);
rule("a value outside the allowed list is rejected", (t) => t.head((h) => { h.size = "Huge"; }), /incident\.json\.size: "Huge" is not one of/);
rule("the slug must equal the folder name", (t) => t.head((h) => { h.slug = "2026-01-something-else"; }), /slug: .* must equal the folder name/);
rule("a field over its length limit is rejected", (t) => t.head((h) => { h.known[0].text = "x".repeat(201); }), /known\[0\]\.text: too long/);
rule("a changed CSV header is rejected", (t) => t.swap("claims.csv", "claim_id,group,claim_text", "id,group,claim_text"), /claims\.csv: header row must be exactly/);
rule("a row with the wrong number of cells is rejected", (t) => t.swap("timeline.csv", "The portal is back online,c006,", "The portal is back online,c006"), /timeline\.csv row 5: has 7 cells, expected 8/);
rule("an id used twice is rejected", (t) => t.swap("claims.csv", "\nc002,", "\nc001,"), /claim_id: "c001" is used more than once/);
rule("CR line endings are rejected", (t) => t.swap("sources.csv", "last_checked\n", "last_checked\r\n"), /sources\.csv: has CR line endings/);
rule("a time without an offset is rejected", (t) => t.swap("timeline.csv", "t003,2026-01-12T13:00:00-05:00", "t003,2026-01-12T13:00:00"), /event_time: .* must be a date/);
rule("a label outside the six is rejected", (t) => t.swap("claims.csv", "no evidence offered.\",,Rumor,", "no evidence offered.\",,Likely,"), /label: "Likely" is not one of/);
rule("'N/A' is rejected in favour of an empty cell", (t) => t.swap("timeline.csv", "The portal is back online,c006,", "The portal is back online,c006,N/A"), /leave the cell empty instead of "N\/A"/);

// ---------- references between files ----------
rule("a claim citing a source that does not exist", (t) => t.swap("claims.csv", "Debunked,s002;s005,", "Debunked,s002;s099,"), /source_ids: "s099" is not in sources\.csv/);
rule("an event pointing at a claim that does not exist", (t) => t.swap("timeline.csv", "a software update failed,c001,", "a software update failed,c099,"), /claim_id: "c099" is not in claims\.csv/);
rule("a section naming a chart that is not defined", (t) => t.head((h) => { h.sections.find((s) => s.type === "chart").id = "missing-chart"; }), /no chart with id "missing-chart"/);
rule("a section naming a claim group with no rows", (t) => t.head((h) => { h.sections.find((s) => s.type === "claims").group = "nothing"; }), /no claims\.csv row has group "nothing"/);
rule("a main question that is not in questions.csv", (t) => t.head((h) => { h.main_question_id = "q099"; }), /main_question_id: "q099" is not in questions\.csv/);

// ---------- label rules ----------
rule("Confirmed on a single news outlet is rejected", (t) => t.swap("claims.csv", "Confirmed,s003;s004,", "Confirmed,s003,"), /Confirmed needs a Tier 1 source, or two Tier 2\/3 sources/);
rule("Confirmed on two outlets repeating one report is rejected", (t) => t.swap("sources.csv", "Example Wire,2,example-wire,", "Example Wire,2,example-daily,"), /Confirmed needs a Tier 1 source, or two Tier 2\/3 sources/);
rule("a 'known' item resting on a claim that is not Confirmed", (t) => t.head((h) => { h.known[0].claim_id = "c003"; }), /only Confirmed claims can be listed as known/);
rule("a discussion thread ranked as a news outlet", (t) => t.swap("sources.csv", "s001,https://water.example.org/status,", "s001,https://news.ycombinator.com/item?id=1,"), /a post on a social platform is Tier 4 or 5/);
rule("a social post ranked as an official source", (t) => t.swap("sources.csv", "s001,https://water.example.org/status,", "s001,https://x.com/examplewater/status/1,"), /a post on a social platform is Tier 4 or 5/);
rule("a dead link with no archived copy", (t) => t.swap("sources.csv", "2026-01-12T10:30:00-05:00,,ok,", "2026-01-12T10:30:00-05:00,,dead,"), /archive_url: required when link_status is dead/);

// ---------- questions and the page title ----------
rule("a main question that does not name its subject", (t) => t.swap("questions.csv", "Was the Example City water portal outage a hack?", "Was it a hack?"), /the main question must name its subject/);
rule("a main question with no question mark", (t) => t.swap("questions.csv", "Was the Example City water portal outage a hack?", "The Example City water portal outage"), /must end with a question mark/);
rule("a main question too long to be a page title", (t) => t.swap("questions.csv", "Was the Example City water portal outage a hack?", "Was the Example City water billing portal outage on January 12 caused by a hack?"), /keep it to 70 characters/);
rule("an answered question with no answer", (t) => t.swap("questions.csv", "\"No, according to the utility: it said no systems were encrypted. The claim came from one anonymous post, and nobody outside the utility has checked.\"", ""), /answer_text: required once state is answered/);
rule("an open question that does not say what would settle it", (t) => t.swap("questions.csv", "A statement from the utility or its regulator on whether any data was accessed.", ""), /what_would_settle_it: required while open/);
rule("more than three other names", (t) => t.head((h) => { h.also_called = ["the first name", "the second name", "the third name", "the fourth name"]; }), /also_called: has 4 items, maximum 3/);

// ---------- the verdict belongs to the owner ----------
rule("a verdict with no approval time", (t) => t.head((h) => { h.verdict = "Confirmed not a hack"; h.status = "closed"; }), /verdict_approved_at: required when a verdict is set/);
rule("a verdict on an incident that is not closed", (t) => t.head((h) => { h.verdict = "Confirmed not a hack"; h.verdict_approved_at = "2026-01-20T09:00:00-05:00"; }), /status: must be closed once a verdict is set/);
rule("a closed incident with no verdict", (t) => t.head((h) => { h.status = "closed"; }), /a closed incident needs an approved verdict/);
rule("a likely verdict named in a claim", (t) => t.swap("claims.csv", "No outside party has reviewed it.", "Confirmed not a hack candidate."), /uses the words of a final verdict/);
rule("a likely verdict named in the head", (t) => t.head((h) => { h.not_known[0].text = "Whether this ends as a confirmed hack."; }), /uses the words of a final verdict/);
rule("a likely verdict named in a note", (t) => t.swap("notes/background.md", "\n", "\nLikely confirmed not a hack.\n"), /notes\/background\.md line \d+: uses the words of a final verdict/);

// ---------- the plain answer on the home page may not say more than the main answer ----------
rule("an incident with no answer group", (t) => t.head((h) => { delete h.answer_group; }), /answer_group: missing \(required\)/);
rule("an incident with no incident type", (t) => t.head((h) => { delete h.incident_type; }), /incident_type: missing \(required\)/);
rule("an incident type outside the three", (t) => t.head((h) => { h.incident_type = "ransomware"; }), /incident\.json\.incident_type: "ransomware" is not one of/);
rule("a disclaimer with the old wording", (t) => t.head((h) => { h.disclaimer = "Made for entertainment using AI. Not endorsed by anyone named."; }), /incident\.json\.disclaimer: must start "Researched by AI agents from public sources\. Not endorsed by "/);
rule("an answer that opens with its label", (t) => t.swap("questions.csv", "answered,Not shown by any public source.", "answered,Reported. Not shown by any public source."), /questions\.csv row 1, answer_text: starts with the label "Reported"; the page shows the label beside the answer/);
rule("a main answer labelled with a claim-only label", (t) => t.swap("questions.csv", ",Reported,c004;c001", ",Debunked,c004;c001"), /label: the main question is labelled Debunked; a main answer is Confirmed, Reported or Not established/);
rule("filed as a stated hack while the main answer is not Confirmed", (t) => t.head((h) => { h.answer_group = "hack-stated"; }), /answer_group: "hack-stated" needs the main question to be labelled Confirmed; it is labelled Reported/);
rule("filed as a reported hack while the main answer is not Reported", (t) => { t.swap("questions.csv", ",Reported,c004;c001", ",Not established,c004;c001"); t.head((h) => { h.answer_group = "hack-reported"; }); }, /answer_group: "hack-reported" needs the main question to be labelled Reported; it is labelled Not established/);
rule("filed as unclear while the main answer is Confirmed", (t) => { t.swap("questions.csv", ",Reported,c004;c001", ",Confirmed,c004;c001"); t.head((h) => { h.answer_group = "unclear"; }); }, /answer_group: "unclear" needs the main question to be labelled Not established; it is labelled Confirmed/);
rule("filed as no sign of a hack while the main answer is Not established", (t) => t.swap("questions.csv", ",Reported,c004;c001", ",Not established,c004;c001"), /answer_group: "no-sign-of-hack" needs the main question to be labelled Confirmed or Reported; it is labelled Not established/);
rule("a service state resting on a claim that does not exist", (t) => t.head((h) => { h.service.claim_id = "c099"; }), /service\.claim_id: "c099" is not in claims\.csv/);
rule("a service state resting on a rumor", (t) => t.head((h) => { h.service.claim_id = "c003"; }), /service: rests on c003, which is labelled Rumor; whether a service is back can only rest on a Confirmed or Reported claim/);
rule("a service state outside the three", (t) => t.head((h) => { h.service.state = "fine"; }), /incident\.json\.service\.state: "fine" is not one of/);

// ---------- resolved means over and quiet ----------
// The sample's last update is u003 at 5:30 PM on Jan 12, with one check the next morning.
const LOG_HEAD = "claim_ids,author\n";
const quietRow = (id, at, type = "checked_no_change") => `${id},${at},watch,${type},Still nothing new from the utility.,"Checked the status page and the utility newsroom. No change.",,Research agent\n`;
const resolved = (rows = "", more = () => {}) => (t) => { if (rows) t.swap("update_log.csv", LOG_HEAD, LOG_HEAD + rows); t.head((h) => { h.status = "resolved"; more(h); }); };
const QUIET_WEEK = quietRow("u006", "2026-01-19T17:30:00-05:00") + quietRow("u005", "2026-01-16T08:00:00-05:00");
test("a story with nothing down and seven quiet days across two checks may be resolved", () => {
  assert.deepEqual(problems(resolved(QUIET_WEEK)), [], "exactly seven days after the last update, with three checks since");
  assert.deepEqual(problems(resolved(QUIET_WEEK, (h) => { delete h.service; })), [], "and a story where nothing ever went down");
  assert.deepEqual(problems(resolved(quietRow("u006", "2026-01-19T17:30:00-05:00", "staleness_check") + quietRow("u005", "2026-01-16T08:00:00-05:00", "blocked_source"))), [], "any logged check counts, whatever kind it is");
});
rule("resolved while something is still down", resolved(QUIET_WEEK, (h) => { h.service.state = "partly-back"; }), /status: resolved, but service says "partly-back"; a story is resolved only when nothing is still down\. Set status back to monitoring/);
rule("resolved the day after its last update", resolved(), /status: resolved, but update_log\.csv u003 filed an update \(updated\) only 14 hours before the newest check; a story is resolved after seven days with no update\. Set status back to monitoring/);
rule("resolved a minute short of seven quiet days", resolved(quietRow("u006", "2026-01-19T17:29:00-05:00") + quietRow("u005", "2026-01-16T08:00:00-05:00")), /u003 filed an update \(updated\) only 6 days before the newest check/);
rule("resolved after seven quiet days but only one check", (t) => { t.swap("update_log.csv", "u004,2026-01-13T08:00:00-05:00", "u004,2026-01-20T08:00:00-05:00"); t.head((h) => { h.status = "resolved"; }); }, /status: resolved, but only one check follows the last update \(update_log\.csv u003\); a story is resolved after at least two checks across seven quiet days/);
rule("a change to wording is not a check", (t) => { t.swap("update_log.csv", "u004,2026-01-13T08:00:00-05:00,watch,checked_no_change", "u004,2026-01-13T08:00:00-05:00,watch,presentation"); resolved(quietRow("u005", "2026-01-20T08:00:00-05:00"))(t); }, /only one check follows the last update \(update_log\.csv u003\)/);
rule("a new update on a resolved story must put it back in monitoring", resolved(`u007,2026-01-22T09:00:00-05:00,watch,updated,The utility publishes its review of the failed update.,Added the review.,c001,Research agent\n` + QUIET_WEEK), /update_log\.csv u007 filed an update \(updated\) and no check has followed it; a story is resolved after seven days with no update\. Set status back to monitoring/);
rule("a correction on a resolved story counts as an update too", resolved(`u008,2026-01-23T09:00:00-05:00,watch,checked_no_change,Still nothing new.,No change.,,Research agent\nu007,2026-01-22T09:00:00-05:00,watch,correction,The restore time was wrong by an hour.,Corrected the restore time.,c006,Research agent\n` + QUIET_WEEK), /update_log\.csv u007 filed an update \(correction\) only 1 day before the newest check/);
test("a monitoring story is not held to the resolved rule", () => {
  assert.deepEqual(problems((t) => t.head((h) => { h.service.state = "down"; })), [], "a story still down and updated an hour ago is fine while it is monitoring");
});

rule("an answer group that contradicts the verdict", (t) => t.head((h) => { h.verdict = "Confirmed hack"; h.verdict_approved_at = "2026-01-20T09:00:00-05:00"; h.status = "closed"; }), /answer_group: must be "hack-stated" once the verdict is "Confirmed hack"/);

// ---------- update log ----------
rule("an update log that is not newest first", (t) => t.swap("update_log.csv", "u003,2026-01-12T17:30:00-05:00", "u003,2026-01-14T17:30:00-05:00"), /update_log\.csv: rows must be newest first/);
rule("a role outside the list as author", (t) => t.swap("update_log.csv", ",Research agent\n", ",Intern\n"), /author: "Intern" is not one of/);

// ---------- privacy ----------
rule("a social handle in text", (t) => t.swap("claims.csv", "No outside party has reviewed it.", "First posted by @somebody."), /contains a handle or email address/);
rule("an email address in text", (t) => t.head((h) => { h.who_is_affected = "Customers; write to press@example.org."; }), /contains a handle or email address/);
rule("a phone number in text", (t) => t.swap("claims.csv", "No outside party has reviewed it.", "Customers were told to call 555-867-5309."), /looks like a phone number/);
rule("a forum username in text", (t) => t.swap("claims.csv", "No outside party has reviewed it.", "Posted by u/some_person."), /contains a forum username/);
rule("a handle in a note", (t) => t.swap("notes/background.md", "\n", "\nSeen first from @somebody.\n"), /notes\/background\.md line \d+: contains a handle/);

// ---------- charts and images ----------
rule("a chart column that is not a number", (t) => {
  const file = "charts/problem-reports.csv";
  const lines = readFileSync(join(t.dir, file), "utf8").split("\n");
  const cells = lines[1].split(",");
  cells[cells.length - 1] = "many";
  lines[1] = cells.join(",");
  writeFileSync(join(t.dir, file), lines.join("\n"));
}, /problem-reports\.csv row 1, .*: "many" is not a number/);
rule("an image that no longer matches its checksum", (t) => t.swap("images/outage-window.svg", "<svg", "<svg data-edited=\"1\""), /sha256: does not match the file/);
rule("a licensed image that does not say where it came from", (t) => t.head((h) => { h.images.find((x) => x.id === "water-tower").rights = "licensed"; }), /say where the image came from with source_id or source_url/);
rule("an image file that is missing", (t) => t.head((h) => { h.images[0].file = "images/gone.svg"; }), /images\[0\]\.file: "images\/gone\.svg" is missing/);

// ---------- the incident's picture ----------
rule("an incident with no subject", (t) => t.head((h) => { delete h.subject; }), /incident\.json\.subject: missing \(required\)/);
rule("a subject kind outside the list", (t) => t.head((h) => { h.subject.kind = "big-tech"; }), /subject\.kind: "big-tech" is not one of/);
rule("a lead image that is not defined", (t) => t.head((h) => { h.lead_image = "missing-photo"; }), /lead_image: no image with id "missing-photo"/);
rule("an SVG used as the lead image", (t) => t.head((h) => { h.lead_image = "outage-window"; }), /lead_image: must be a png, jpg or webp/);
rule("a lead image that is too small", (t) => t.head((h) => { h.images.find((x) => x.id === "water-tower").width = 800; }), /lead_image: the image is 800 pixels wide/);
rule("a lead image that is not landscape", (t) => t.head((h) => { const x = h.images.find((i) => i.id === "water-tower"); x.width = 1200; x.height = 1600; }), /lead_image: the image must be landscape/);

// These two do not depend on which pictures the live incidents happen to use.
test("an incident without a photograph gets the drawn picture", () => {
  const head = JSON.parse(readFileSync(join(SAMPLE, "incident.json"), "utf8"));
  delete head.lead_image;
  const picture = incidentPicture(head, "data");
  assert.match(picture.html, /^<svg class="plate"[^>]*aria-label="Example City Water"/);
  assert.match(picture.html, /<text class="plate-name"[^>]*>Example City Water<\/text>/);
  assert.equal(picture.credit, "");
  assert.equal(picture.image, null);
});
test("the drawn picture names the subject and its kind, and an unknown kind still draws", () => {
  const plate = renderPlate({ name: "FAA", kind: "aviation" });
  assert.match(plate, /aria-label="FAA: aviation"/);
  assert.match(plate, /<text class="plate-kind"[^>]*>Aviation<\/text>/);
  assert.match(renderPlate({ name: "A & B <Co>", kind: "not-a-kind" }), /<text class="plate-name"[^>]*>A &amp; B &lt;Co&gt;<\/text>/);
});

// ---------- the build ----------
test("the build is repeatable and writes the pages search engines need", () => {
  const base = mkdtempSync(join(tmpdir(), "isitahack-build-"));
  try {
    const build = (name) => { execFileSync(process.execPath, [join(ROOT, "scripts", "build.mjs"), "--out", join(base, name), "--sample"], { stdio: "pipe" }); return join(base, name); };
    const a = build("a"), b = build("b");
    const files = ["index.html", "status.html", "404.html", "sitemap.xml", "robots.txt", "index.json", "updates.json", `incidents/${SLUG}.html`, `incidents/${SLUG}.md`];
    for (const f of files) assert.equal(readFileSync(join(a, f), "utf8"), readFileSync(join(b, f), "utf8"), `${f} differs between two builds`);
    const page = readFileSync(join(a, "incidents", `${SLUG}.html`), "utf8");
    assert.match(page, /<title>Was the Example City water portal outage a hack\? \| Is It a Hack\?<\/title>/);
    assert.match(page, /<h1 id="the-question">Was the Example City water portal outage a hack\?<\/h1>/);
    assert.equal(page.match(/<h1[ >]/g).length, 1, "an incident page has exactly one main heading");
    assert.match(page, new RegExp(`<link rel="canonical" href="https://isitahack\\.com/incidents/${SLUG}\\.html">`));
    const data = [...page.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const article = data.find((d) => d["@type"] === "Article");
    assert.equal(article.headline, "Was the Example City water portal outage a hack?");
    assert.equal(article.datePublished, "2026-01-12T09:10:00-05:00");
    assert.equal(article.dateModified, "2026-01-12T17:30:00-05:00", "a check that changed nothing does not move the modified date");
    assert.match(readFileSync(join(a, "sitemap.xml"), "utf8"), new RegExp(`<loc>https://isitahack\\.com/incidents/${SLUG}\\.html</loc><lastmod>2026-01-12T17:30:00-05:00</lastmod>`));
    assert.ok(readdirSync(a).includes("404.html"));
    // pictures: a photograph where the incident has one, the drawn plate where it does not
    assert.match(page, /<figure class="head-media"><img src="\.\.\/data\/incidents\/[^"]+\/images\/water-tower\.small\.png" width="1200" height="675" alt="[^"]+" fetchpriority="high"><figcaption>Image: isitahack\.com<\/figcaption>/, "the page shows the small copy, at the original's shape, loaded first");
    assert.match(page, /<meta property="og:image" content="https:\/\/isitahack\.com\/data\/incidents\/[^"]+\/images\/water-tower\.png">/);
    // the page reads at three depths, and every depth is in the page itself, so it is all
    // there without the script: the short answer, the full story, the evidence
    assert.match(page, /<div class="answer-head"><p class="kicker">Is it a hack\? The short answer<\/p><span class="pill pill-no-sign ans-no-sign-of-hack answer-pill">No sign of a hack<\/span><\/div>/, "the plain answer leads the answer box");
    assert.match(page, /<span class="field">Strength of the evidence<\/span> <span class="pill pill-reported"/, "the evidence label follows it");
    assert.match(page, /<p class="answer-means"><strong>No sign of a hack<\/strong> is one of this site's four answers\./, "and the page says what its answer means");
    // the page is one scroll: the questions a reader asks, in the order they ask them
    const at = (id) => page.indexOf(`<section class="q" id="${id}">`);
    const asked = ["what-is-it", "what-happened", "is-it-back", "who-is-affected", "how-big", "glance", "what-has-been-said", "sources", "update-log"];
    for (const [n, id] of asked.entries()) assert.ok(at(id) > 0 && (n === 0 || at(asked[n - 1]) < at(id)), `the question "${id}" is on the page, after "${asked[n - 1] || "the short answer"}"`);
    assert.ok(page.indexOf('id="raw-files"') > at("update-log"), "the raw files come last");
    assert.match(page.slice(at("what-is-it"), at("what-happened")), /<h2>What is Example City Water\?<\/h2>\n<p class="q-lede">[^<]+<\/p>\n<p class="meta">From <a href="https:\/\/water\.example\.org\/about" rel="noopener">water\.example\.org<\/a><\/p>/, "the page says what the subject is, and where that comes from");
    assert.match(page.slice(at("what-happened"), at("is-it-back")), /class="latest-headline"[\s\S]*class="rows rows-timeline"/, "what happened is the latest, then the timeline");
    assert.match(page.slice(at("glance"), at("what-has-been-said")), /<h3>Known so far<\/h3>[\s\S]*<h3>Not known yet<\/h3>/, "the page says what is and is not known");
    assert.match(page.slice(at("what-has-been-said"), at("sources")), /<article class="row" id="c001">/, "every claim is listed, with its evidence in view");
    assert.doesNotMatch(page, /<details|data-depth|depth-switch|Keep going/, "nothing is folded away, and there is no switch for how much to read");
    // a check that found nothing is one line in the update list; a real update keeps its note
    const logPart = page.slice(at("update-log"), page.indexOf('id="raw-files"'));
    const brief = logPart.match(/<li class="log-row quiet log-brief" id="u\d+">\n<span class="log-when">.*<\/span>\n<span class="log-what">[^<]+ <span class="meta">Checked, no change<\/span><\/span>\n<\/li>/g) || [];
    assert.equal(brief.length, (logPart.match(/Checked, no change/g) || []).length, "every empty check is a single line with no working note");
    assert.ok(brief.length >= 1, "the sample has at least one empty check");
    assert.match(logPart, /<li class="log-row" id="u003">\n<span class="log-when">.*<\/span>\n<span class="log-what"><strong>[^<]+<\/strong> [^<]+/, "an update still shows its headline and its note");
    const toc = page.slice(page.indexOf('<nav class="toc"'), page.indexOf("</nav>", page.indexOf('<nav class="toc"')));
    assert.deepEqual([...toc.matchAll(/<li class="toc-top"><a href="#([^"]+)">/g)].map((m) => m[1]), ["the-question", ...asked], "the contents list names the same questions in the same order");
    const home = readFileSync(join(a, "index.html"), "utf8");
    // the home page lists every incident once, as a row under its plain answer
    const listed = JSON.parse(readFileSync(join(a, "index.json"), "utf8")).incidents;
    const rows = home.match(/<li class="irow"/g).length;
    assert.equal(rows, listed.length, "the home page has one row for every incident");
    const counts = [...home.matchAll(/<span class="group-n" data-count>(\d+)<\/span>/g)].map((m) => Number(m[1]));
    assert.equal(counts.length, 4, "the home page has the four answer groups");
    assert.equal(counts.reduce((sum, n) => sum + n, 0), rows, "the group counts add up to the rows");
    const group = (id) => home.slice(home.indexOf(`<section class="group" id="${id}"`)).split("</section>")[0];
    const sampleRow = new RegExp(`<li class="irow" data-type="outage"[^>]*><a href="incidents/${SLUG}\\.html">`);
    assert.match(group("no-sign-of-hack"), sampleRow, "the sample is filed under its answer group, with its kind");
    assert.doesNotMatch(group("unclear") + group("hack-stated") + group("hack-reported"), sampleRow, "and under no other group");
    assert.equal(listed.find((i) => i.slug === SLUG).answer_group, "no-sign-of-hack", "index.json says which answer an incident is filed under");
    // index.json is built from the last index.json, so its key order must not depend on how many times the build has run
    for (const entry of listed) assert.equal(Object.keys(entry).at(-1), "files", `index.json entry ${entry.slug}: files comes last, whatever the previous build wrote`);
    // updates.json: every real change, newest first, for programs that follow the site
    const feed = JSON.parse(readFileSync(join(a, "updates.json"), "utf8"));
    assert.ok(feed.updates.length > 0 && feed.updates.length <= 200, "updates.json lists the newest changes, capped");
    assert.ok(feed.updates.every((u, n) => n === 0 || Date.parse(feed.updates[n - 1].logged_at) >= Date.parse(u.logged_at)), "newest first");
    assert.ok(feed.updates.every((u) => ["added", "updated", "label_change", "correction"].includes(u.change_type)), "a check that found nothing is not an update");
    assert.deepEqual(Object.keys(feed.updates[0]), ["slug", "title", "question", "answer_group", "size", "log_id", "logged_at", "change_type", "kind", "headline", "url", "markdown"]);
    assert.ok(feed.updates.every((u) => u.url === `https://isitahack.com/incidents/${u.slug}.html` && listed.some((i) => i.slug === u.slug)), "each update links to its story");
    // the front of the home page: this week's stories by size, with the newest changes beside them
    const frontPart = home.slice(home.indexOf('<div class="wrap now"'), home.indexOf('<section class="wrap board"'));
    assert.ok(frontPart.length > 0 && home.indexOf('<div class="wrap now"') < home.indexOf('<section class="wrap board"'), "the front comes before the full list");
    assert.doesNotMatch(home.replace(frontPart, ""), /<img /, "outside the front, the home page lists incidents as text");
    for (const [n, img] of (frontPart.match(/<img [^>]*>/g) || []).entries()) {
      assert.match(img, / alt="[^"]+"/, `a picture on the front says what it shows: ${img}`);
      assert.match(img, / width="\d+" height="\d+"/, `and reserves its space: ${img}`);
      if (n === 0) assert.match(img, / fetchpriority="high"/, `the first card's picture loads at once: ${img}`);
      else assert.match(img, / loading="lazy"/, `every other picture loads only when it is reached: ${img}`);
    }
    for (const t of frontPart.match(/<time [^>]*>/g) || []) assert.match(t, /^<time class="ago[^"]*" datetime="\d{4}-\d{2}-\d{2}T[^"]+">$/, `a time on the front carries its full timestamp: ${t}`);
    assert.doesNotMatch(frontPart, new RegExp(`incidents/${SLUG}\\.html`), "the made-up sample happened long ago, so it is in the full list but not on the front");
    // the status board counts the same incidents: one row each, and tiles that add up
    const board = readFileSync(join(a, "status.html"), "utf8");
    assert.equal(board.match(/<tr data-group="/g).length, listed.length, "the status board has one row for every incident");
    const tiles = [...board.matchAll(/<span class="stat-n">(\d+)<\/span>/g)].map((m) => Number(m[1]));
    assert.equal(tiles.length, 4, "the status board has a count for each of the four answers");
    assert.equal(tiles.reduce((sum, n) => sum + n, 0), listed.length, "the counts add up to the incidents");
    assert.match(board, new RegExp(`<tr data-group="no-sign-of-hack"[^>]*><td data-label="Incident"><a href="incidents/${SLUG}\\.html">`), "the sample is on the board under its answer");
    assert.match(readFileSync(join(a, "sitemap.xml"), "utf8"), /<loc>https:\/\/isitahack\.com\/status\.html<\/loc>/, "the status board is in the sitemap");
    // whether a service is back is said with the claim it rests on, on the page and on the board
    assert.match(page, /<h2>Is it back\?<\/h2>\n<p class="q-lede"><strong>Back\.<\/strong> Billing portal restored\. <a class="ref" href="#t\d+">evidence<\/a>/, "the page says whether the service is back, with its evidence");
    assert.match(board, new RegExp(`<li class="svc svc-back"[^>]*><span class="svc-state">.*?Back</span><a class="svc-name" href="incidents/${SLUG}\\.html">`), "the board lists the sample as back");
    assert.equal(board.match(/<li class="svc svc-/g).length, listed.filter((i) => i.service).length, "the board lists exactly the incidents whose data says how things stand");
    // when the next check is due: on the board, in index.json for the agents, on the page and in its Markdown
    const sample = listed.find((i) => i.slug === SLUG);
    assert.deepEqual([sample.last_checked, sample.check_every, sample.next_check_due], ["2026-01-13T08:00:00-05:00", "day", "2026-01-14T23:59:00-05:00"], "index.json says when the sample was last checked and when it is next due");
    assert.match(board, new RegExp(`<tr data-group="no-sign-of-hack"[^>]*data-due="2026-01-14T23:59:00-05:00"><td data-label="Incident"><a href="incidents/${SLUG}\\.html">`), "the board carries each incident's due time for the browser to judge");
    assert.match(board, /<td data-label="Next check"><span class="due"><time datetime="2026-01-14T23:59:00-05:00">Jan 14, 2026<\/time><\/span><span class="kind"[^>]*>Daily<\/span><\/td>/, "and shows the day the next check is due");
    assert.equal(board.match(/ data-due="/g).length, listed.filter((i) => i.next_check_due).length, "every incident that is still checked has a due time on the board");
    assert.match(page, /The next check is due by <time datetime="2026-01-14T23:59:00-05:00">the end of Jan 14, 2026<\/time>: the desk checks once a day for the first three days\./, "the page says when the next check is due and why");
    assert.match(readFileSync(join(a, "incidents", `${SLUG}.md`), "utf8"), /^last_checked: 2026-01-13T08:00:00-05:00\nnext_check_due: 2026-01-14T23:59:00-05:00$/m, "and so does the Markdown version");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ---------- built pages stay out of the repository ----------
test("the check knows a built page from a source", () => {
  const hasData = (slug) => slug === SLUG;
  for (const f of ["index.html", "status.html", "about.html", "how-it-works.html", "404.html", "sitemap.xml", "index.json", "updates.json", "feed.xml", "_site/index.html", `incidents/${SLUG}.html`, `incidents/${SLUG}.md`, "incidents/2026-02-anything.html"])
    assert.equal(isBuiltPage(f, hasData), true, `${f} is written by the build and must not be committed`);
  for (const f of ["pages/home.html", "pages/status.html", "llms.txt", "robots.txt", `data/incidents/${SLUG}/incident.json`, "format/README.md", "scripts/partials/head.html", "incidents/2026-02-not-yet-converted.md"])
    assert.equal(isBuiltPage(f, hasData), false, `${f} is a source and belongs in the repository`);
});

// ---------- when the next check is due ----------
test("the next check follows the decided cadence", () => {
  const first_published = "2026-11-20T09:00:00-05:00";
  const due = (o) => nextCheck({ status: "monitoring", service: null, first_published, ...o });
  assert.deepEqual(due({ last_checked: "2026-11-20T22:10:00-05:00", service: { state: "down" } }), { every: "hour", due: "2026-11-20T23:10:00-05:00" }, "every hour while it is down, in the story's first three days");
  assert.deepEqual(due({ last_checked: "2026-11-20T23:30:00-05:00", service: { state: "partly-back" } }), { every: "hour", due: "2026-11-21T00:30:00-05:00" }, "and while it is only partly back, across midnight");
  assert.deepEqual(due({ last_checked: "2026-11-22T23:30:00-05:00", service: { state: "down" } }), { every: "hour", due: "2026-11-23T00:30:00-05:00" }, "still hourly on the story's third day");
  assert.deepEqual(due({ last_checked: "2026-11-20T22:10:00-05:00", service: { state: "down" }, quiet_checks: 5 }), { every: "hour", due: "2026-11-20T23:10:00-05:00" }, "five empty checks in a row are still hourly");
  assert.deepEqual(due({ last_checked: "2026-11-20T22:10:00-05:00", service: { state: "down" }, quiet_checks: 6 }), { every: "6 hours", due: "2026-11-21T04:10:00-05:00" }, "after six empty checks in a row it is checked every six hours");
  assert.equal(cadenceText(due({ last_checked: "2026-11-20T22:10:00-05:00", service: { state: "down" }, quiet_checks: 9 })), "every six hours while it is down and nothing is changing", "and the page says why");
  assert.match(dueText(due({ last_checked: "2026-11-20T22:10:00-05:00", service: { state: "down" }, quiet_checks: 9 })), /4:10 AM/, "a six-hour check is due at a time, not by the end of a day");
  assert.deepEqual(due({ last_checked: "2026-11-21T10:00:00-05:00", quiet_checks: 30 }), { every: "day", due: "2026-11-22T23:59:00-05:00" }, "the slow-down is only for hourly checks");
  const log = (...types) => types.map((change_type) => ({ change_type }));
  assert.equal(quietChecks(log("checked_no_change", "blocked_source", "presentation", "checked_no_change", "updated", "checked_no_change")), 3, "empty and blocked checks count, a wording-only row is skipped, and the run stops at a real update");
  assert.equal(quietChecks(log("updated", "checked_no_change")), 0, "a check that found something sets the story back to hourly");
  assert.deepEqual(due({ last_checked: "2026-11-23T00:20:00-05:00", service: { state: "down" } }), { every: "day", due: "2026-11-24T23:59:00-05:00", down: true }, "after three days something still down is checked once a day, not hourly");
  assert.deepEqual(due({ last_checked: "2026-12-10T15:00:00-05:00", service: { state: "partly-back" } }), { every: "day", due: "2026-12-11T23:59:00-05:00", down: true }, "and stays daily for as long as it is only partly back");
  assert.deepEqual(due({ last_checked: "2026-12-10T15:00:00-05:00", service: { state: "down" }, status: "resolved" }), { every: "day", due: "2026-12-11T23:59:00-05:00", down: true }, "something still down is checked daily whatever the status says");
  assert.equal(cadenceText(due({ last_checked: "2026-12-10T15:00:00-05:00", service: { state: "down" } })), "once a day while it is still down", "the page says why a late outage is checked daily");
  assert.equal(cadenceText(due({ last_checked: "2026-11-21T10:00:00-05:00" })), "once a day for the first three days", "and an early story's daily check keeps its own words");
  assert.deepEqual(due({ last_checked: "2026-11-20T09:00:00-05:00", service: { state: "back" } }), { every: "day", due: "2026-11-21T23:59:00-05:00" }, "once it is back, the story's own cadence applies");
  assert.deepEqual(due({ last_checked: "2026-11-22T23:50:00-05:00" }), { every: "day", due: "2026-11-23T23:59:00-05:00" }, "once a day for the first three days, due by the end of the next day");
  assert.deepEqual(due({ last_checked: "2026-11-23T00:05:00-05:00" }), { every: "3 days", due: "2026-11-26T23:59:00-05:00" }, "every three days after that");
  assert.deepEqual(due({ last_checked: "2026-11-28T00:05:00-05:00", service: { state: "back" }, unsettled_big: true }), { every: "day", due: "2026-11-29T23:59:00-05:00", unsettled: true }, "a big story with no answer yet stays daily after its first three days");
  assert.equal(cadenceText(due({ last_checked: "2026-11-28T00:05:00-05:00", unsettled_big: true })), "once a day while a story this big has no answer", "and the page says why");
  assert.deepEqual(due({ last_checked: "2026-11-28T00:05:00-05:00", unsettled_big: true, status: "resolved" }), { every: "week", due: "2026-12-05T23:59:00-05:00" }, "a resolved story is weekly even without an answer");
  assert.deepEqual(due({ last_checked: "2026-11-29T10:00:00-05:00" }), { every: "3 days", due: "2026-12-02T23:59:00-05:00" }, "across the end of a month");
  assert.deepEqual(due({ last_checked: "2026-11-21T10:00:00-05:00", status: "resolved" }), { every: "week", due: "2026-11-28T23:59:00-05:00" }, "weekly once it is resolved");
  assert.deepEqual(due({ last_checked: "2026-11-21T03:30:00Z" }), { every: "day", due: "2026-11-22T23:59:00Z" }, "the day is counted in the offset the check was logged with");
  assert.equal(due({ last_checked: "2026-11-21T10:00:00-05:00", status: "closed" }), null, "a closed story is not checked again");
  assert.equal(due({ last_checked: "" }), null, "no check, no due time");
});

// ---------- an update has to change something ----------
test("a new log row filed as an update must name a claim the change added or altered", () => {
  const read = (file) => readFileSync(join(SAMPLE, file), "utf8");
  const before = { claims: read("claims.csv"), questions: read("questions.csv"), update_log: read("update_log.csv") };
  // adds a log row above the newest one, and optionally edits the other files
  const after = (row, edit = {}) => ({
    claims: (edit.claims || ((x) => x))(before.claims),
    questions: (edit.questions || ((x) => x))(before.questions),
    update_log: before.update_log.replace("\nu004,", `\n${row}\nu004,`),
  });
  const row = (type, ids, id = "u005") => `${id},2026-01-14T08:00:00-05:00,watch,${type},Two more outlets report the outage.,Both repeat the utility's statement.,${ids},Research agent`;
  const swap = (from, to) => (text) => { assert.ok(text.includes(from), `the sample still has ${from}`); return text.replace(from, to); };
  const c006 = before.claims.split("\n").find((l) => l.startsWith("c006,"));

  assert.deepEqual(emptyUpdates(before, before), [], "rows already on main are never judged, whatever they name");
  assert.match(emptyUpdates(before, after(row("updated", "")))[0], /^update_log\.csv u005: filed as updated but names no claim\..*checked_no_change$/, "an update that names no claim is refused");
  assert.match(emptyUpdates(before, after(row("updated", "c006")))[0], /^update_log\.csv u005: filed as updated, but c006 is the same as on main apart from the check date/, "an update that names an untouched claim is refused");
  assert.match(emptyUpdates(before, after(row("added", "c005;c006")))[0], /u005: filed as added, but c005, c006 are the same as on main/, "so is one filed as added");
  const rechecked = swap(c006, c006.replace(/[^,]*$/, "2026-01-14T08:00:00-05:00"));
  assert.match(emptyUpdates(before, after(row("updated", "c006"), { claims: rechecked }))[0], /c006 is the same as on main apart from the check date/, "re-checking a claim moves its date, and that alone is not an update");
  assert.deepEqual(emptyUpdates(before, after(row("checked_no_change", ""), { claims: rechecked })), [], "the same run filed as checked_no_change passes");
  assert.deepEqual(emptyUpdates(before, after(row("presentation", ""))), [], "a wording-only row needs no claim");
  assert.deepEqual(emptyUpdates(before, after(row("updated", "c006"), { claims: swap(c006, c006.replace(",Confirmed,", ",Reported,")) })), [], "a claim whose label changed is a change");
  assert.deepEqual(emptyUpdates(before, after(row("added", "c099"), { claims: (text) => `${text}${c006.replace("c006,", "c099,")}\n` })), [], "a new claim is a change");
  assert.deepEqual(emptyUpdates(before, after(row("label_change", "c001"), { questions: swap(",Reported,", ",Confirmed,") })), [], "a question with a new label is a change to the claims it rests on");
  const head = JSON.parse(readFileSync(join(SAMPLE, "incident.json"), "utf8"));
  const closed = JSON.stringify({ ...head, verdict: "Confirmed not a hack", verdict_approved_at: "2026-01-20T09:00:00-05:00", status: "closed" });
  const mainIds = before.questions.split("\n").find((l) => l.startsWith("q001,")).split(",").find((c) => /^c\d{3}(;c\d{3})*$/.test(c));
  assert.deepEqual(emptyUpdates({ ...before, incident: JSON.stringify(head) }, { ...after(row("updated", mainIds)), incident: closed }), [], "an approved verdict is a change to the claims the main answer rests on");
  assert.match(emptyUpdates({ ...before, incident: JSON.stringify(head) }, { ...after(row("updated", mainIds)), incident: JSON.stringify(head) })[0] || "", /is the same as on main|are the same as on main/, "without the verdict, the same row is refused");
  assert.deepEqual(emptyUpdates({ claims: "", questions: "", update_log: "" }, before), [], "a new story is all change");
});

// ---------- what the page does with a story's rows ----------
test("a timeline reads oldest first, whatever order its events were filed in", () => {
  const ev = (event_id, event_time) => ({ event_id, event_time });
  const order = (events) => byDay(events).map((e) => e.event_id).join(" ");
  assert.equal(order([ev("t1", "2026-11-20"), ev("t2", "2026-11-22T09:00:00-05:00"), ev("t3", "2026-11-21T10:00:00-05:00")]), "t1 t3 t2", "an earlier day filed later moves up");
  assert.equal(order([ev("t1", "2026-11-20T18:00:00-05:00"), ev("t2", "2026-11-20"), ev("t3", "2026-11-20T08:00:00-05:00")]), "t1 t2 t3", "events of one day keep the order they were filed in");
  assert.equal(order([ev("t1", "2026-11-21"), ev("t2", ""), ev("t3", "2026-11-20")]), "t3 t1 t2", "an event with no date stays after the one it was filed under");
});
test("three or more empty checks in a row are one entry in the page's update log", () => {
  const row = (log_id, change_type) => ({ log_id, change_type, logged_at: `2026-11-2${log_id.slice(-1)}T10:00:00-05:00`, headline: log_id });
  const folded = foldLog([row("u9", "checked_no_change"), row("u8", "checked_no_change"), row("u7", "checked_no_change"), row("u6", "updated"), row("u5", "checked_no_change"), row("u4", "checked_no_change"), row("u3", "blocked_source"), row("u2", "blocked_source"), row("u1", "blocked_source")]);
  assert.deepEqual(folded.map((r) => r.log_id), ["u9", "u6", "u5", "u4", "u3"], "a run of three folds into its newest row; a run of two is left alone; an update breaks a run");
  assert.deepEqual(folded[0].run, { count: 3, from: "2026-11-27T10:00:00-05:00", ids: ["u8", "u7"] }, "the entry says how many checks and since when, and keeps the folded rows' ids");
  assert.equal(folded[4].run.count, 3, "blocked checks fold on their own, not into the empty checks beside them");
  assert.equal(folded[1].run, undefined);
});
test("share text is cut at a sentence or a word, never mid-word", () => {
  assert.equal(clip("Short answer.", 160), "Short answer.");
  assert.equal(clip("Yes, by its own account: the company says an outsider got in. " + "More detail follows here and goes on for a while. ".repeat(4), 100), "Yes, by its own account: the company says an outsider got in.", "ends at the last whole sentence that fits");
  const cut = clip("word ".repeat(60), 50);
  assert.ok(cut.length <= 51 && cut.endsWith("…") && !cut.includes("wor…"), "with no sentence end in reach it stops at a word and says so");
});

// ---------- the story page and its research page ----------
// Renders a copy of the sample after `change`, the way the build does.
function rendered(change = () => {}) {
  const base = mkdtempSync(join(tmpdir(), "isitahack-render-"));
  const dir = join(base, SLUG);
  try {
    cpSync(SAMPLE, dir, { recursive: true });
    const path = join(dir, "incident.json");
    const head = JSON.parse(readFileSync(path, "utf8"));
    change(head, dir);
    writeFileSync(path, JSON.stringify(head, null, 2) + "\n");
    const loaded = loadIncident(dir);
    assert.deepEqual(loaded.errs, [], "the changed sample still passes every check");
    loaded.dir = dir;
    const out = renderIncident(loaded, { root: "../", dataHref: `../data/incidents/${SLUG}`, dir, repo: "https://github.com/example/repo", others: [] });
    return { ...out, markdown: incidentMarkdown(loaded, { dataPath: `data/incidents/${SLUG}` }) };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
const toResearch = (head) => { for (const s of head.sections) if (s.type === "timeline" || s.type === "table") s.in = "research"; };

test("a story with no research sections has no research page", () => {
  const { main, research } = rendered();
  assert.equal(research, null);
  assert.doesNotMatch(main, /research file/i);
});

test("sections marked for research move to a second page that the story links to", () => {
  const { main, research } = rendered(toResearch);
  assert.ok(research, "a research page is written");
  assert.match(research, /<article class="row" id="t001">/, "the timeline is on the research page");
  assert.doesNotMatch(main, /<article class="row" id="t001">/, "and not on the story page");
  assert.match(main, /<a class="button secondary" href="2026-01-example-city-water-portal-research\.html">Open the research file<\/a>/, "the story links to it");
  assert.match(main, /The full timeline, \d+ events?, is in the <a href="2026-01-example-city-water-portal-research\.html#/, "what happened says where the timeline went");
  assert.match(research, /<a href="2026-01-example-city-water-portal\.html">Was the Example City water portal outage a hack\?<\/a>/, "the research page links back to the story");
  assert.doesNotMatch(main, /<details/, "nothing on the story page is folded away");
});

test("a link to a claim on the other page names that page", () => {
  const { main, research } = rendered((head) => { toResearch(head); head.sections.find((s) => s.type === "claims").in = "research"; });
  assert.match(main, /href="2026-01-example-city-water-portal-research\.html#c00\d"/, "the story points to claims on the research page");
  assert.doesNotMatch(research, /href="2026-01-example-city-water-portal-research\.html#/, "the research page links to its own claims without its file name");
});

test("a section can be placed under what happened", () => {
  const { main } = rendered((head) => { toResearch(head); head.sections.find((s) => s.type === "table").in = "what-happened"; });
  const whatHappened = main.slice(main.indexOf('<section class="q" id="what-happened">'), main.indexOf('<section class="q" id="is-it-back">'));
  assert.match(whatHappened, /<section class="block" id="services">/);
});

test("the story lists the sources its own page rests on, and the research page lists them all", () => {
  const { main, research } = rendered((head) => { toResearch(head); });
  const count = (page) => (page.slice(page.indexOf('id="sources"')).match(/<li><a href=/g) || []).length;
  assert.ok(count(research) >= count(main));
  if (count(research) > count(main)) assert.match(main, /more sources? (is|are) listed in the <a href="2026-01-example-city-water-portal-research\.html#sources">research file<\/a>/);
});

test("the note beside what is known agrees with the label rules", () => {
  const { main, markdown } = rendered();
  assert.match(main, /<strong>Not a final verdict\.<\/strong> /);
  assert.doesNotMatch(main + markdown, /Not verified: initial investigation only|only mean a public source reports them/, "the old note said Confirmed meant only that a source reports it");
  assert.match(main, /When an organization says it was not hacked, that stays Reported until someone else says the same\./);
});

test("the answer box says what each tag beside the answer is about", () => {
  const { main } = rendered();
  assert.match(main, /<span class="ftag ftag-kind">Service back<\/span>/);
  assert.match(main, /<span class="field">Reach<\/span>/);
});

test("a still-unclear answer does not repeat itself as a strength line", () => {
  const unclear = rendered((head, dir) => {
    head.answer_group = "unclear";
    const q = join(dir, "questions.csv");
    writeFileSync(q, readFileSync(q, "utf8").replace(",Reported,c004;c001,,,", ",Not established,c004;c001,,A written finding from the utility or the city.,"));
  });
  assert.doesNotMatch(unclear.main, /Strength of the evidence/);
  assert.match(rendered().main, /Strength of the evidence/, "other answers keep it");
});

// ---------- the list of pages the desk cannot read ----------
const blockS = (status, at = "") => (t) => { const f = join(t.dir, "sources.csv"); const lines = readFileSync(f, "utf8").split("\n"); const cells = lines[1].split(","); cells[8] = status; cells[6] = at; lines[1] = cells.join(","); writeFileSync(f, lines.join("\n")); };
rule("a page read in a browser needs the time it was read", blockS("read_in_browser"), /retrieved_at: required when link_status is read_in_browser/);
test("a page read in a browser passes with its time", () => { assert.deepEqual(problems(blockS("read_in_browser", "2026-01-13T10:00:00-05:00")), []); });
test("the blocked list puts first what an answer rests on with nothing else readable", () => {
  const base = mkdtempSync(join(tmpdir(), "isitahack-blocked-"));
  const dir = join(base, SLUG);
  try {
    cpSync(SAMPLE, dir, { recursive: true });
    const loaded = loadIncident(dir);
    const first = loaded.t.claims.find((c) => c.claim_id === loaded.t.questions[0].claim_ids[0]);
    for (const s of loaded.t.sources) if (first.source_ids.includes(s.source_id)) s.link_status = "blocked";
    const items = blockedSources(loaded);
    assert.ok(items.length >= 1);
    assert.ok(items.every((b) => b.top), "each blocked source backs a claim the answer rests on");
    assert.ok(items.some((b) => b.decides), "and with every one blocked, nothing readable backs it");
    const md = blockedList([{ slug: SLUG, title: loaded.head.title, items }]);
    assert.match(md, /## 1\. An answer rests on it, with no other readable source \([1-9]/);
    assert.match(md, /- \[ \] \*\*/, "each line is a box to tick");
    for (const s of loaded.t.sources) s.link_status = "ok";
    assert.deepEqual(blockedSources(loaded), [], "nothing is listed when nothing is blocked");
  } finally { rmSync(base, { recursive: true, force: true }); }
});

// ---------- what a story-checks run has to do ----------
test("a lead is one line naming the story, when it was written and what is new", () => {
  const leads = parseLeads("# Leads\n\n- `2026-01-example-city-water-portal` · 2026-01-13T09:00:00-05:00 · The utility posted a cause. https://water.example.org\n- not a lead\n");
  assert.deepEqual(leads, [{ slug: "2026-01-example-city-water-portal", at: "2026-01-13T09:00:00-05:00", text: "The utility posted a cause. https://water.example.org" }]);
});
test("a lead stays open until a check or update is filed after it", () => {
  const lead = { slug: "x", at: "2026-01-13T09:00:00-05:00", text: "" };
  assert.equal(leadOpen(lead, [{ change_type: "checked_no_change", logged_at: "2026-01-13T08:00:00-05:00" }]), true, "a row from before the lead leaves it open");
  assert.equal(leadOpen(lead, [{ change_type: "presentation", logged_at: "2026-01-13T10:00:00-05:00" }]), true, "a wording-only row leaves it open");
  assert.equal(leadOpen(lead, [{ change_type: "updated", logged_at: "2026-01-13T10:00:00-05:00" }]), false, "an update after it closes it");
  assert.equal(leadOpen(lead, [{ change_type: "checked_no_change", logged_at: "2026-01-13T10:00:00-05:00" }]), false, "so does a check that found nothing");
});

test("a lead line that cannot be read is flagged, not skipped", () => {
  const text = [
    "- `2026-01-example-city-water-portal` · 2026-01-13T09:00:00-05:00 · Fine.",
    "- `2026-01-example-city-water-portal`: no time and the wrong separator",
    "- `2026-01-example-city-water-portal` · Dec 2 · a time in words",
    "- `2026-01-no-such-story` · 2026-01-13T09:00:00-05:00 · a typo in the slug",
    "- The new-stories run writes leads.",
    "    - `<story slug>` · <ISO time> · <text>",
  ].join("\n");
  const bad = badLeads(text, new Set(["2026-01-example-city-water-portal"]));
  assert.deepEqual(bad.map((b) => b.n), [2, 3, 4], "the three broken leads, and not the prose line or the indented example");
  assert.match(bad[2].why, /no story has the slug 2026-01-no-such-story/);
  assert.equal(parseLeads(text).length, 2, "only lines in the format are read as leads");
});
