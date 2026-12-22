# scripts

Plain Node (tested on Node 22), zero dependencies, no framework or bundler.

## check.mjs

```sh
node scripts/check.mjs         # before every hand-off; GitHub runs the same on every push and pull request
```

Runs `validate.mjs` on every incident and on the sample, runs the tests in `scripts/tests/`, compares new log rows with `main` (`changes.mjs`, below), builds the whole site into `_site/`, and fails if a built page has been committed. The same command runs on GitHub for every push and pull request, and again when the site is published (`.github/workflows/deploy.yml`).

`scripts/tests/validate.test.mjs` copies the sample incident, breaks one thing at a time, and expects the validator to name it. When a rule changes, its case changes in the same commit. A case is never deleted to get a pass.

## changes.mjs

An update has to change something. A log row filed as `added`, `updated` or `label_change` must name, in `claim_ids`, a claim that the same change added or altered, or that a question the change answered or relabelled rests on; otherwise the run was a check and the row is `checked_no_change`. One copy of the data cannot show this, so `check.mjs` compares the working copy with `main`: where the branch left `origin/main`, or the commit named in `CHECK_BASE` (the Check workflow sets it on a push to `main`). Only log rows not yet on `main` are judged. Where there is no history to compare with, the step says so and passes; GitHub runs it with the full history.

## build.mjs

```sh
node scripts/build.mjs                            # build the whole site into _site/
node scripts/build.mjs --out _preview             # build it into another folder
node scripts/build.mjs --out _preview --sample    # ...and include the made-up sample incident
```

What it does:

