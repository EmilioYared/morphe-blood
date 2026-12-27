// The tree page. Data from /api/tree; layout and reach from graph.wasm (Blood); drawn on a canvas in the manner of
// blood-lang.org's diagrams: words for nodes, thin hand-drawn arrows, the active one stamped, the live path rough.
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const C = { ink: css("--ink"), ink2: css("--ink2"), ink3: css("--ink3"), bg: css("--bg"), cyan: css("--cyan"), yellow: css("--yellow"),
  green: css("--green"), red: css("--red"), pink: css("--pink"), violet: css("--violet"), orange: css("--orange") };
const SRC = [["violet", C.violet], ["pink", C.pink], ["orange", C.orange]];
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (id) => document.getElementById(id);
const canvas = $("tree"), ctx = canvas.getContext("2d");
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v; else if (k === "style") e.style.cssText = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) e.append(k);
  return e;
};
const chip = (text, colour) => el("span", { class: "chip " + colour }, text);
const short = (s) => s.replace(/^Internship /, "").replace(/-the-complete-explanation$/, "").replace(/ - .*$/, "").toLowerCase();

// ---- data and layout
const data = await (await fetch("/api/tree")).json();
const nodes = data.nodes, n = nodes.length;
const at = new Map(nodes.map((d, i) => [d.id, i]));
const pairs = [];
for (const [a, b] of data.edges) if (at.has(a) && at.has(b)) pairs.push(at.get(a), at.get(b));
const sources = [...new Set(nodes.map((d) => d.src || "?"))].sort((a, b) => nodes.filter((d) => d.src === b).length - nodes.filter((d) => d.src === a).length);
const srcIx = new Map(sources.map((s, i) => [s, i]));
const srcOf = (i) => SRC[srcIx.get(nodes[i].src || "?") % SRC.length];

const { instance } = await WebAssembly.instantiate(await (await fetch("/static/graph.wasm")).arrayBuffer(), { env: new Proxy({}, { get: () => () => 0 }) });
const wx = instance.exports;
wx.__wasm_call_ctors?.();
const ePtr = wx.blood_alloc(Math.max(4, pairs.length * 4), 16) >>> 0, oPtr = wx.blood_alloc(n * 16, 16) >>> 0, mPtr = wx.blood_alloc(Math.max(1, n), 16) >>> 0;
new Uint32Array(wx.memory.buffer, ePtr, pairs.length).set(pairs);
const t0 = performance.now();
const levels = wx.layout(n, ePtr, pairs.length, oPtr, n * 4);
const layoutMs = performance.now() - t0;
const L = new Float32Array(wx.memory.buffer, oPtr, n * 4).slice();
const level = (i) => L[4 * i], cyc = (i) => L[4 * i + 3] === 1;
const reach = (i, downward) => { wx.reach(n, ePtr, pairs.length, i, downward ? 1 : 0, mPtr, n); return new Uint8Array(wx.memory.buffer, mPtr, n).slice(); };
const down = Array.from({ length: n }, () => []), up = Array.from({ length: n }, () => []);
for (let e = 0; e < pairs.length; e += 2) { down[pairs[e]].push(pairs[e + 1]); up[pairs[e + 1]].push(pairs[e]); }
const cycles = [...Array(n).keys()].filter(cyc);
const knownCount = nodes.filter((d) => d.known).length;

const maxW = Math.max(...Array.from({ length: n }, (_, i) => L[4 * i + 2]));
const W = Math.max(1000, maxW * 18), GAP = 110;
const X = new Float32Array(n), Y = new Float32Array(n);
for (let i = 0; i < n; i++) { X[i] = ((L[4 * i + 1] + 0.5) / L[4 * i + 2] - 0.5) * W; Y[i] = -level(i) * GAP; }
const jit = (k) => { const s = Math.sin(k * 12.9898) * 43758.5453; return s - Math.floor(s) - 0.5; }; // steady hand-drawn wobble

// ---- view state
let scale = 1, ox = 0, oy = 0, dpr = 1;
let sel = -1, hover = -1, below = null, above = null, grow = 1;
let tab = "all";
const TABS = [["all", "all", null, n], ...sources.map((s, j) => [s, short(s), SRC[j % SRC.length][1], nodes.filter((d) => d.src === s).length]),
  ["known", "known", C.green, knownCount], ["cycles", "cycles", C.red, cycles.length]];
const visible = (i) => tab === "all" || tab === "cycles" || (tab === "known" ? nodes[i].known : nodes[i].src === tab);
const toScreen = (i) => [X[i] * scale + ox, Y[i] * scale + oy];

