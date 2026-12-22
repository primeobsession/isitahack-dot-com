/* What readers use, sent to Google Analytics as events. Loaded by scripts/partials/head.html on the live site only, and
   only after Google's own script has loaded, so a blocker that stops one stops both and the page works the same.
   Nothing here changes the page. The events and their fields are listed in scripts/README.md. */
(function () {
  "use strict";
  if (typeof window.gtag !== "function") return;
  function send(name, fields) {
    for (var k in fields) fields[k] = String(fields[k]).slice(0, 100);
    window.gtag("event", name, fields);
  }
  var each = function (selector, fn) { [].forEach.call(document.querySelectorAll(selector), fn); };

  /* section_read: a section stayed in the middle half of the screen for a full second. Once per section per visit to a page. */
  var READ_MS = 1000, sections = new Map();
  function watch(selector, name) { each(selector, function (el) { var n = name(el); if (n && !sections.has(el)) sections.set(el, n); }); }
  function heading(el) { var h = el.querySelector("h1, h2"); return h ? h.textContent.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : ""; }
  watch(".answer-box", function () { return "answer"; });
  watch("section.q[id], section.raw-files[id]", function (el) { return el.id; });
  watch(".home-intro", function () { return "intro"; });
  watch(".sband", function (el) { return "front-" + el.getAttribute("aria-labelledby").replace("sb-", ""); });
  watch(".live", function () { return "live-updates"; });
  watch(".board", function () { return "full-list"; });
  watch(".status-block", function (el) { return el.id || heading(el); });
  watch(".doc-section", function (el) { return el.id || heading(el); });
  if ("IntersectionObserver" in window) {
    var timers = new Map();
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var el = e.target;
        clearTimeout(timers.get(el));
        if (e.isIntersecting) wait(el);
      });
    }, { rootMargin: "-25% 0px -25% 0px" });
    var wait = function (el) {
      timers.set(el, setTimeout(function () {
        if (document.visibilityState !== "visible") return wait(el);
        io.unobserve(el);
        send("section_read", { section: sections.get(el) });
      }, READ_MS));
    };
    sections.forEach(function (name, el) { io.observe(el); });
  }

  /* search: what was typed in the home page's search box, once typing stops. Text that could identify someone is not sent. */
  var find = document.getElementById("find"), typed, last = "";
  function clean(text) {
    var t = text.trim().toLowerCase().replace(/\s+/g, " ");
    return /@|https?:|(\d[ ().-]?){7}/.test(t) ? "(removed)" : t.slice(0, 60);
  }
  function searched() {
    clearTimeout(typed); typed = 0;
    var term = clean(find.value), none = document.querySelector(".board-none"), status = document.getElementById("find-status");
    if (term.length < 2 || term === last) return;
    last = term;
    send("search", { search_term: term, search_found: none && !none.hidden ? "no" : status && /^No exact match/.test(status.textContent) ? "close" : "yes" });
  }
  if (find) find.addEventListener("input", function () { clearTimeout(typed); typed = setTimeout(searched, 1500); });

  /* follow_click and page_click: which links and buttons are used, and where on the page they are. First match wins. */
  var PLACES = [
    [".fcard", "front-card"], [".srow", "front-row"], [".live-list", "live-update"], [".irow", "full-list"],
    [".group-more, .live-more, .sband-more", "show-more"], [".filters", "filter"],
    [".stat", "status-answer"], [".svc", "still-down"], ["#list", "status-list"],
    [".toc", "contents"], [".answer-box", "answer"], [".raw-files, .page-foot", "raw-file"],
    [".row", "claim"], [".source-lines", "source-list"], [".others", "other-incidents"],
    [".follow-cta", "story-top"], [".live-follow", "live-updates"], [".follow-line", "intro"],
    [".site-nav", "menu"], [".site-footer", "footer"],
  ];
  function place(el) { for (var i = 0; i < PLACES.length; i++) if (el.closest(PLACES[i][0])) return PLACES[i][1]; return "other"; }
  document.addEventListener("click", function (e) {
    if (typed) searched();
    var el = e.target.closest && e.target.closest("a[href], button, summary");
    if (!el || el.classList.contains("theme-toggle")) return;
    var url = el.href ? new URL(el.href, location.href) : null;
    if (url && url.hostname === "follow.isitahack.com") return send("follow_click", { click_type: place(el), click_target: url.searchParams.get("story") || "daily" });
    var target = !url ? el.getAttribute("data-type") || el.getAttribute("data-sort") || el.textContent.trim().replace(/\d+/g, "").trim()
      : url.hostname !== location.hostname ? url.hostname.replace(/^www\./, "")
      : url.pathname === location.pathname && url.hash ? url.hash
      : url.pathname.replace(/^.*\/(?=.)/, "").replace(/\.html$/, "") + url.hash;
    send("page_click", { click_type: place(el), click_target: target });
  }, true);
})();
