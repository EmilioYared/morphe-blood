// Philos, ported into the Blood frontend (2026-12-27), after apps/web/src/components/philos/*: the same markup and
// class names, drawn by the app's own compiled stylesheet (philos-app.css, vendored by vendor-philos.sh), and the same
// rules for what each part shows. Phase 1: the frame, the console, home with today. The rest comes place by place.
const $ = (sel, root = document) => root.querySelector(sel);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "style" && typeof v === "object") for (const [p, q] of Object.entries(v)) e.style.setProperty(p, q);
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
};
const STAGE_COLOUR = ["var(--ph-cyan)", "var(--ph-orange)", "var(--ph-yellow)", "var(--ph-green)"];
const STAGES = ["convert", "prepare", "tutor", "notes"];
const KINDS = ["book", "hybrid", "playlist", "repository", "site"];

// ---- the page's frame (PhilosShell): the whole window, never scrolled; the console at its foot
document.documentElement.setAttribute("data-frontend", "philos");
document.documentElement.setAttribute("data-theme", "dark");
for (const l of [...document.querySelectorAll('link[rel="stylesheet"]')]) l.remove();
document.head.append(h("link", { rel: "stylesheet", href: "/static/philos-app.css" }));
document.title = "MORPHE";
document.body.className = "";
document.body.replaceChildren(h("div", { class: "fb fn philos", "data-area": "sources" },
  h("div", { class: "ph-frame" }, h("div", { class: "fb-screen fn-sheet ph-pane", id: "ph-pane", tabindex: "-1" }), h("div", { class: "ph-console", id: "ph-console", "data-app-bar": "" }))));

// ---- addresses: Philos's paths, kept after the #
const href = (path) => "#" + path;
const here = () => { const raw = location.hash.slice(1) || "/"; const [p, q = ""] = raw.split("?"); return { path: p || "/", params: new URLSearchParams(q) }; };
const go = (path) => { location.hash = path; };
const link = (path, attrs, ...kids) => h("a", { href: href(path), ...attrs }, ...kids);

// ---- the sources' index (lib/philos.ts sourceIndex, lib/sourcesearch.ts)
let index = null;
const reachedOf = (s) => s.stages.filter(Boolean).length;
const lower = (s) => s.title.toLowerCase();
const SORTS = {
  recent: (a, b) => b.folder_last - a.folder_last || reachedOf(b) - reachedOf(a) || lower(a).localeCompare(lower(b)),
  progress: (a, b) => reachedOf(b) - reachedOf(a) || b.folder_last - a.folder_last || lower(a).localeCompare(lower(b)),
  name: (a, b) => lower(a).localeCompare(lower(b)),
};
function searchSources(all, opts = {}) {
  let kind = null, stage = null; const words = [];
  for (const t of (opts.q || "").toLowerCase().split(/\s+/).filter(Boolean)) {
    const m = t.match(/^(\w+):(.*)$/);
    if (m) { if (m[1] === "kind" && KINDS.includes(m[2]) && !kind) kind = m[2]; else if (m[1] === "stage" && [...STAGES, "new", "started"].includes(m[2])) stage = m[2]; continue; }
    if (KINDS.includes(t) && !kind) { kind = t; continue; }
    words.push(t);
  }
  if (opts.kind !== undefined) kind = opts.kind || null;
  if (opts.stage !== undefined) stage = opts.stage || null;
  const stageOk = (s) => !stage || (stage === "new" ? s.folder_last === 0 : stage === "started" ? s.folder_last > 0 : s.stages[STAGES.indexOf(stage)]);
  const scoreOf = (s) => { const t = lower(s); let n = 0; for (const w of words) { const i = t.indexOf(w); if (i < 0) return -1; n += i === 0 ? 3 : t[i - 1] === " " ? 2 : 1; } return n; };
  let hits = all.map((s) => ({ s, sc: scoreOf(s) })).filter((x) => x.sc >= 0 && stageOk(x.s));
  const kinds = {}; for (const x of hits) kinds[x.s.kind] = (kinds[x.s.kind] || 0) + 1;
  if (kind) hits = hits.filter((x) => x.s.kind === kind);
  const sort = opts.sort || (words.length ? "relevance" : "recent");
  if (sort === "relevance" && words.length) hits.sort((a, b) => b.sc - a.sc || b.s.folder_last - a.s.folder_last || lower(a.s).localeCompare(lower(b.s)));
  else hits.sort((a, b) => (SORTS[sort] || SORTS.recent)(a.s, b.s));
  const limit = Math.max(0, Math.min(500, opts.limit ?? 50)), offset = opts.offset ?? 0;
  return { total: hits.length, kinds, items: hits.slice(offset, offset + limit).map((x) => x.s) };
}
async function loadIndex() { const r = await fetch("/api/philos/index"); index = await r.json(); return index; }

