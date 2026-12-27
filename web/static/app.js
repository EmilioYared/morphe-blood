// The tree page: data from /api/tree, layout and reach from graph.wasm (Blood), drawing on a canvas.
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const C = { text: css("--text"), dim: css("--dim"), faint: css("--faint"), hair: css("--hair"), cyan: css("--cyan"), yellow: css("--yellow"),
  green: css("--green"), red: css("--red"), pink: css("--pink"), violet: css("--violet"), orange: css("--orange"), bg: css("--bg") };
const SRC_COLOURS = [C.violet, C.pink, C.orange];
const SRC_CLASS = ["c-violet", "c-pink", "c-orange"];
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const $ = (id) => document.getElementById(id);
const canvas = $("tree"), ctx = canvas.getContext("2d");
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === "class" ? (e.className = v) : k.startsWith("on") ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v);
  for (const k of kids) e.append(k);
  return e;
};
const short = (s) => s.replace(/^Internship /, "").replace(/-the-complete-explanation$/, "").replace(/ - .*$/, "");

// ---- data and layout
const data = await (await fetch("/api/tree")).json();
const nodes = data.nodes, n = nodes.length;
const at = new Map(nodes.map((d, i) => [d.id, i]));
const pairs = [];
for (const [a, b] of data.edges) if (at.has(a) && at.has(b)) pairs.push(at.get(a), at.get(b));
const sources = [...new Set(nodes.map((d) => d.src || "?"))].sort((a, b) => nodes.filter((d) => d.src === b).length - nodes.filter((d) => d.src === a).length);
const srcIx = new Map(sources.map((s, i) => [s, i]));

const { instance } = await WebAssembly.instantiate(await (await fetch("/static/graph.wasm")).arrayBuffer(), { env: new Proxy({}, { get: () => () => 0 }) });
const wx = instance.exports;
wx.__wasm_call_ctors?.();
const ePtr = wx.blood_alloc(Math.max(4, pairs.length * 4), 16) >>> 0;
const oPtr = wx.blood_alloc(n * 16, 16) >>> 0;
const mPtr = wx.blood_alloc(Math.max(1, n), 16) >>> 0;
new Uint32Array(wx.memory.buffer, ePtr, pairs.length).set(pairs);
const t0 = performance.now();
const levels = wx.layout(n, ePtr, pairs.length, oPtr, n * 4);
const layoutMs = performance.now() - t0;
const L = new Float32Array(wx.memory.buffer, oPtr, n * 4).slice();
const level = (i) => L[4 * i], cyc = (i) => L[4 * i + 3] === 1;
const reach = (i, down) => {
  wx.reach(n, ePtr, pairs.length, i, down ? 1 : 0, mPtr, n);
  return new Uint8Array(wx.memory.buffer, mPtr, n).slice();
};
const down = Array.from({ length: n }, () => []), up = Array.from({ length: n }, () => []);
for (let e = 0; e < pairs.length; e += 2) { down[pairs[e]].push(pairs[e + 1]); up[pairs[e + 1]].push(pairs[e]); }

// world coordinates: every level spans the same width, the ground at the bottom
const maxW = Math.max(...Array.from({ length: n }, (_, i) => L[4 * i + 2]));
const W = Math.max(900, maxW * 16), GAP = 90;
const X = new Float32Array(n), Y = new Float32Array(n);
for (let i = 0; i < n; i++) { X[i] = ((L[4 * i + 1] + 0.5) / L[4 * i + 2] - 0.5) * W; Y[i] = -level(i) * GAP; }

// ---- view state
let scale = 1, ox = 0, oy = 0, dpr = 1;
let sel = -1, hover = -1, below = null, above = null, grow = 1, shown = new Set(sources), knownOnly = false;
const visible = (i) => shown.has(nodes[i].src || "?") && (!knownOnly || nodes[i].known);
const toScreen = (i) => [X[i] * scale + ox, Y[i] * scale + oy];

function resize() {
  dpr = devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * dpr; canvas.height = canvas.clientHeight * dpr;
  draw();
}
function fit(ids = null) {
  const list = ids || [...Array(n).keys()].filter(visible);
  if (!list.length) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const i of list) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); y0 = Math.min(y0, Y[i]); y1 = Math.max(y1, Y[i]); }
  const w = canvas.clientWidth, h = canvas.clientHeight, pad = 70;
  scale = Math.min((w - 2 * pad) / Math.max(1, x1 - x0), (h - 2 * pad) / Math.max(1, y1 - y0), 3);
  ox = w / 2 - ((x0 + x1) / 2) * scale; oy = h / 2 - ((y0 + y1) / 2) * scale;
  draw();
}