function resize() { dpr = devicePixelRatio || 1; canvas.width = canvas.clientWidth * dpr; canvas.height = canvas.clientHeight * dpr; draw(); }
function fit(ids = null) {
  const list = ids || (tab === "cycles" ? cycles : [...Array(n).keys()].filter(visible));
  if (!list.length) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const i of list) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); y0 = Math.min(y0, Y[i]); y1 = Math.max(y1, Y[i]); }
  const w = canvas.clientWidth, h = canvas.clientHeight, padX = 90, padY = 50;
  scale = Math.min((w - 2 * padX) / Math.max(1, x1 - x0), (h - 2 * padY) / Math.max(1, y1 - y0), 2.2);
  ox = w / 2 - ((x0 + x1) / 2) * scale; oy = h / 2 - ((y0 + y1) / 2) * scale;
  draw();
}

// ---- drawing
function curve(a, b, k) { // from what is rested on (b, lower) up to the concept (a): a thin S, slightly wobbly
  const [xa, ya] = toScreen(a), [xb, yb] = toScreen(b);
  const dy = (ya - yb) * 0.5, wob = jit(k) * 14 * Math.min(1, scale);
  ctx.moveTo(xb, yb);
  ctx.bezierCurveTo(xb + wob, yb + dy, xa - wob, ya - dy, xa, ya);
  return [xa, ya, xa - wob, ya - dy];
}
function arrowhead(x, y, fx, fy, size) {
  const ang = Math.atan2(y - fy, x - fx);
  ctx.moveTo(x - size * Math.cos(ang - 0.45), y - size * Math.sin(ang - 0.45));
  ctx.lineTo(x, y);
  ctx.lineTo(x - size * Math.cos(ang + 0.45), y - size * Math.sin(ang + 0.45));
}
function stampedRect(x, y, w, h, colour) {
  ctx.save(); ctx.filter = "url(#stamp)"; ctx.fillStyle = colour;
  ctx.beginPath(); ctx.moveTo(x - 1, y + 1); ctx.lineTo(x + w + 1, y - 1); ctx.lineTo(x + w + 2, y + h); ctx.lineTo(x - 2, y + h + 1); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const lit = sel >= 0, words = scale > 0.85 || lit;
  // levels: a faint rule and a small label, the ground a little stronger
  ctx.textBaseline = "middle"; ctx.font = `500 10px "Martian Mono", monospace`;
  for (let l = 0; l < levels; l++) {
    const y = -l * GAP * scale + oy;
    if (y < -20 || y > h + 20) continue;
    ctx.strokeStyle = l === 0 ? "rgba(242,242,242,0.16)" : "rgba(242,242,242,0.04)";
    ctx.setLineDash(l === 0 ? [] : [2, 6]);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = C.ink3;
    ctx.fillText(l === 0 ? "GROUND" : "L" + l, 0, y - 9);
  }
  // every link, a hairline
  ctx.lineWidth = 1;
  ctx.strokeStyle = lit ? "rgba(242,242,242,0.025)" : words ? "rgba(242,242,242,0.07)" : "rgba(242,242,242,0.05)";
  ctx.beginPath();
  for (let e = 0; e < pairs.length; e += 2) { const a = pairs[e], b = pairs[e + 1]; if (visible(a) && visible(b)) curve(a, b, e); }
  ctx.stroke();
  // the live paths: rough coloured strokes with heads
  if (lit) {
    const reachLevel = level(sel) - (level(sel) + 1) * grow;
    for (const [mark, colour, isDown] of [[above, C.yellow, false], [below, C.cyan, true]]) {
      ctx.save(); ctx.filter = "url(#stamp)"; ctx.strokeStyle = colour; ctx.fillStyle = colour; ctx.lineWidth = 1.6;
      const heads = [];
      ctx.beginPath();
      for (let e = 0; e < pairs.length; e += 2) {
        const a = pairs[e], b = pairs[e + 1];
        const inside = isDown ? (a === sel || mark[a]) && mark[b] : (b === sel || mark[b]) && mark[a];
        if (!inside || !visible(a) || !visible(b)) continue;
        if (isDown && level(b) < reachLevel) continue; // the one motion: the path runs down to the ground
        heads.push(curve(a, b, e));
      }
      ctx.stroke();
      ctx.beginPath();
      for (const [x, y, fx, fy] of heads) arrowhead(x, y - 6, fx, fy - 6, 5);
      ctx.stroke();
      ctx.restore();
    }
  }
  // the concepts: words when near enough, specks when far
  const placed = [], todo = [];
  for (let i = 0; i < n; i++) {
    if (!visible(i)) continue;
    const [x, y] = toScreen(i);
    if (x < -120 || x > w + 120 || y < -30 || y > h + 30) continue;
    let rank = 3, colour = C.ink3;
    if (lit) {
      if (i === sel) { rank = 0; colour = C.bg; }
      else if (below[i]) { rank = down[sel].includes(i) ? 1 : 2; colour = C.cyan; }
      else if (above[i]) { rank = up[sel].includes(i) ? 1 : 2; colour = C.yellow; }
      else colour = "rgba(104,104,104,0.35)";
    } else if (tab === "cycles") { colour = cyc(i) ? C.red : "rgba(104,104,104,0.35)"; rank = cyc(i) ? 1 : 3; }
    else if (tab === "known") { colour = nodes[i].known ? C.green : "rgba(104,104,104,0.35)"; rank = nodes[i].known && scale > 0.6 ? 2 : 3; }
    else if (nodes[i].known) colour = C.green;
    if (i === hover && rank > 1) rank = 1;
    todo.push([rank, i, x, y, colour]);
  }
  todo.sort((p, q) => p[0] - q[0]);
  for (const [rank, i, x, y, colour] of todo) {
    const showWord = rank <= 1 || (words && (rank < 3 || scale > 1.25 || !lit));
    if (!showWord) {
      const focus = tab === "cycles" ? cyc(i) : tab === "known" ? nodes[i].known : true; // off-topic specks go grey
      ctx.fillStyle = !focus ? C.ink3 : cyc(i) ? C.red : nodes[i].known ? C.green : srcOf(i)[1];
      ctx.globalAlpha = lit || !focus ? 0.3 : 0.9;
      if (cyc(i) && focus) { ctx.fillRect(x - 3, y - 3, 6, 6); ctx.fillStyle = C.bg; ctx.fillRect(x - 1, y - 1, 2, 2); } // a cycle: a hollow square
      else ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
      ctx.globalAlpha = 1;
      continue;
    }
    const name = nodes[i].name.toLowerCase();
    ctx.font = rank === 0 ? `500 13px "Martian Mono", monospace` : `${rank === 1 ? 500 : 400} ${rank <= 1 ? 12 : 11}px "IBM Plex Mono", monospace`;
    const tw = ctx.measureText(rank === 0 ? name.toUpperCase() : name).width;
    const box = [x - tw / 2 - 5, y - 9, x + tw / 2 + 5, y + 9];
    if (rank > 0 && placed.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) {
      ctx.fillStyle = colour; ctx.fillRect(x - 1, y - 1, 2, 2);
      continue;
    }
    placed.push(box);
    if (rank === 0) {
      stampedRect(box[0], box[1], box[2] - box[0], box[3] - box[1], cyc(i) ? C.red : C.ink);
      ctx.fillStyle = C.bg; ctx.textAlign = "center"; ctx.fillText(name.toUpperCase(), x, y + 1); ctx.textAlign = "left";
      continue;
    }
    ctx.fillStyle = C.bg; ctx.fillRect(box[0] + 3, box[1] + 3, box[2] - box[0] - 6, 12);
    ctx.fillStyle = cyc(i) && rank < 3 && !lit ? C.red : colour;
    ctx.textAlign = "center"; ctx.fillText(name, x, y + 1); ctx.textAlign = "left";
    if (nodes[i].known && rank <= 2) { ctx.fillStyle = C.green; ctx.fillRect(box[0] + 4, box[3] - 2, 6, 2); }
  }
}