// ---- the console (Console.tsx)
const AREAS = [
  { href: "/", label: "Home", words: "start sources" },
  { href: "/tree", label: "Tree", words: "prerequisites roadmap concepts what it rests on" },
  { href: "/today", label: "Today", words: "day list tasks" },
  { href: "/graph", label: "Graph", words: "notes tree" },
  { href: "/cards", label: "Cards", words: "review due" },
  { href: "/roadmap", label: "Roadmap", words: "north star" },
];
const PLACES = [
  ...AREAS,
  { href: "/sources", label: "Every source", words: "all sources list library browse search filter" },
  { href: "/graph?view=diagrams", label: "Diagrams", words: "formal lean nodes" },
  { href: "/graph?view=correspondences", label: "Correspondences", words: "discover dual" },
  { href: "/new", label: "Add a source", words: "new book paper playlist repository document" },
  { href: "/how#tour", label: "Tutorial", words: "tour walkthrough guide stages help" },
  { href: "/control", label: "Settings", words: "fonts" },
  { href: "/sandbox", label: "Sandbox", words: "workflows measure local model" },
  { href: "/how", label: "How it works", words: "help architecture" },
];
const score = (q, it) => {
  if (!q) return 1;
  const hay = `${it.label} ${it.words ?? ""} ${it.hint ?? ""}`.toLowerCase(), label = it.label.toLowerCase();
  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!toks.every((t) => hay.includes(t))) return 0;
  return (label.startsWith(toks[0]) ? 4 : 0) + (label.includes(q.toLowerCase()) ? 2 : 0) + 1 / (1 + label.length / 40);
};
const switchFrontend = (to) => { try { localStorage.setItem("morphe-frontend", to); } catch {} location.hash = location.hash || "#/"; location.reload(); };