1. For every `data/incidents/<slug>/incident.json`, loads the folder through `validate.mjs`. Any problem stops the build; a failed check is never bypassed. It then writes `incidents/<slug>.html` and a Markdown version, `incidents/<slug>.md`. Both are outputs.
2. For every other `incidents/<slug>.md`, renders the hand-written page as it is. This is how an incident not yet in the typed format can stay on the site; no incident uses it at the moment. Its front-matter may carry `question`, `answer`, `answer_label` and `latest` so the page can lead with the short answer and the latest update.
3. Writes `index.html`, `status.html`, `how-it-works.html` and `about.html` from `pages/*.html`, plus `404.html`. The home page and the status board are counted from the incidents: nothing on them is written by hand. The front of the home page (this week's stories by size, and the live updates) is worked out in `home.mjs`; its one hand-kept input is `data/front-page.json`, the Editor-in-Chief's picks, which the build checks and stops on if it is wrong (format/README.md, "The front of the home page").
4. Writes `sitemap.xml`. An incident's date there is its last update that changed a finding.
5. Writes `updates.json`: the newest 200 real changes across every story, newest first, for anything that follows the site (a feed reader, an AI assistant, a mailer). Checks that found nothing are left out.
6. Writes `index.json` fresh: each incident's status, answer group, service state, when it was last checked and when its next check is due (`last_checked`, `check_every`, `next_check_due`), and where its files are.
7. Stops when `llms.txt` does not list a page or an incident's files.

The build reads no clock, locale or environment, so the same input produces byte-identical output. Whether a check is overdue depends on the time now, so the status board works that out in the reader's browser from the due time the build wrote. All content is HTML-escaped.

`--sample` only works with `--out`: the sample incident in `format/sample/` is made up and must never be built into the real site. To look at the site, serve the folder, for example `python3 -m http.server --directory _site`. Nothing the build writes is committed; `_site/` starts empty on each build.

## validate.mjs

```sh
node scripts/validate.mjs [incident-folder ...]
```

Checks incident folders against `format/incident.schema.json` and `format/tables.schema.json`, and against the label, privacy and verdict rules. With no arguments it checks everything under `data/incidents`. Exit code 1 on any problem. See `format/README.md` for the list of checks.

## The other modules

- `incident.mjs`: turns one loaded incident into page HTML and Markdown.
- `plate.mjs`: draws an incident's picture from its `subject`: the name in type over a drawing for the kind. Used at the top of the incident page unless the incident names a photograph as `lead_image`. The front of the home page shows that photograph on a story's tile, or the subject's name on a plain plate in the answer's colour.
- `chart.mjs`: draws a chart as inline SVG from a chart definition and its CSV rows. No client-side script; every mark has a hover title and the page prints the numbers as a table.
- `html.mjs`: escaping, dates, label tags and the Markdown subset shared by the above.

The Markdown subset (hand-written pages and `notes/*.md`): `#`–`######` headings, paragraphs, pipe tables, `>` blockquotes (a final `> — Name` line makes an attributed quote, a leading `**Lead**` makes a callout), `-` lists and `- [ ]`/`- [x]` task lists, `[text](url)`, bare URLs, `**bold**`, `` `code` ``, and fenced code blocks. Anything else is rendered as escaped text, never dropped.

## Incident page layout

Every incident page has three parts: a contents list that follows the reader, the report, and a side rail with the latest update, the label breakdown and the other incidents. On narrower screens the rail moves under the title and the contents list becomes one scrolling row.

Each incident page tells programs where its plain-text version is: a `<link rel="alternate" type="text/markdown">` in the head, an HTML comment at the top of the body, and a line at the foot of the report. The page itself does not link to the data files; the Markdown version does.

## What search engines are given

Every page carries a canonical address, a description, share tags and a share image. An incident page's title and main heading are its main question, and it carries `Article` and breadcrumb structured data with its first-published and last-updated times; the home page names the site. All of it restates what the page shows. `robots.txt` (written by hand) welcomes every crawler and points at the sitemap.

The share image and logo are drawn from `partials/social-card.html`. To redraw them after changing it, with Chrome installed:

```sh
chrome --headless=new --hide-scrollbars --force-device-scale-factor=1 --window-size=1200,630 --screenshot=assets/social-card.png scripts/partials/social-card.html
chrome --headless=new --hide-scrollbars --force-device-scale-factor=1 --window-size=512,512 --screenshot=assets/logo.png "scripts/partials/social-card.html?logo"
```

## partials/head.html

Shared `<head>` snippet inserted verbatim into every generated page. It holds the Google Tag Manager loader for container `GTM-M6WWGDJ5`, which loads only when the page is served from `isitahack.com`, so previews and local builds are not counted as visits. Once that has loaded it adds `assets/track.js`. Edit it here, not in the generated HTML.

## assets/track.js

What readers use, sent to Google Analytics (property `G-1ZB3K94CEC`) with `gtag("event", ...)`. It needs no trigger in Tag Manager. It never changes the page, and a reader who blocks Google never loads it.

| Event | Sent when | Fields |
|---|---|---|
| `section_read` | A section stays in the middle half of the screen for a full second, once per page view | `section`: `answer`, `what-happened`, `sources` and so on |
| `search` | Typing in the home page's search box stops for 1.5 seconds, or a link is clicked first | `search_term`; `search_found`: `yes`, `close` or `no` |
| `follow_click` | A link to the email sign-up is clicked | `click_type`: where on the page; `click_target`: the story, or `daily` |
| `page_click` | Any other link or button is clicked | `click_type`: where on the page; `click_target`: the page, site, section or button |

`section`, `search_found`, `click_type` and `click_target` are registered in Analytics as event-scoped custom dimensions; a new field shows in reports only after it is registered there. A search that looks like an email address, a web address or a phone number is sent as `(removed)`. The script finds parts of the page by class name, so `scripts/tests/track.test.mjs` fails if one it names is no longer in the templates. If what is collected changes, change "What we measure" on the About page with it.

## Page scripts

Small inline scripts, all optional. In the head, one applies a stored light or dark choice before the page paints. At the end of the body, one wires up the theme toggle and marks the section being read in an incident page's contents list. An incident page is one scroll with nothing folded away, so it needs no script to show any part of itself. The home page has its own for search, the kind-of-incident filter and folding long groups, for stepping the front aside while a search is typed, and for showing times as "6 min ago" (without it each time shows its date and clock time). With JavaScript off the toggle stays hidden, the page follows the system theme and every incident is listed.

## Not built yet

- A link checker and Markdown lint (operations manual 7.1).
- A share image per incident; every page uses the site's one for now.