// ---- the tabs and the prompt line
function tabs() {
  $("tabs").replaceChildren(...TABS.map(([key, label, colour, count]) => el("button", {
    class: "tab", role: "tab", "aria-selected": String(tab === key), style: colour ? `--k:${colour}` : "",
    onclick: () => { tab = key; if (sel >= 0 && !visible(sel)) select(-1, false); tabs(); prompt(); side(); fit(); },
  }, label, el("span", { class: "count" }, String(count)))));
  $("timing").textContent = `layout ${layoutMs.toFixed(1)} ms · wasm`;
}
function prompt() {
  const p = $("promptline");
  const what = sel >= 0 ? `${nodes[sel].name.toLowerCase()}: ${below.reduce((s, v) => s + v, 0)} beneath, ${above.reduce((s, v) => s + v, 0)} built on it.`
    : tab === "cycles" ? "concepts that rest on each other." : tab === "known" ? "what you have marked known." : `${n} concepts, from the ground up.`;
  p.replaceChildren(what, el("span", { class: "tri" }, "▶"), el("b", {}, sel >= 0 ? "click another, or esc to step back." : "click a concept to see what it rests on."));
}

// ---- the label column
const row = (k) => el("li", {}, el("button", { style: `--k:${cyc(k) ? C.red : nodes[k].known ? C.green : srcOf(k)[1]}`, onclick: () => select(k) },
  nodes[k].name.toLowerCase(), el("small", {}, "L" + level(k))));