const con = { q: "", focus: false, at: 0, found: [] };
function consoleItems() {
  const out = [];
  const k = con.q.trim();
  const found = index ? searchSources(index.sources, { q: k, limit: 8 }) : null;
  for (const s of found?.items ?? []) out.push({ label: s.title, kind: "source", hint: s.kind, words: k, href: `/books/${encodeURIComponent(s.slug)}` });
  if (found && found.total > found.items.length) out.push({ label: `every match: ${found.total.toLocaleString()} sources`, kind: "source", hint: "open the list, with filters", words: k, href: `/sources${k ? `?q=${encodeURIComponent(k)}` : ""}` });
  for (const p of PLACES) out.push({ label: p.label, kind: "place", words: p.words, href: p.href });
  out.push({ label: "blood", kind: "command", hint: "switch to the Blood frontend", words: "frontend switch look theme blood dark", act: () => switchFrontend("blood") });
  return out;
}
function consoleFound() {
  const k = con.q.trim(), items = consoleItems();
  const scored = items.map((it, i) => ({ it, i, s: score(k, it) })).filter((x) => x.s > 0);
  if (k) scored.sort((a, b) => b.s - a.s || a.i - b.i);
  return scored.slice(0, k ? 12 : 14).map((x) => x.it);
}
function crumbsNow() {
  const { path } = here();
  const crumbs = [{ label: "philos", href: "/" }];
  const area = PLACES.find((p) => (p.href === "/" ? path === "/" : path.startsWith(p.href.split("?")[0].split("#")[0]))) ?? null;
  if (area && area.href !== "/") crumbs.push({ label: area.label.toLowerCase() });
  else if (path === "/") crumbs.push({ label: "home" });
  else if (path.startsWith("/books/")) crumbs.push({ label: "sources", href: "/sources" }, { label: decodeURIComponent(path.slice(7)) });
  return crumbs;
}
function drawConsole() {
  const c = $("#ph-console");
  const open = con.focus;
  c.className = `ph-console${open ? " open" : ""}`;
  const input = $("#ph-input") || h("input", {
    id: "ph-input", placeholder: "a source, a place, a command…", "aria-label": "Console: where to go or what to do", spellcheck: "false", autocomplete: "off",
    oninput: (e) => { con.q = e.target.value; con.at = 0; drawConsole(); },
    onfocus: () => { con.focus = true; con.at = 0; drawConsole(); },
    onblur: () => { con.focus = false; drawConsole(); },
    onkeydown: (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); con.at = Math.min(con.found.length - 1, con.at + 1); drawConsole(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); con.at = Math.max(0, con.at - 1); drawConsole(); }
      else if (e.key === "Enter") { e.preventDefault(); act(con.found[con.at]); }
      else if (e.key === "Escape") { e.preventDefault(); con.q = ""; e.target.value = ""; e.target.blur(); }
      else if (e.key === "Tab" && con.found[con.at]) { e.preventDefault(); con.q = con.found[con.at].label; e.target.value = con.q; drawConsole(); }
    },
  });
  con.found = open ? consoleFound() : [];
  const list = open ? h("ol", { class: "ph-console-list", role: "listbox", "aria-label": "Where to go, what to do" },
    con.found.map((it, i) => h("li", { role: "option", "aria-selected": String(i === con.at), class: i === con.at ? "on" : "",
      onmousedown: (e) => { e.preventDefault(); act(it); }, onmouseenter: () => { con.at = i; drawConsole(); } },
    h("span", { class: `ph-k ph-k-${it.kind}` }, it.kind), h("b", {}, it.label), it.hint ? h("span", { class: "ph-console-hint" }, it.hint) : null)),
    con.found.length ? null : h("li", { class: "ph-console-none" }, `nothing matches “${con.q}”`)) : null;
  const crumbs = crumbsNow();
  const nav = h("nav", { class: "ph-crumbs", "aria-label": "Where you are" }, crumbs.map((cr, i) => h("span", {}, i > 0 ? h("i", { "aria-hidden": "true" }, "/") : null,
    cr.href && i < crumbs.length - 1 ? link(cr.href, {}, cr.label) : h("span", { class: i === crumbs.length - 1 ? "here" : "" }, cr.label))));
  // the prompt and the keys are made once and never moved, so the input keeps its focus while the rest redraws
  let prompt = $("#ph-prompt"), keys = $(".ph-console-keys", c);
  if (!prompt) {
    prompt = h("label", { class: "ph-prompt", id: "ph-prompt" }, h("span", { "aria-hidden": "true" }, "›"), input);
    keys = h("span", { class: "ph-console-keys" }, h("kbd", {}, "/"), " type · ", h("kbd", {}, "shift 1–5"), " areas");
    c.append(prompt, keys);
  }
  c.querySelector(".ph-console-list")?.remove();
  c.querySelector(".ph-crumbs")?.remove();
  c.insertBefore(nav, prompt);
  if (list) c.insertBefore(list, nav);
  if (open) c.querySelector("li.on")?.scrollIntoView({ block: "nearest" });
}
function act(it) {
  if (!it) return;
  con.q = ""; const i = $("#ph-input"); if (i) { i.value = ""; i.blur(); }
  if (it.act) it.act(); else if (it.href) go(it.href);
}
addEventListener("keydown", (e) => {
  const typing = e.target?.closest?.("input, textarea, select, [contenteditable='true']");
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#ph-input")?.focus(); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/" || e.key === ":") { e.preventDefault(); $("#ph-input")?.focus(); return; }
  const digit = /^Digit([1-5])$/.exec(e.code);
  if (digit && e.shiftKey) { e.preventDefault(); go(AREAS[Number(digit[1]) - 1].href); }
});