// ---- drawing
function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.font = `11px "Martian Mono", monospace`;
  // the levels, labelled at the left
  ctx.textBaseline = "middle";
  for (let l = 0; l < levels; l++) {
    const y = -l * GAP * scale + oy;
    if (y < -20 || y > h + 20) continue;
    ctx.strokeStyle = l === 0 ? C.hair : "rgba(242,242,238,0.05)";
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.fillStyle = C.faint;
    ctx.fillText(l === 0 ? "0 ground" : String(l), 12, y - 10);
  }
  const lit = sel >= 0;
  // links: faint, then the selection's on top
  ctx.lineWidth = 1;
  ctx.strokeStyle = lit ? "rgba(242,242,238,0.035)" : "rgba(242,242,238,0.09)";
  ctx.beginPath();
  for (let e = 0; e < pairs.length; e += 2) {
    const a = pairs[e], b = pairs[e + 1];
    if (!visible(a) || !visible(b)) continue;
    const [x1, y1] = toScreen(a), [x2, y2] = toScreen(b);
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  }
  ctx.stroke();
  if (lit) {
    const topLevel = level(sel), reachLevel = topLevel - (topLevel + 1) * grow;
    for (const [mark, colour, isDown] of [[below, C.cyan, true], [above, C.yellow, false]]) {
      ctx.strokeStyle = colour; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.75;
      ctx.beginPath();
      for (let e = 0; e < pairs.length; e += 2) {
        const a = pairs[e], b = pairs[e + 1];
        const inside = isDown ? (a === sel || mark[a]) && mark[b] : (b === sel || mark[b]) && mark[a];
        if (!inside || !visible(a) || !visible(b)) continue;
        if (isDown && level(b) < reachLevel) continue; // the one moment of motion: rests-on grows down to the ground
        const [x1, y1] = toScreen(a), [x2, y2] = toScreen(b);
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  // concepts
  const r = Math.max(1.5, Math.min(4.5, 2.2 * Math.sqrt(scale)));
  const labelAll = scale > 0.9;
  const labels = [];
  for (let i = 0; i < n; i++) {
    if (!visible(i)) continue;
    const [x, y] = toScreen(i);
    if (x < -40 || x > w + 40 || y < -40 || y > h + 40) continue;
    let colour = SRC_COLOURS[srcIx.get(nodes[i].src || "?") % 3], alpha = 1;
    if (lit) {
      if (i === sel) colour = C.text;
      else if (below[i]) colour = C.cyan;
      else if (above[i]) colour = C.yellow;
      else alpha = 0.22;
    }
    if (cyc(i)) colour = C.red;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = colour;
    const rr = i === sel ? r + 2.5 : r;
    ctx.beginPath();
    if (cyc(i)) { const q = rr + 1.5; ctx.moveTo(x, y - q); ctx.lineTo(x + q, y); ctx.lineTo(x, y + q); ctx.lineTo(x - q, y); ctx.closePath(); } // a cycle: a diamond, not a dot
    else ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.fill();
    if (nodes[i].known) { ctx.strokeStyle = C.green; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, (i === sel ? r + 2.5 : r) + 2.5, 0, Math.PI * 2); ctx.stroke(); }
    const near = lit && (i === sel || down[sel].includes(i) || up[sel].includes(i));
    if (labelAll || near || i === hover) labels.push([i === sel ? 0 : i === hover ? 1 : near ? 2 : 3, i, x, y, alpha]);
    ctx.globalAlpha = 1;
  }
  // names last, most important first; one that would cover a placed name is left out
  labels.sort((a, b) => a[0] - b[0]);
  const taken = [];
  for (const [rank, i, x, y, alpha] of labels) {
    ctx.font = `${i === sel ? 13 : 11}px "IBM Plex Mono", monospace`;
    const name = nodes[i].name.toLowerCase(), w = ctx.measureText(name).width, bx = x + r + 6, box = [bx - 2, y - 8, bx + w + 2, y + 8];
    if (rank > 1 && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    taken.push(box);
    ctx.globalAlpha = rank === 3 ? Math.min(alpha, 0.9) : 1;
    ctx.fillStyle = C.bg; ctx.fillRect(box[0], box[1] + 2, box[2] - box[0], 12);
    ctx.fillStyle = i === sel ? C.text : rank === 2 ? (below[i] ? C.cyan : C.yellow) : C.dim;
    ctx.fillText(name, bx, y);
    ctx.globalAlpha = 1;
  }
}

// ---- selection and the pane
function select(i, frame = true) {
  sel = i;
  if (i < 0) { below = above = null; pane(); draw(); return; }
  below = reach(i, true); above = reach(i, false);
  pane();
  if (frame) {
    const ids = [i, ...below.keys()].filter((k) => k === i || below[k]);
    if (ids.length > 1) fit(ids); else { ox = canvas.clientWidth / 2 - X[i] * scale; oy = canvas.clientHeight / 2 - Y[i] * scale; }
  }
  if (reduced) { grow = 1; draw(); return; }
  const start = performance.now();
  const tick = (now) => { grow = Math.min(1, (now - start) / 600); draw(); if (grow < 1 && sel === i) requestAnimationFrame(tick); };
  grow = 0; requestAnimationFrame(tick);
}

const row = (k, note = "") => el("li", {}, el("button", { onclick: () => select(k) },
  el("i", { class: "dot " + (cyc(k) ? "c-red" : nodes[k].known ? "c-green" : SRC_CLASS[srcIx.get(nodes[k].src || "?") % 3]) }),
  nodes[k].name, el("small", {}, note || "level " + level(k))));

function pane() {
  const p = $("pane");
  p.replaceChildren();
  if (sel < 0) {
    p.append(el("h2", {}, "the tree"),
      el("p", {}, `${n} concepts on ${levels} levels, from the ground (what rests on nothing) up to what your sources teach. Pick a concept to see everything it rests on.`));
    p.append(el("h3", {}, "sources", el("em", {}, `${data.units.length} units`)));
    const bars = el("div", { class: "bars" });
    const most = Math.max(...sources.map((s) => nodes.filter((d) => d.src === s).length));
    sources.forEach((s, j) => {
      const c = nodes.filter((d) => d.src === s).length;
      bars.append(el("span", {}, short(s)), el("div", { class: "track" }, Object.assign(el("div", { class: "fill" }), { style: `width:${(100 * c) / most}%;background:${SRC_COLOURS[j % 3]}` })), el("span", {}, String(c)));
    });
    p.append(bars);
    p.append(el("h3", {}, "per level", el("em", {}, "0 is the ground")));
    const lv = el("div", { class: "bars" });
    const per = Array.from({ length: levels }, (_, l) => nodes.filter((_, i) => level(i) === l).length), top = Math.max(...per);
    per.forEach((c, l) => lv.append(el("span", {}, String(l)), el("div", { class: "track" }, Object.assign(el("div", { class: "fill" }), { style: `width:${(100 * c) / top}%;background:${C.dim}` })), el("span", {}, String(c))));
    p.append(lv);
    const cycles = [...Array(n).keys()].filter(cyc);
    if (cycles.length) {
      p.append(el("h3", {}, "on a cycle", el("em", {}, "they rest on each other")));
      p.append(el("ul", { class: "rows" }, ...cycles.map((k) => row(k))));
    }
    p.append(el("h3", {}, "known", el("em", {}, `${nodes.filter((d) => d.known).length} marked`)));
    return;
  }
  const d = nodes[sel];
  const nb = below.reduce((a, b) => a + b, 0), na = above.reduce((a, b) => a + b, 0);
  p.append(el("h2", { class: "stamp" }, d.name));
  const meta = el("div", { class: "meta" }, el("span", { class: "pill" }, el("i", { class: "dot " + SRC_CLASS[srcIx.get(d.src || "?") % 3] }), short(d.src || "?")),
    el("span", { class: "pill" }, "level " + level(sel)));
  if (d.known) meta.append(el("span", { class: "pill known" }, "known"));
  if (cyc(sel)) meta.append(el("span", { class: "pill cycle" }, "on a cycle"));
  for (const t of d.tags) meta.append(el("span", { class: "pill" }, t));
  p.append(meta);
  p.append(el("div", { class: "reach" }, el("span", {}, el("b", { style: `color:${C.cyan}` }, String(nb)), " beneath it"), el("span", {}, el("b", { style: `color:${C.yellow}` }, String(na)), " built on it")));
  if (d.def) p.append(el("p", {}, d.def));
  if (d.ref && d.ref.url) p.append(el("a", { class: "ref", href: d.ref.url, target: "_blank", rel: "noopener" }, el("small", {}, d.ref.source), d.ref.title + " ↗"));
  if (d.facets.length) { p.append(el("h3", {}, "also called")); p.append(el("p", {}, d.facets.join(" · "))); }
  p.append(el("h3", {}, "rests on", el("em", {}, String(down[sel].length))));
  p.append(down[sel].length ? el("ul", { class: "rows" }, ...down[sel].map((k) => row(k))) : el("p", { style: `color:${C.dim}` }, "nothing: it is on the ground."));
  p.append(el("h3", {}, "built on it", el("em", {}, String(up[sel].length))));
  p.append(up[sel].length ? el("ul", { class: "rows" }, ...up[sel].map((k) => row(k))) : el("p", { style: `color:${C.dim}` }, "nothing yet."));
}

// ---- the bar
function stats() {
  const cycles = [...Array(n).keys()].filter(cyc).length;
  $("stats").replaceChildren(
    el("span", {}, el("b", {}, String(n)), " concepts"), el("span", {}, el("b", {}, String(pairs.length / 2)), " links"),
    el("span", {}, el("b", {}, String(levels)), " levels"), el("span", { class: cycles ? "warn" : "" }, el("b", {}, String(cycles)), " on cycles"),
    el("span", {}, "layout ", el("b", {}, layoutMs.toFixed(1) + " ms"), " in wasm"));
  $("sources").replaceChildren(...sources.map((s, j) => el("button", { "aria-pressed": String(shown.has(s)), onclick: (ev) => {
    shown.has(s) && shown.size > 1 ? shown.delete(s) : shown.add(s);
    ev.currentTarget.setAttribute("aria-pressed", String(shown.has(s)));
    draw();
  } }, el("i", { class: "dot " + SRC_CLASS[j % 3] }), short(s))));
}

// ---- pointer
const hit = (mx, my) => {
  let best = -1, bd = 12 * 12;
  for (let i = 0; i < n; i++) {
    if (!visible(i)) continue;
    const [x, y] = toScreen(i), d = (x - mx) ** 2 + (y - my) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
};
let drag = null;
canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, ox, oy, moved: false }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener("pointermove", (e) => {
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  if (drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) { drag.moved = true; canvas.classList.add("dragging"); }
    ox = drag.ox + dx; oy = drag.oy + dy; draw(); return;
  }
  const h = hit(mx, my);
  if (h !== hover) { hover = h; draw(); }
  const tip = $("hint");
  if (h >= 0) { tip.textContent = nodes[h].name; tip.style.display = "block"; tip.style.left = mx + 14 + "px"; tip.style.top = my + 10 + "px"; }
  else tip.style.display = "none";
});
canvas.addEventListener("pointerup", (e) => {
  canvas.classList.remove("dragging");
  if (drag && !drag.moved) { const r = canvas.getBoundingClientRect(); const h = hit(e.clientX - r.left, e.clientY - r.top); select(h, false); }
  drag = null;
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  const k = Math.exp(-e.deltaY * 0.0015), ns = Math.min(12, Math.max(0.05, scale * k));
  ox = mx - ((mx - ox) * ns) / scale; oy = my - ((my - oy) * ns) / scale; scale = ns;
  draw();
}, { passive: false });

// ---- the console line
const cmd = $("cmd"), sug = $("suggest");
let picks = [], pick = 0;
function suggest() {
  const q = cmd.value.trim().toLowerCase();
  picks = [];
  if (q && !/^(fit|ground|known|clear|src\b)/.test(q)) {
    const starts = [], has = [];
    nodes.forEach((d, i) => { const nm = d.name.toLowerCase(); if (nm.startsWith(q)) starts.push(i); else if (nm.includes(q) || d.facets.some((f) => f.toLowerCase().includes(q))) has.push(i); });
    picks = [...starts, ...has].slice(0, 8);
  }
  pick = 0;
  sug.replaceChildren(...picks.map((k, j) => el("li", { role: "option", "aria-selected": String(j === pick), onmousedown: (e) => { e.preventDefault(); choose(k); } },
    el("i", { class: "dot " + SRC_CLASS[srcIx.get(nodes[k].src || "?") % 3] }), nodes[k].name, el("small", {}, "level " + level(k)))));
  sug.style.display = picks.length ? "block" : "none";
}
function choose(k) { cmd.value = ""; suggest(); select(k); cmd.blur(); }
function run(q) {
  const [word, ...rest] = q.trim().toLowerCase().split(/\s+/);
  if (word === "fit") { fit(); }
  else if (word === "ground") { oy = canvas.clientHeight - 60; draw(); }
  else if (word === "clear") { select(-1); fit(); }
  else if (word === "known") { knownOnly = !knownOnly; draw(); }
  else if (word === "src") {
    const want = rest.join(" ");
    const hitSrc = sources.filter((s) => s.toLowerCase().includes(want));
    if (hitSrc.length) { shown = new Set(hitSrc); stats(); fit(); }
    else { shown = new Set(sources); stats(); draw(); }
  } else if (picks.length) { choose(picks[pick]); return; }
  cmd.value = ""; suggest();
}
cmd.addEventListener("input", suggest);
cmd.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!picks.length) return;
    pick = (pick + (e.key === "ArrowDown" ? 1 : picks.length - 1)) % picks.length;
    [...sug.children].forEach((li, j) => li.setAttribute("aria-selected", String(j === pick)));
  } else if (e.key === "Enter") { run(cmd.value); }
  else if (e.key === "Escape") { cmd.value = ""; suggest(); cmd.blur(); }
});
addEventListener("keydown", (e) => {
  if (document.activeElement === cmd) return;
  if (e.key === "/") { e.preventDefault(); cmd.focus(); }
  else if (e.key === "Escape") { select(-1); }
});

addEventListener("resize", resize);
stats();
pane();
resize();
fit();