function bars(items) {
  const top = Math.max(1, ...items.map((x) => x[1]));
  return el("div", { class: "bars" }, ...items.flatMap(([label, c, colour]) => [
    el("span", { class: "lab" }, label), el("div", { class: "track" }, el("div", { class: "fill", style: `width:${(100 * c) / top}%;--c:${colour}` })), el("span", { class: "n" }, String(c))]));
}
function side() {
  const s = $("side");
  s.replaceChildren();
  if (sel < 0) {
    s.append(el("h1", { class: "wordmark" }, "morphe", el("i", {}, ".")));
    s.append(el("p", { class: "lede" }, "a ", chip("prerequisite tree", "cyan"), " of ", String(n), " concepts, ", chip(levels + " levels", "yellow"), " deep. built from ",
      chip(sources.length + " sources", "violet"), ", down to ", chip("counting", "green"), "."));
    s.append(el("p", { class: "copy" }, el("span", { style: `color:${C.red}` }, `${cycles.length} concepts on cycles.`), " they rest on each other; the tree keeps them, marked red."));
    s.append(el("h2", {}, "sources"));
    s.append(el("p", { class: "copy" }, `${data.units.length} units planned. each concept is placed once, where a source first needs it.`));
    s.append(bars(sources.map((src, j) => [short(src), nodes.filter((d) => d.src === src).length, SRC[j % SRC.length][1]])));
    s.append(el("h2", {}, "levels"));
    s.append(el("p", { class: "copy" }, "a concept sits one level above the highest thing it rests on. the ground rests on nothing."));
    const per = Array.from({ length: levels }, (_, l) => nodes.filter((_, i) => level(i) === l).length);
    s.append(bars(per.map((c, l) => [l === 0 ? "ground" : "L" + l, c, l === 0 ? C.green : C.ink2])));
    if (cycles.length) {
      s.append(el("h2", {}, "on cycles"));
      s.append(el("ul", { class: "rows" }, ...cycles.map(row)));
    }
    s.append(el("h2", {}, "known"));
    s.append(el("p", { class: "copy" }, el("b", {}, String(knownCount)), " marked known. they carry a green underline in the tree."));
    return;
  }
  const d = nodes[sel];
  const nb = below.reduce((a, b) => a + b, 0), na = above.reduce((a, b) => a + b, 0);
  s.append(el("button", { class: "back", onclick: () => { select(-1); fit(); } }, "← the whole tree"));
  s.append(el("h2", { class: "concept" }, d.name));
  const tags = el("p", { class: "lede" }, chip("L" + level(sel), "ghost"), " ", chip(short(d.src || "?"), srcOf(sel)[0]));
  if (d.known) tags.append(" ", chip("known", "green"));
  if (cyc(sel)) tags.append(" ", chip("on a cycle", "red"));
  s.append(tags);
  if (d.def) s.append(el("p", { class: "copy" }, d.def));
  s.append(el("p", { class: "copy" }, chip(String(nb), "cyan"), " beneath it, down to the ground. ", chip(String(na), "yellow"), " built on it."));
  if (d.ref && d.ref.url) s.append(el("a", { class: "go", href: d.ref.url, target: "_blank", rel: "noopener" }, `${d.ref.source}: ${d.ref.title.toLowerCase()} ↗`));
  if (d.facets.length) { s.append(el("h2", {}, "also called")); s.append(el("p", { class: "copy" }, d.facets.map((f) => f.toLowerCase()).join(" · "))); }
  s.append(el("h2", {}, `rests on · ${down[sel].length}`));
  s.append(down[sel].length ? el("ul", { class: "rows" }, ...down[sel].map(row)) : el("p", { class: "copy" }, "nothing. it is on the ground."));
  s.append(el("h2", {}, `built on it · ${up[sel].length}`));
  s.append(up[sel].length ? el("ul", { class: "rows" }, ...up[sel].map(row)) : el("p", { class: "copy" }, "nothing yet."));
  if (d.tags.length) s.append(el("p", { class: "copy", style: "margin-top:40px;color:var(--ink3)" }, d.tags.join(" · ")));
}