// ---- home (views/Home.tsx)
const ago = (ms) => { const d = Math.floor((Date.now() - ms) / 86_400_000); return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 30 ? `${d} days ago` : `${Math.floor(d / 30)} mo ago`; };
const HOME_STAGES = [
  { n: 101, name: "Convert", line: "readable text" },
  { n: 102, name: "Prepare", line: "cut into units" },
  { n: 103, name: "Tutor", line: "taught, unit by unit" },
  { n: 104, name: "Notes", line: "what was learnt, kept" },
];
function row(s) {
  const frac = s.units ? s.sat / s.units : 0;
  const slug = encodeURIComponent(s.slug);
  return h("li", { class: "ph-row" },
    h("span", { class: "ph-pips", "aria-label": "convert, prepare, tutor, notes" }, s.stages.map((on, i) => h("i", { style: on ? { background: STAGE_COLOUR[i] } : null }))),
    link(`/books/${slug}`, { class: "ph-row-title" }, h("b", {}, s.title), h("small", {}, `${s.kind}${s.last ? ` · sat ${ago(s.last)}` : ""}${s.stages[3] ? " · notes kept" : ""}`)),
    h("span", { class: "ph-row-prog", title: `${s.sat} of ${s.units} units sat` }, h("span", { class: "ph-row-bar" }, h("i", { style: { width: `${frac * 100}%` } })), h("small", {}, s.units ? `${s.sat}/${s.units}` : "not cut")),
    link(s.units ? `/books/${slug}?ch=tutor` : `/books/${slug}?ch=prepare`, { class: s.last ? "ph-go" : "ph-go ph-go-quiet" }, s.last ? "Continue" : s.units ? "Start" : "Prepare"));
}
async function home(pane) {
  const ix = index || await loadIndex();
  const all = ix.sources, total = all.length;
  const reached = STAGES.map((_, i) => all.reduce((n, s) => n + (s.stages[i] ? 1 : 0), 0));
  const recentQ = searchSources(all, { stage: "started", sort: "recent", limit: 30 });
  const recent = [...recentQ.items].sort((a, b) => b.last - a.last), started = recentQ.total;
  const ready = searchSources(all, { stage: "new", sort: "progress", limit: 12 }).items;
  const due = ix.due, cards = ix.cards, notes = ix.notes;
  const todayBody = h("div", { class: "ph-home-today-body" });
  pane.replaceChildren(h("main", { class: "ph-home" },
    h("section", { class: "ph-panel ph-home-flow", "aria-label": "Where every source stands" },
      h("div", { class: "ph-panel-head" }, h("span", { class: "ph-n" }, "FIG. 1"), " Where every source stands"),
      h("div", { class: "ph-funnel" }, HOME_STAGES.map((st, i) => h("div", { class: "ph-funnel-st", style: { "--c": STAGE_COLOUR[i] } },
        h("span", { class: "ph-funnel-n" }, String(st.n)), h("b", {}, st.name),
        h("span", { class: "ph-funnel-count" }, reached[i].toLocaleString(), h("small", {}, `/${total.toLocaleString()}`)),
        h("span", { class: "ph-funnel-bar" }, h("i", { style: { width: `${(reached[i] / Math.max(1, total)) * 100}%` } })),
        h("span", { class: "ph-funnel-line" }, st.line),
        i < HOME_STAGES.length - 1 ? h("span", { class: "ph-arrow", "aria-hidden": "true" }, "→") : null)))),
    h("section", { class: "ph-panel ph-home-cards", "aria-label": "Cards" },
      h("div", { class: "ph-panel-head" }, h("span", { class: "ph-n" }, "105"), " Review"),
      link("/cards", { class: "ph-due" }, h("span", { class: "ph-due-n", style: due ? { color: "var(--ph-orange)" } : null }, String(due)),
        h("span", {}, h("b", {}, due === 1 ? "card is" : "cards are", " due"), h("small", {}, `of ${cards} · asked again before you forget`)), h("span", { class: "ph-go" }, due ? "Review →" : "Look →")),
      link("/graph", { class: "ph-due" }, h("span", { class: "ph-due-n", style: { color: "var(--ph-green)" } }, String(notes)),
        h("span", {}, h("b", {}, "notes kept"), h("small", {}, "across every source · the graph")), h("span", { class: "ph-go ph-go-quiet" }, "Graph →"))),
    h("section", { class: "ph-panel ph-home-continue", "aria-label": "Pick up where you left off" },
      h("div", { class: "ph-panel-head" }, h("span", { class: "ph-n" }, "103"), " Pick up where you left off",
        h("span", { class: "ph-panel-meta" }, `${started.toLocaleString()} in progress · ${(total - started).toLocaleString()} not started`),
        link("/sources", { class: "ph-go ph-go-quiet ph-head-act" }, "every source →"), link("/new", { class: "ph-go ph-go-quiet ph-head-act" }, "+ add")),
      h("ol", { class: "ph-continue" }, recent.map(row),
        started > recent.length ? h("li", { class: "ph-continue-rule" }, link("/sources?stage=started", { class: "ph-label" }, `ALL ${started.toLocaleString()} IN PROGRESS →`)) : null,
        ready.length > 0 ? h("li", { class: "ph-continue-rule" }, link("/sources?stage=new&sort=progress", { class: "ph-label" }, `READY TO START · ${(total - started).toLocaleString()} →`)) : null,
        ready.map(row))),
    h("section", { class: "ph-panel ph-home-today", "aria-label": "Today" },
      h("div", { class: "ph-panel-head" }, h("span", { class: "ph-n" }, "106"), " Today", link("/today", { class: "ph-panel-meta" }, "open the day →")),
      todayBody)));
  today(todayBody, false);
}

