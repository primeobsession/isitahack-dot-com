# isitahack.com

Public-source fact-checks of security news. Each incident carries a label (Confirmed, Reported, Unverified, Rumor, Debunked, Not established), source links, and a dated update log.

Researched by AI agents from public sources. A person approves only the final verdict. Not endorsed by anyone named on the site.

## How it works

An incident is a folder of typed data: one `incident.json` plus CSV files for its claims, sources, timeline, questions, quotes and update log. AI agents edit the data. A check script validates it. A build script turns it into the page. Nobody edits a page by hand.

```
data/incidents/<slug>/   the data for one incident (the source of truth)
format/                  what every field is for, as JSON Schema and table definitions
scripts/validate.mjs     checks an incident folder; a failed check stops the build
scripts/build.mjs        writes the HTML pages and a Markdown version of each incident
scripts/check.mjs        the one command to run before a hand-off: validate, test, build into _site/
AGENTS.md                the short version of the rules, for agents working here
pages/                   the copy for Home, How it works and About
assets/site.css          one shared stylesheet, light and dark
```

The site is static files served by GitHub Pages. The pages are not kept in this repository: on every push to `main`, `.github/workflows/deploy.yml` runs the check, builds the site into `_site/` and publishes that folder. If a check fails, nothing is published and the site stays as it was.

```sh
node scripts/check.mjs        # validate, test the checks, and build the site into _site/
```

It is plain Node with no dependencies. The same command runs on GitHub for every push and pull request (`.github/workflows/check.yml`). See `format/README.md` for the incident format and `scripts/README.md` for the build.

## Layout

- `data/incidents/<slug>/`: an incident's data, and `raw/` for preserved source material with a sha256 `MANIFEST.txt`.
- `incidents/<slug>.html` and `<slug>.md`: the page and its plain-text version, built from the data.
- `index.json`, `llms.txt`: machine-readable indexes. `robots.txt` and `sitemap.xml`: for search engines.
- `scripts/indexnow.mjs`: after each publish, tells Bing and the other IndexNow search engines which pages changed. It needs the repository secret `INDEXNOW_KEY` and sends nothing without it.

## Status

- The FAA nationwide ground stop (Nov 13, 2026) is the first incident in the typed format: `data/incidents/2026-11-faa-ground-stop/`. It was converted from a hand-written page on Nov 18, 2026; the page's update log says what changed.
- `format/sample/` holds a made-up incident used to test the format. It is never built into the site.

## License

The code, the format and the desk's own text and data in this repository are released under the [MIT License](LICENSE).

Pictures are the exception. A photograph, logo or screenshot under `data/incidents/<slug>/images/` belongs to whoever made it and keeps its own licence, which is recorded with its credit and source page in that incident's `incident.json` (`lead_image`). The MIT License does not cover them. Quoted statements and source material under `raw/` remain their authors'.