// ---- selection
function select(i, frame = true) {
  sel = i;
  below = i >= 0 ? reach(i, true) : null; above = i >= 0 ? reach(i, false) : null;
  side(); prompt();
  if (i < 0) { draw(); return; }
  if (frame) { const ids = [...Array(n).keys()].filter((k) => k === i || below[k] || up[i].includes(k)); fit(ids); }
  if (reduced) { grow = 1; draw(); return; }
  const start = performance.now();
  const tick = (now) => { grow = Math.min(1, (now - start) / 650); draw(); if (grow < 1 && sel === i) requestAnimationFrame(tick); };
  grow = 0; requestAnimationFrame(tick);
}

// ---- pointer
const hit = (mx, my) => {
  let best = -1, bd = 14 * 14;
  for (let i = 0; i < n; i++) { if (!visible(i)) continue; const [x, y] = toScreen(i), d = (x - mx) ** 2 + (y - my) ** 2; if (d < bd) { bd = d; best = i; } }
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
  const hv = hit(mx, my);
  if (hv !== hover) { hover = hv; draw(); }
  const tip = $("hint");
  if (hv >= 0 && !(scale > 0.85 || sel >= 0)) { tip.textContent = nodes[hv].name.toLowerCase(); tip.style.display = "block"; tip.style.left = mx + 12 + "px"; tip.style.top = my - 22 + "px"; }
  else tip.style.display = "none";
});
canvas.addEventListener("pointerup", (e) => {
  canvas.classList.remove("dragging");
  if (drag && !drag.moved) { const r = canvas.getBoundingClientRect(); select(hit(e.clientX - r.left, e.clientY - r.top), false); }
  drag = null;
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  const ns = Math.min(10, Math.max(0.05, scale * Math.exp(-e.deltaY * 0.0015)));
  ox = mx - ((mx - ox) * ns) / scale; oy = my - ((my - oy) * ns) / scale; scale = ns;
  draw();
}, { passive: false });

// ---- the console line
const cmd = $("cmd"), sug = $("suggest");
let picks = [], pick = 0;
function suggest() {
  const q = cmd.value.trim().toLowerCase();
  picks = [];
  if (q && !/^(fit|ground|clear)$/.test(q)) {
    const starts = [], has = [];
    nodes.forEach((d, i) => { const nm = d.name.toLowerCase(); if (nm.startsWith(q)) starts.push(i); else if (nm.includes(q) || d.facets.some((f) => f.toLowerCase().includes(q))) has.push(i); });
    picks = [...starts, ...has].slice(0, 8);
  }
  pick = 0;
  sug.replaceChildren(...picks.map((k, j) => el("li", { role: "option", "aria-selected": String(j === pick), style: `--k:${srcOf(k)[1]}`, onmousedown: (e) => { e.preventDefault(); choose(k); } },
    nodes[k].name.toLowerCase(), el("small", {}, "L" + level(k)))));
  sug.style.display = picks.length ? "block" : "none";
}
function choose(k) { cmd.value = ""; suggest(); if (!visible(k)) { tab = "all"; tabs(); } select(k); cmd.blur(); }
function run(q) {
  const word = q.trim().toLowerCase();
  if (word === "fit") fit();
  else if (word === "ground") { oy = canvas.clientHeight - 50; draw(); }
  else if (word === "clear") { select(-1); fit(); }
  else if (picks.length) { choose(picks[pick]); return; }
  cmd.value = ""; suggest();
}
cmd.addEventListener("input", suggest);
cmd.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!picks.length) return;
    pick = (pick + (e.key === "ArrowDown" ? 1 : picks.length - 1)) % picks.length;
    [...sug.children].forEach((li, j) => li.setAttribute("aria-selected", String(j === pick)));
  } else if (e.key === "Enter") run(cmd.value);
  else if (e.key === "Escape") { cmd.value = ""; suggest(); cmd.blur(); }
});
addEventListener("keydown", (e) => {
  if (document.activeElement === cmd) return;
  if (e.key === "/") { e.preventDefault(); cmd.focus(); }
  else if (e.key === "Escape" && sel >= 0) { select(-1); fit(); }
});

addEventListener("resize", resize);
await document.fonts.ready;
tabs(); prompt(); side(); resize(); fit();