// ---- today (components/Today.tsx)
const SIZE_NAMES = { 1: "small", 2: "medium", 3: "big" };
const STOPS = ["orange", "rose", "violet", "blue", "cyan", "green"];
const place = (i, n) => `var(--d-${STOPS[Math.min(Math.floor((Math.max(i, 0) / Math.max(n, 1)) * STOPS.length), STOPS.length - 1)]})`;
const localDate = (d = new Date()) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const dayBefore = (date) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
const pointsOf = (tasks) => tasks.reduce((n, t) => n + (t.done ? t.size : 0), 0);
function streakOf(days, todayD) { let at = (days.get(todayD)?.done ?? 0) > 0 ? todayD : dayBefore(todayD); let n = 0; while ((days.get(at)?.done ?? 0) > 0) { n += 1; at = dayBefore(at); } return n; }
function bestStreak(days) {
  const done = new Set(days.filter((d) => d.done > 0).map((d) => d.date)); let best = 0;
  for (const date of done) { if (done.has(dayBefore(date))) continue; let n = 0, at = date; while (done.has(at)) { n += 1; const d = new Date(`${at}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); at = d.toISOString().slice(0, 10); } best = Math.max(best, n); }
  return best;
}
function linkLabel(text) {
  if (!/^https?:\/\/\S+$/.test(text.trim())) return null;
  try { const u = new URL(text.trim()); const tail = u.pathname.split("/").filter(Boolean).slice(-2).join("/"); return { href: u.href, label: `${u.host.replace(/^www\./, "")}${tail ? ` / ${decodeURIComponent(tail)}` : ""}` }; } catch { return null; }
}
function pageNumbers(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = new Set([1, pages, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((n) => keep.add(n));
  if (page >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((n) => keep.add(n));
  const out = []; let last = 0;
  for (const n of [...keep].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b)) { if (n - last > 1) out.push("gap"); out.push(n); last = n; }
  return out;
}
function pager(page, pages, first, last, total, what, goTo) {
  if (pages <= 1) return null;
  return h("nav", { class: "fn-pager", "aria-label": `Pages of ${what}` },
    h("button", { type: "button", class: "fn-pg fn-pg-step", disabled: page <= 1, onclick: () => goTo(page - 1), title: "Previous page (, or Page Up)" }, "‹ Previous"),
    h("span", { class: "fn-pg-nums" }, pageNumbers(page, pages).map((n) => n === "gap" ? h("span", { class: "fn-pg-gap", "aria-hidden": "true" }, "…")
      : h("button", { type: "button", class: "fn-pg fn-pg-n", "aria-current": n === page ? "page" : null, "aria-label": `Page ${n}`, onclick: () => goTo(n) }, String(n)))),
    h("button", { type: "button", class: "fn-pg fn-pg-step", disabled: page >= pages, onclick: () => goTo(page + 1), title: "Next page (. or Page Down)" }, "Next ›"),
    h("span", { class: "fn-pg-of", "aria-live": "polite", title: `${first}–${last} of ${total} ${what}` }, "page ", h("b", {}, String(page)), ` of ${pages}`, h("span", { class: "fn-pg-range" }, ` · ${first}–${last} of ${total}`)));
}
const WEEKS = 12, ROW_PX = 48, PAGER_ROOM = 64;
function today(root, titled = true) {
  const t = { state: null, error: null, text: "", size: 1, burst: null, page: Number(here().params.get("tp") || 1), per: titled ? 5 : 3 };
  const todayD = localDate();
  const send = async (body) => {
    t.error = null;
    try {
      const r = await fetch("/api/today", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: todayD, ...body }) });
      const d = await r.json();
      if (d.error) t.error = d.error; else t.state = d;
      draw(); return !d.error;
    } catch (e) { t.error = String(e); draw(); return false; }
  };
  const fit = () => { // useRowsThatFit: as many rows as the panel shows below the list, never fewer than the minimum
    const list = root.querySelector(".td-list"); if (!list) return;
    const box = root.closest(".ph-home-today-body") || root.closest(".ph-pane") || document.documentElement;
    const room = box.getBoundingClientRect().bottom - list.getBoundingClientRect().top - PAGER_ROOM;
    const rows = Math.max(titled ? 5 : 3, Math.floor(room / ROW_PX));
    if (rows !== t.per) { t.per = rows; draw(); }
  };
  function draw() {
    if (!t.state) { root.replaceChildren(h("div", { class: "td" }, h("p", { class: "td-dim" }, t.error ?? "Reading today…"))); return; }
    const s = t.state, byDate = new Map(s.days.map((d) => [d.date, d]));
    const done = s.tasks.filter((x) => x.done).length, total = s.tasks.length, pts = pointsOf(s.tasks);
    const run = streakOf(byDate, todayD), best = bestStreak(s.days), cleared = total > 0 && done === total;
    const ordered = [...s.tasks.map((x, i) => ({ x, i })).filter((o) => !o.x.done), ...s.tasks.map((x, i) => ({ x, i })).filter((o) => o.x.done)];
    const pages = Math.max(1, Math.ceil(ordered.length / t.per)), cur = Math.min(Math.max(1, t.page), pages);
    const add = async () => {
      if (!t.text.trim()) { root.querySelector(".td-input")?.focus(); return; }
      const before = new Set(s.tasks.map((x) => x.id));
      if (await send({ action: "add", text: t.text, size: t.size })) {
        t.text = "";
        const ord = [...t.state.tasks.filter((x) => !x.done), ...t.state.tasks.filter((x) => x.done)], at2 = ord.findIndex((x) => !before.has(x.id));
        if (at2 >= 0) t.page = Math.floor(at2 / t.per) + 1;
        draw();
      }
    };
    const cells = []; const end = new Date(`${todayD}T12:00:00Z`), start = new Date(end); start.setUTCDate(start.getUTCDate() - (WEEKS * 7 - 1));
    for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) { const date = d.toISOString().slice(0, 10); cells.push({ date, day: byDate.get(date) }); }
    const bestPts = Math.max(1, ...cells.map((c) => c.day?.points ?? 0));
    const input = h("input", { class: "td-input", value: t.text, placeholder: "What do you want to get done today?", "aria-label": "New task", maxlength: "200", oninput: (e) => { t.text = e.target.value; } });
    root.replaceChildren(h("div", { class: `td td-paged${cleared ? " cleared" : ""}` },
      h("header", { class: "td-head" }, h("div", {}, titled ? h("h1", {}, "Today") : null,
        h("p", { class: titled ? "td-dim" : "td-date" }, new Date(`${todayD}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }))),
        h("dl", { class: "td-score" },
          h("div", {}, h("dt", {}, "Done"), h("dd", {}, String(done), h("span", {}, `/${total}`))),
          h("div", {}, h("dt", {}, "Points"), h("dd", {}, String(pts))),
          h("div", {}, h("dt", {}, "Streak"), h("dd", {}, String(run), h("span", {}, ` day${run === 1 ? "" : "s"}`))),
          h("div", {}, h("dt", {}, "Best"), h("dd", {}, String(best))))),
      s.leftover ? h("p", { class: "td-carry" }, `${s.leftover.count} unfinished from ${s.leftover.date}. `, h("button", { class: "tap", onclick: () => send({ action: "carry" }) }, "Bring them to today")) : null,
      h("form", { class: "td-add", onsubmit: (e) => { e.preventDefault(); add(); } }, input,
        h("div", { class: "td-sizes", role: "radiogroup", "aria-label": "How big is it" }, [1, 2, 3].map((z) => h("button", {
          type: "button", role: "radio", "aria-checked": String(t.size === z), class: `td-size s${z}`, onclick: () => { t.size = z; draw(); }, title: `${SIZE_NAMES[z]}, ${z} point${z === 1 ? "" : "s"}`,
        }, h("span", { class: "td-pips", "aria-hidden": "true" }, Array.from({ length: z }, () => h("i"))), SIZE_NAMES[z]))),
        h("button", { class: "fn-btn fn-btn-main td-go", type: "submit" }, "Add")),
      t.error ? h("p", { class: "cg-warn", role: "alert" }, t.error) : null,
      total === 0 ? h("div", { class: "td-empty td-empty-art" }, h("p", {}, "Nothing on today's list yet. Add the first thing above."))
        : [h("ol", { class: "td-list" }, ordered.slice((cur - 1) * t.per, cur * t.per).map(({ x, i }) => {
          const ln = linkLabel(x.text);
          return h("li", { class: `${x.done ? "done" : ""}${t.burst === x.id ? " burst" : ""}`, style: { "--c": place(i, Math.max(total, 1)) } },
            h("button", { class: "td-check", role: "checkbox", "aria-checked": String(x.done), "aria-label": x.done ? `Mark "${x.text}" not done` : `Mark "${x.text}" done`,
              onclick: () => { if (!x.done) { t.burst = x.id; setTimeout(() => { t.burst = null; draw(); }, 700); } send({ action: "toggle", id: x.id }); } }),
            ln ? h("a", { class: "td-text td-link", href: ln.href, target: "_blank", rel: "noreferrer", title: ln.href }, ln.label) : h("span", { class: "td-text", title: x.text }, x.text),
            x.from && !x.from.startsWith("moved:") ? h("span", { class: "td-from mono", title: `Brought over from ${x.from}` }, `from ${x.from.slice(5)}`) : null,
            h("span", { class: "td-pips", title: `${SIZE_NAMES[x.size]}, ${x.size} point${x.size === 1 ? "" : "s"}` }, Array.from({ length: x.size }, () => h("i"))),
            h("button", { class: "td-x", "aria-label": `Remove "${x.text}"`, title: "Remove", onclick: () => send({ action: "remove", id: x.id }) }, "×"));
        })), pager(cur, pages, (cur - 1) * t.per + 1, Math.min(cur * t.per, total), total, total === 1 ? "task" : "tasks", (n) => { t.page = Math.min(Math.max(1, n), pages); draw(); })],
      h("details", { class: "td-field", open: true }, h("summary", {}, "The garden"), h("canvas", { class: "td-garden", role: "img", "aria-label": "Today's field" }),
        h("p", { class: "td-dim td-legend" }, "Finishing a task plants a pattern: a small one a block that stays, a medium one a blinker, a big one a glider that travels. ", cleared ? "Everything is done for today." : "")),
      h("section", { class: "td-history" }, h("h2", {}, `The last ${WEEKS} weeks`),
        h("div", { class: "td-weeks", role: "img", "aria-label": `The last ${WEEKS} weeks, one pixel a day.` }, cells.map(({ date, day }) => h("i", {
          title: day ? `${date}: ${day.done} of ${day.total} done, ${day.points} points` : date, class: date === todayD ? "now" : null,
          style: day?.points ? { background: place(Math.min(day.points, bestPts) - 1, bestPts) } : null }))),
        h("p", { class: "td-dim" }, "One pixel a day, coloured by how many points it earned."))));
    requestAnimationFrame(fit);
  }
  addEventListener("keydown", (e) => { // , and . turn the page (and Page Up/Down inside the panel)
    if (!root.isConnected || !t.state) return;
    const inside = root.contains(e.target);
    const loose = !titled && (e.target === document.body || e.target === document.documentElement || e.target?.classList?.contains("fn-sheet"));
    if ((!inside && !loose) || e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.("input, textarea, select")) return;
    const d = e.key === "," || (inside && e.key === "PageUp") ? -1 : e.key === "." || (inside && e.key === "PageDown") ? 1 : 0;
    if (!d) return;
    e.preventDefault(); t.page = Math.max(1, t.page + d); draw();
  });
  draw();
  fetch(`/api/today/${todayD}`).then((r) => r.json()).then((d) => { if (d.error) t.error = d.error; else t.state = d; draw(); }).catch((e) => { t.error = String(e); draw(); });
}


// ---- every source (SourceBrowser.tsx): search, filters, sort; only the rows on screen are drawn
const ROW = 40;
const STAGE_CHIPS = [{ id: "", label: "any stage" }, { id: "new", label: "not started" }, { id: "started", label: "in progress" }, { id: "prepare", label: "cut into units" }];
const BROWSE_SORTS = [{ id: "", label: "best first" }, { id: "recent", label: "last sat" }, { id: "name", label: "name" }, { id: "progress", label: "furthest along" }];
const satAgo = (ms) => { if (!ms) return "never sat"; const d = Math.floor((Date.now() - ms) / 86_400_000); return d <= 0 ? "sat today" : d === 1 ? "sat yesterday" : d < 30 ? `sat ${d} days ago` : `sat ${Math.floor(d / 30)} mo ago`; };
async function sources(pane) {
  const ix = index || await loadIndex();
  const p = here().params;
  const query = { q: p.get("q") || "", kind: p.get("kind") || "", stage: p.get("stage") || "", sort: p.get("sort") || "" };
  let result = null, ms = null, at = 0;
  const q = h("input", { class: "ph-browse-q", autofocus: true, value: query.q, placeholder: "search by name; a kind as a word filters (paper quantum), stage:notes too", "aria-label": "Search sources", spellcheck: "false" });
  const sort = h("select", { "aria-label": "Sort" }, BROWSE_SORTS.map((s) => h("option", { value: s.id, selected: s.id === query.sort }, s.label)));
  const count = h("span", { class: "ph-browse-count" });
  const filters = h("div", { class: "ph-browse-filters" });
  const inner = h("div", { style: { position: "relative" } });
  const box = h("div", { class: "ph-browse-list", role: "listbox", "aria-label": "Sources", tabindex: "0" }, inner);
  const run = () => {
    const t = performance.now();
    result = searchSources(ix.sources, { q: query.q, kind: query.kind, stage: query.stage, sort: query.sort || undefined, limit: 500 });
    ms = Math.round(performance.now() - t);
    const keep = new URLSearchParams(); for (const k of ["q", "kind", "stage", "sort"]) if (query[k]) keep.set(k, query[k]);
    history.replaceState(null, "", `#/sources${keep.toString() ? "?" + keep : ""}`);
  };
  const set = (patch) => { Object.assign(query, patch); at = 0; box.scrollTop = 0; run(); draw(); };
  const open = (it) => it && go(`/books/${encodeURIComponent(it.slug)}`);
  function rows() {
    const total = result.total, top = box.scrollTop, height = box.clientHeight || 600;
    const from = Math.max(0, Math.floor(top / ROW) - 20), to = Math.min(total, Math.ceil((top + height) / ROW) + 20);
    inner.style.height = `${total * ROW}px`;
    inner.replaceChildren(...Array.from({ length: Math.max(0, to - from) }, (_, k) => {
      const i = from + k, it = result.items[i];
      return h("div", { class: `ph-brow${i === at ? " on" : ""}`, style: { top: `${i * ROW}px`, height: `${ROW}px` }, role: "option", "aria-selected": String(i === at), onmouseenter: () => { at = i; rows(); } },
        ...(it ? [h("span", { class: "ph-pips", "aria-label": "convert, prepare, tutor, notes" }, it.stages.map((on, j) => h("i", { style: on ? { background: STAGE_COLOUR[j] } : null }))),
          link(`/books/${encodeURIComponent(it.slug)}`, { class: "ph-brow-title" }, it.title), h("span", { class: "ph-brow-kind" }, it.kind), h("span", { class: "ph-brow-last" }, satAgo(it.folder_last)),
          link(`/books/${encodeURIComponent(it.slug)}?ch=${it.folder_last ? "tutor" : it.stages[1] ? "tutor" : "prepare"}`, { class: "ph-brow-go" }, it.folder_last ? "continue" : it.stages[1] ? "start" : "prepare")]
          : [h("span", { class: "ph-brow-wait" })]));
    }));
    box.querySelector(".ph-browse-none")?.remove();
    if (total === 0) box.append(h("p", { class: "ph-browse-none" }, "No source matches. Try fewer words, or another kind."));
  }
  function draw() {
    const kindList = Object.entries(result.kinds).sort((a, b) => b[1] - a[1]), shown = Object.values(result.kinds).reduce((n, k) => n + k, 0);
    count.replaceChildren(h("b", {}, result.total.toLocaleString()), ` of ${ix.sources.length.toLocaleString()}`, ms !== null ? h("small", {}, ` · ${ms} ms`) : null);
    filters.replaceChildren(h("button", { class: !query.kind ? "on" : "", onclick: () => set({ kind: "" }) }, "every kind ", h("small", {}, shown.toLocaleString())),
      ...kindList.map(([k, n]) => h("button", { class: query.kind === k ? "on" : "", onclick: () => set({ kind: query.kind === k ? "" : k }) }, `${k} `, h("small", {}, n.toLocaleString()))),
      h("span", { class: "ph-browse-sep" }),
      ...STAGE_CHIPS.map((c) => h("button", { class: query.stage === c.id ? "on" : "", onclick: () => set({ stage: c.id }) }, c.label)));
    rows();
  }
  let wait = 0;
  q.addEventListener("input", () => { clearTimeout(wait); wait = setTimeout(() => set({ q: q.value }), q.value ? 90 : 0); });
  sort.addEventListener("change", () => set({ sort: sort.value }));
  box.addEventListener("scroll", rows, { passive: true });
  const main = h("main", { class: "ph-browse", onkeydown: (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); at = Math.max(0, Math.min(result.total - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
      if (at * ROW < box.scrollTop || (at + 1) * ROW > box.scrollTop + box.clientHeight) box.scrollTop = at * ROW - box.clientHeight / 2;
      rows();
    } else if (e.key === "Enter" && e.target !== q) open(result.items[at]);
    else if (e.key === "Enter" && e.target === q) { e.preventDefault(); open(result.items[at]); }
  } }, h("div", { class: "ph-browse-top" }, q, sort, count), filters, box);
  pane.replaceChildren(main);
  run(); draw(); q.focus();
  new ResizeObserver(rows).observe(box);
}

// ---- the places not yet ported: said plainly, in Philos's own panel
function notYet(pane, what) {
  pane.replaceChildren(h("main", { class: "ph-home", style: { display: "block" } }, h("section", { class: "ph-panel" },
    h("div", { class: "ph-panel-head" }, h("span", { class: "ph-n" }, "…"), ` ${what}`),
    h("p", { style: { padding: "12px", margin: "0", color: "var(--ph-dim)" } }, "Not ported to the Blood frontend yet: it comes in a later phase of the port. ", link("/", {}, "Home →")))));
}

// ---- the router
async function render() {
  const pane = $("#ph-pane"), { path } = here();
  con.q = ""; drawConsole();
  if (path === "/") await home(pane);
  else if (path === "/sources") await sources(pane);
  else notYet(pane, (PLACES.find((p) => path.startsWith(p.href.split("?")[0])) || { label: path })?.label || path);
  drawConsole();
}
addEventListener("hashchange", render);
loadIndex().then(render).catch(() => render());
