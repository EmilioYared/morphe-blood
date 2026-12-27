// The tree page. Data from /api/tree; layout and reach from graph.wasm (Blood); drawn on a canvas in the manner of
// blood-lang.org's diagrams: words for nodes, thin hand-drawn arrows, the active one stamped, the live path rough.
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const C = {};
function readColours() {
  Object.assign(C, { ink: css("--ink"), ink2: css("--ink2"), ink3: css("--ink3"), bg: css("--bg"), cyan: css("--cyan"), yellow: css("--yellow"),
    green: css("--green"), red: css("--red"), pink: css("--pink"), violet: css("--violet"), orange: css("--orange") });
}
readColours();
const philos = () => document.documentElement.dataset.theme === "philos";
const SRC = [["violet", C.violet], ["pink", C.pink], ["orange", C.orange]];
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (id) => document.getElementById(id);
const canvas = $("tree"), ctx = canvas.getContext("2d");
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue; // an absent attribute, not the text "null" (a disabled="null" still disables)
    if (k === "class") e.className = v; else if (k === "style") e.style.cssText = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) e.append(k);
  return e;
};
let chipSeed = 1;
const rnd = (k) => { const v = Math.sin(k * 91.17 + 3.3) * 43758.5453; return v - Math.floor(v); };
function torn(seed) { // a strip of tape: straight top and bottom, ragged ends
  const L = [], R = [];
  for (let k = 0; k <= 6; k++) { const y = (k / 6) * 100; L.push(`${(rnd(seed + k) * 3.5).toFixed(1)}px ${y}%`); R.push(`calc(100% - ${(rnd(seed + 40 + k) * 3.5).toFixed(1)}px) ${100 - y}%`); }
  return `polygon(${L.join(",")},${R.join(",")})`;
}
const chip = (text, colour) => { const c = el("span", { class: "chip " + colour }, text); c.style.clipPath = torn(chipSeed++ * 7); return c; };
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
let knownCount = nodes.filter((d) => d.known).length;

const maxW = Math.max(...Array.from({ length: n }, (_, i) => L[4 * i + 2]));
const W = Math.max(1000, maxW * 18), GAP = 110;
const X = new Float32Array(n), Y = new Float32Array(n);
for (let i = 0; i < n; i++) { X[i] = ((L[4 * i + 1] + 0.5) / L[4 * i + 2] - 0.5) * W; Y[i] = -level(i) * GAP; }
const jit = (k) => { const s = Math.sin(k * 12.9898) * 43758.5453; return s - Math.floor(s) - 0.5; }; // steady hand-drawn wobble

// ---- view state
let scale = 1, ox = 0, oy = 0, dpr = 1;
let sel = -1, hover = -1, below = null, above = null, grow = 1;
let tab = "all";
let view = "tree"; // or "ground": ground up, as a reading order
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

// A glow field, drawn small, then dithered (Bayer 4x4) and scaled up without smoothing: light as halftone, like theirs.
const glow = document.createElement("canvas"), gctx = glow.getContext("2d", { willReadFrequently: true });
const G = 2; // screen pixels per glow pixel
const hub = (i) => Math.min(1, Math.sqrt(up[i].length) / 3.2); // more built on it: brighter
let pulse = 1;

function glowLayer(w, h) {
  const gw = Math.ceil(w / G), gh = Math.ceil(h / G);
  if (glow.width !== gw || glow.height !== gh) { glow.width = gw; glow.height = gh; }
  gctx.globalCompositeOperation = "source-over";
  gctx.fillStyle = "#000"; gctx.fillRect(0, 0, gw, gh);
  gctx.globalCompositeOperation = "lighter";
  const lit = sel >= 0;
  // the ground: a low horizon of light
  const gy = oy / G;
  if (gy > -40 && gy < gh + 40) {
    const band = gctx.createLinearGradient(0, gy - 16, 0, gy + 6);
    band.addColorStop(0, "rgba(255,255,255,0)"); band.addColorStop(0.8, `rgba(255,255,255,${lit ? 0.05 : 0.1})`); band.addColorStop(1, "rgba(255,255,255,0)");
    gctx.fillStyle = band; gctx.fillRect(0, gy - 16, gw, 22);
  }
  const blob = (x, y, r, rgb, a) => {
    const g = gctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.35, `rgba(${rgb},${a * 0.45})`); g.addColorStop(1, `rgba(${rgb},0)`);
    gctx.fillStyle = g; gctx.beginPath(); gctx.arc(x, y, r, 0, Math.PI * 2); gctx.fill();
  };
  const rs = Math.max(0.6, Math.min(2.2, scale));
  for (let i = 0; i < n; i++) {
    if (!visible(i)) continue;
    const x = (X[i] * scale + ox) / G, y = (Y[i] * scale + oy) / G;
    if (x < -30 || x > gw + 30 || y < -30 || y > gh + 30) continue;
    let rgb = "255,255,255", a = 0.08 + 0.3 * hub(i), r = (5 + 12 * hub(i)) * rs;
    if (lit) {
      if (i === sel) { a = 0.9; r = 20 * rs; }
      else if (below[i]) { rgb = "79,209,255"; a = 0.32 + 0.3 * hub(i); r = (5 + 7 * hub(i)) * rs; }
      else if (above[i]) { rgb = "255,200,61"; a = 0.32 + 0.3 * hub(i); r = (5 + 7 * hub(i)) * rs; }
      else a *= 0.35;
    } else if (tab === "cycles") { if (cyc(i)) { rgb = "255,90,90"; a = 0.55; r = 9 * rs; } else a *= 0.3; }
    else if (tab === "known") { if (nodes[i].known) { rgb = "91,227,125"; a = 0.45; r = 7 * rs; } else a *= 0.3; }
    blob(x, y, r, rgb, a);
  }
  // dither: each glow pixel on or off against the Bayer threshold, keeping its hue at full strength
  const img = gctx.getImageData(0, 0, gw, gh), d = img.data;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const k = (y * gw + x) * 4, m = Math.max(d[k], d[k + 1], d[k + 2]);
    const on = m > 4 && (m / 255) * 17 > BAYER[(y & 3) * 4 + (x & 3)] + rnd(x * 7 + y * 131) * 0.6;
    if (on) { const f = 255 / m; d[k] *= f; d[k + 1] *= f; d[k + 2] *= f; d[k + 3] = 255 * Math.min(1, 0.35 + m / 255); } else d[k + 3] = 0;
  }
  gctx.putImageData(img, 0, 0);
}

function sparkle(x, y, size, colour) { // four-pointed, like their "first, 28 ms"
  ctx.save(); ctx.fillStyle = colour; ctx.globalAlpha = 0.95;
  ctx.beginPath();
  ctx.moveTo(x, y - size); ctx.quadraticCurveTo(x, y, x + size, y); ctx.quadraticCurveTo(x, y, x, y + size); ctx.quadraticCurveTo(x, y, x - size, y); ctx.quadraticCurveTo(x, y, x, y - size);
  ctx.fill(); ctx.restore();
}

function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const lit = sel >= 0, words = scale > 0.85 || lit;
  // level marks at the left edge only, quiet
  ctx.textBaseline = "middle"; ctx.font = `500 10px "Martian Mono", monospace`; ctx.fillStyle = C.ink3;
  for (let l = 0; l < levels; l++) {
    const y = -l * GAP * scale + oy;
    if (y < 10 || y > h - 10) continue;
    if (l === 0 || l % 2 === 0 || scale > 0.7) ctx.fillText(l === 0 ? "GROUND" : "L" + l, 0, y);
  }
  // the light
  glowLayer(w, h);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(glow, 0, 0, glow.width * G, glow.height * G);
  // links: the faintest hairlines
  ctx.lineWidth = 1;
  ctx.strokeStyle = lit ? "rgba(242,242,242,0.02)" : "rgba(242,242,242,0.045)";
  ctx.beginPath();
  for (let e = 0; e < pairs.length; e += 2) { const a = pairs[e], b = pairs[e + 1]; if (visible(a) && visible(b)) curve(a, b, e); }
  ctx.stroke();
  // the live paths: dotted streaks of light rising to the concept, a pulse running up them once
  if (lit) {
    const reachLevel = level(sel) - (level(sel) + 1) * grow;
    for (const [mark, colour, isDown] of [[above, C.yellow, false], [below, C.cyan, true]]) {
      const segs = [];
      for (let e = 0; e < pairs.length; e += 2) {
        const a = pairs[e], b = pairs[e + 1];
        const inside = isDown ? (a === sel || mark[a]) && mark[b] : (b === sel || mark[b]) && mark[a];
        if (!inside || !visible(a) || !visible(b)) continue;
        if (isDown && level(b) < reachLevel) continue;
        segs.push([a, b, e]);
      }
      ctx.save(); ctx.strokeStyle = colour; ctx.lineCap = "round";
      ctx.globalAlpha = 0.22; ctx.lineWidth = 3.5; ctx.beginPath(); for (const [a, b, e] of segs) curve(a, b, e); ctx.stroke();
      ctx.globalAlpha = 0.95; ctx.lineWidth = 1.2; ctx.setLineDash([1.5, 3.5]); ctx.beginPath(); for (const [a, b, e] of segs) curve(a, b, e); ctx.stroke();
      ctx.restore();
      if (pulse < 1) for (const [a, b] of segs) {
        const [xa, ya] = toScreen(a), [xb, yb] = toScreen(b), t = pulse;
        ctx.fillStyle = "#fff"; ctx.globalAlpha = 0.9 * (1 - t * 0.6); ctx.fillRect(xb + (xa - xb) * t - 1, yb + (ya - yb) * t - 1, 2.5, 2.5); ctx.globalAlpha = 1;
      }
    }
  }
  // every concept: a crisp core at the centre of its light, ringed in the ground colour so it stands off the lines
  for (let i = 0; i < n; i++) {
    if (!visible(i) || i === sel) continue;
    const [x, y] = toScreen(i);
    if (x < -10 || x > w + 10 || y < -10 || y > h + 10) continue;
    let c = hub(i) > 0.55 ? C.ink : C.ink2, alpha = 1;
    if (lit) { if (below[i]) c = C.cyan; else if (above[i]) c = C.yellow; else alpha = 0.35; }
    else if (tab === "cycles") { if (cyc(i)) c = C.red; else alpha = 0.35; }
    else if (tab === "known") { if (nodes[i].known) c = C.green; else alpha = 0.35; }
    const r = (lit && (below[i] || above[i])) || hub(i) > 0.55 ? 3.2 : 2.4;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = C.bg; ctx.beginPath(); ctx.arc(x, y, r + 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    if (i === hover) { ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  // words: white for what matters, grey for the rest; colour only for meaning
  const placed = [], todo = [];
  for (let i = 0; i < n; i++) {
    if (!visible(i)) continue;
    const [x, y] = toScreen(i);
    if (x < -120 || x > w + 120 || y < -30 || y > h + 30) continue;
    let rank = 3, colour = hub(i) > 0.55 ? C.ink2 : C.ink3;
    if (lit) {
      if (i === sel) rank = 0;
      else if (below[i]) { rank = down[sel].includes(i) ? 1 : 2; colour = C.cyan; }
      else if (above[i]) { rank = up[sel].includes(i) ? 1 : 2; colour = C.yellow; }
      else colour = "rgba(104,104,104,0.3)";
    } else if (tab === "cycles") { colour = cyc(i) ? C.red : "rgba(104,104,104,0.3)"; rank = cyc(i) ? 1 : 3; }
    else if (tab === "known") { colour = nodes[i].known ? C.green : "rgba(104,104,104,0.3)"; rank = nodes[i].known && scale > 0.6 ? 2 : 3; }
    else if (hub(i) > 0.7) rank = 2;
    if (i === hover && rank > 1) { rank = 1; colour = C.ink; }
    todo.push([rank, i, x, y, colour]);
  }
  todo.sort((p, q) => p[0] - q[0] || hub(q[1]) - hub(p[1]));
  for (const [rank, i, x, y, colour] of todo) {
    const showWord = rank <= 1 || (words && (rank < 3 || scale > 1.25 || !lit));
    if (!showWord) continue;
    const name = nodes[i].name.toLowerCase();
    ctx.font = rank === 0 ? `500 13px "Martian Mono", monospace` : `${rank <= 1 ? 12 : 11}px "Fragment Mono", monospace`;
    const label = rank === 0 ? name.toUpperCase() : name;
    const tw = ctx.measureText(label).width;
    const ly = rank === 0 ? y - 26 : y - 12;
    const box = [x - tw / 2 - 6, ly - 9, x + tw / 2 + 6, ly + 9];
    if (rank > 0 && placed.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
    placed.push(box);
    ctx.textAlign = "center";
    if (rank === 0) {
      const tape = cyc(i) ? C.red : C.ink;
      ctx.fillStyle = tape; ctx.beginPath();
      ctx.moveTo(box[0] + rnd(i) * 3, box[1]); ctx.lineTo(box[2] - rnd(i + 1) * 3, box[1]); ctx.lineTo(box[2] + 1, box[1] + 6); ctx.lineTo(box[2] - rnd(i + 2) * 3, box[1] + 11);
      ctx.lineTo(box[2], box[3]); ctx.lineTo(box[0] + rnd(i + 3) * 3, box[3]); ctx.lineTo(box[0] - 1, box[1] + 12); ctx.lineTo(box[0] + rnd(i + 4) * 2, box[1] + 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.bg; ctx.fillText(label, x, ly + 1);
      ctx.strokeStyle = tape; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, box[3]); ctx.lineTo(x, y - 7); ctx.stroke();
      sparkle(x, y, 9, "#fff");
    } else {
      ctx.fillStyle = colour; ctx.fillText(label, x, ly);
      if (nodes[i].known && rank <= 2 && tab !== "known") { ctx.fillStyle = C.green; ctx.fillRect(x - 3, ly + 8, 6, 1.5); }
    }
    ctx.textAlign = "left";
  }
}

// ---- the tabs and the prompt line
function views() {
  $("views").replaceChildren(...[["tree", "tree"], ["ground", "ground up"], ["page", "its page"]].map(([key, label]) => el("button", {
    class: "tab", role: "tab", "aria-selected": String(view === key), "aria-disabled": key === "page" && sel < 0 ? "true" : null,
    title: key === "page" && sel < 0 ? "pick a concept first" : null,
    onclick: () => { if (key === "page" && sel < 0) return; view = key; views(); show(); },
  }, label)));
}
function show() {
  const scr = $("screen");
  if (route.name !== "tree") {
    scr.hidden = false; $("ground").hidden = true; $("page").hidden = true; canvas.style.visibility = "hidden"; $("hint").style.display = "none";
    side(); prompt(); renderScreen();
    return;
  }
  scr.hidden = true;
  side();
  const g = $("ground");
  g.hidden = view !== "ground";
  $("page").hidden = view !== "page";
  canvas.style.visibility = view === "tree" ? "visible" : "hidden";
  prompt();
  if (view === "ground") groundUp(); else if (view === "page") page(); else draw();
}
// Ground up: the concepts in a reading order, each after everything it rests on: by level, the ground first.
// With a concept chosen, only the path to it: what it rests on, numbered, the concept itself at the end.
function groundUp() {
  const g = $("ground");
  g.replaceChildren();
  const path = sel >= 0;
  const ids = [...Array(n).keys()].filter((i) => path ? below[i] : tab === "cycles" ? cyc(i) : visible(i));
  const rows = Array.from({ length: levels }, () => []);
  for (const i of ids) rows[level(i)].push(i);
  for (const r of rows) r.sort((a, b) => L[4 * a + 1] - L[4 * b + 1]);
  let step = 0;
  rows.forEach((r, l) => {
    if (!r.length) return;
    const known = r.filter((i) => nodes[i].known).length;
    const label = el("div", { class: "gu-label" }, el("h3", {}, l === 0 ? "ground" : "level " + l),
      el("p", {}, `${r.length} · ${known} known`), el("div", { class: "track" }, ditherBar(known / r.length, C.green, l * 31)));
    const todo = r.filter((i) => !nodes[i].known);
    if (todo.length) label.append(act(todo.length === 1 ? "▸ i know it" : `▸ i know these ${todo.length}`, () => markKnown(todo, true)));
    if (path) {
      const upTo = rows.slice(0, l + 1).flat().filter((i) => !nodes[i].known);
      if (upTo.length > todo.length) label.append(act(`▸ everything up to here ${upTo.length}`, () => markKnown(upTo, true)));
    }
    const words = el("div", { class: "gu-words" }, ...r.map((i) => {
      step++;
      const cls = [nodes[i].known ? "known" : "", cyc(i) ? "cycle" : "", hub(i) > 0.55 ? "hub" : ""].join(" ");
      return el("button", { class: cls, title: nodes[i].def || "", onclick: () => select(i, false) },
        path ? el("i", {}, String(step).padStart(2, "0")) : null, el("span", {}, nodes[i].name.toLowerCase()));
    }));
    g.append(el("section", { class: "gu-row" }, label, words));
  });
  if (path) g.append(el("section", { class: "gu-end" }, el("div", { class: "gu-label" }, el("h3", {}, "then"), el("p", {}, "level " + level(sel))),
    el("div", {}, chip(nodes[sel].name, cyc(sel) ? "red" : "ghost"))));
  if (!ids.length && !path) g.append(el("p", { class: "copy" }, "nothing here."));
  if (!ids.length && path) g.prepend(el("p", { class: "copy" }, "it rests on nothing: it is on the ground."));
  g.scrollTop = 0;
}
function tabs() {
  $("tabs").replaceChildren(...TABS.map(([key, label, colour, count]) => el("button", {
    class: "tab", role: "tab", "aria-selected": String(tab === key), style: colour ? `--k:${colour}` : "",
    onclick: () => { tab = key; if (sel >= 0 && !visible(sel)) select(-1, false); tabs(); prompt(); side(); fit(); if (view === "ground") groundUp(); },
  }, label, el("span", { class: "count" }, String(count)))));
  $("timing").textContent = `layout ${layoutMs.toFixed(1)} ms · wasm`;
}
function treePrompt() {
  const p = $("promptline");
  const what = sel >= 0 ? `${nodes[sel].name.toLowerCase()}: ${below.reduce((s, v) => s + v, 0)} beneath, ${above.reduce((s, v) => s + v, 0)} built on it.`
    : tab === "cycles" ? "concepts that rest on each other." : tab === "known" ? "what you have marked known." : `${n} concepts, from the ground up.`;
  if (view === "page" && sel >= 0) {
    p.replaceChildren(`${nodes[sel].name.toLowerCase()}, as a specimen: its facets, what it stands on, what grows from it.`, el("span", { class: "tri" }, "▶"),
      el("b", {}, "read on below. esc for the tree."));
  } else if (view === "ground") {
    p.replaceChildren(sel >= 0 ? `the path to ${nodes[sel].name.toLowerCase()}, in the order to learn it.` : "ground up: each concept after everything it rests on.",
      el("span", { class: "tri" }, "▶"), el("b", {}, sel >= 0 ? "read top to bottom. esc for everything." : "read top to bottom. click one for its path."));
  } else p.replaceChildren(what, el("span", { class: "tri" }, "▶"), el("b", {}, sel >= 0 ? "click another, or esc to step back." : "click a concept to see what it rests on."));
  const r = $("resultline");
  if (sel >= 0) r.replaceChildren(el("b", {}, nodes[sel].name.toLowerCase()), ` · level ${level(sel)} · rests on ${down[sel].length} directly · `,
    el("b", {}, String(below.reduce((s2, v) => s2 + v, 0))), " beneath it in all · ", el("b", {}, String(above.reduce((s2, v) => s2 + v, 0))), " built on it.");
  else r.replaceChildren("brightest, what most is built on: ", el("b", {}, [...Array(n).keys()].sort((a, b) => up[b].length - up[a].length).slice(0, 3).map((k) => nodes[k].name.toLowerCase()).join(" · ")), ".");
}

// ---- the label column
const row = (k) => el("li", {}, el("button", { style: `--k:${cyc(k) ? C.red : nodes[k].known ? C.green : srcOf(k)[1]}`, onclick: () => select(k) },
  nodes[k].name.toLowerCase(), el("small", {}, "L" + level(k))));
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function ditherBar(share, colour, seed) {
  if (philos()) { const i = document.createElement("i"); i.className = "solid"; i.style.width = `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`; i.style.setProperty("--c", colour); return i; }
  const cv = document.createElement("canvas"), H = 6, Wd = 90;
  cv.width = Wd; cv.height = H;
  const g = cv.getContext("2d"); g.fillStyle = colour;
  const full = Math.round(Wd * share);
  for (let x = 0; x < full; x++) for (let y = 0; y < H; y++) {
    const t = x / Math.max(1, full), v = Math.min(1, 0.42 + 1.1 * Math.pow(t, 0.8)) + (rnd(seed + x * 13 + y * 7) - 0.5) * 0.3;
    if (v * 16 > BAYER[(y % 4) * 4 + (x % 4)]) g.fillRect(x, y, 1, 1);
  }
  return cv;
}
function bars(items) {
  const top = Math.max(1, ...items.map((x) => x[1]));
  return el("div", { class: "bars" }, ...items.flatMap(([label, c, colour], j) => [
    el("span", { class: "lab" }, label), el("div", { class: "track" }, ditherBar(c / top, colour, j * 101)), el("span", { class: "n" }, String(c))]));
}
function treeSide() {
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
  s.append(el("p", { class: "acts" }, el("button", { class: "act open", onclick: () => { view = "page"; views(); show(); } }, "▸ open its page")));
  s.append(el("p", { class: "acts" }, d.known ? act("take it back", () => markKnown([sel], false), "it is no longer marked known") : act("▸ i know it", () => markKnown([sel], true), "mark it known: studied elsewhere")));
  if (d.facets.length) { s.append(el("h2", {}, "also called")); s.append(el("p", { class: "copy" }, d.facets.map((f) => f.toLowerCase()).join(" · "))); }
  s.append(el("h2", {}, `rests on · ${down[sel].length}`));
  s.append(down[sel].length ? el("ul", { class: "rows" }, ...down[sel].map(row)) : el("p", { class: "copy" }, "nothing. it is on the ground."));
  s.append(el("h2", {}, `built on it · ${up[sel].length}`));
  s.append(up[sel].length ? el("ul", { class: "rows" }, ...up[sel].map(row)) : el("p", { class: "copy" }, "nothing yet."));
  if (d.tags.length) s.append(el("p", { class: "copy", style: "margin-top:40px;color:var(--ink3)" }, d.tags.join(" · ")));
}

// ---- marking known: written through the Blood server (tree.exe takes the tree's lock)
let writing = false;
async function markKnown(ids, on) {
  if (writing || !ids.length) return;
  writing = true; side(); if (view === "ground") groundUp();
  try {
    const r = await fetch("/api/known", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: ids.map((i) => nodes[i].id), on }) });
    const got = await r.json().catch(() => ({}));
    if (!r.ok || got.error) throw new Error(got.error || "status " + r.status);
    for (const i of ids) nodes[i].known = on;
    knownCount = nodes.filter((d) => d.known).length;
    TABS.find((t) => t[0] === "known")[3] = knownCount;
    flash(on ? `${ids.length === 1 ? nodes[ids[0]].name.toLowerCase() : ids.length + " concepts"} marked known.` : `${nodes[ids[0]].name.toLowerCase()} taken back.`);
  } catch (e) {
    flash("not saved: " + e.message, true);
  }
  writing = false;
  tabs(); side(); prompt();
  if (view === "ground") groundUp(); else draw();
}
let flashTimer = 0;
function flash(text, bad = false) {
  const r = $("resultline");
  r.replaceChildren(el("span", { style: `color:${bad ? C.red : C.green}` }, "▸ "), text);
  clearTimeout(flashTimer); flashTimer = setTimeout(prompt, 3500);
}
const act = (label, onclick, title = "") => el("button", { class: "act", disabled: writing ? "" : null, title, onclick }, writing ? "saving…" : label);

// ---- selection
function select(i, frame = true) {
  sel = i;
  below = i >= 0 ? reach(i, true) : null; above = i >= 0 ? reach(i, false) : null;
  if (view === "page" && i < 0) view = "tree";
  views(); side(); prompt(); if (typeof crumbs === "function" && route.name === "tree") crumbs();
  if (view === "page") { facetOn = -1; show(); return; }
  if (view === "ground") { groundUp(); return; }
  if (i < 0) { draw(); return; }
  if (frame) { const ids = [...Array(n).keys()].filter((k) => k === i || below[k] || up[i].includes(k)); fit(ids); }
  if (reduced) { grow = 1; pulse = 1; draw(); return; }
  const start = performance.now();
  const tick = (now) => {
    grow = Math.min(1, (now - start) / 650); pulse = Math.min(1, Math.max(0, (now - start - 500) / 900));
    draw();
    if (pulse < 1 && sel === i) requestAnimationFrame(tick);
  };
  grow = 0; pulse = 0; requestAnimationFrame(tick);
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
  if (q && !/^(fit|ground|clear|up|ground up|list|tree|page|home|philos|blood|theme philos|theme blood)$/.test(q)) {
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
  if (word === "up" || word === "ground up" || word === "list") { view = "ground"; views(); show(); }
  else if (word === "page" && sel >= 0) { view = "page"; views(); show(); }
  else if (word === "theme philos" || word === "philos") setTheme("philos");
  else if (word === "theme blood" || word === "blood") setTheme("blood");
  else if (word === "home") go({ name: "home" });
  else if (word === "tree") { view = "tree"; views(); show(); }
  else if (word === "fit") fit();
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
  else if (e.key === "Escape" && view === "page") { view = "tree"; views(); show(); }
  else if (e.key === "Escape" && sel >= 0) { select(-1); fit(); }
});


// ---- a concept's page: a specimen plate (the concept as a lit, dithered sphere; its facets as craters, named by
// leader lines; what it rests on below, on a ground line; what is built on it rising above), then the lesson, the
// reference, the units that use it, and the facets in words.
const pageCache = new Map();
let facetOn = -1, plateHits = [];
const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function inline(t) {
  return esc(t).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1 ↗</a>');
}
function markdown(md) { // just enough for a lesson: headings, quotes, lists, tables, code, paragraphs
  const out = []; let para = [], list = [], code = null, table = [];
  const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  const flushTable = () => {
    if (!table.length) return;
    const rows = table.filter((l) => !/^\s*\|?\s*:?-{2,}/.test(l)), head = cells(rows[0] || "");
    out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    table = [];
  };
  const flush = () => { flushTable(); if (para.length) out.push(`<p>${inline(para.join(" "))}</p>`); para = []; if (list.length) out.push(`<ul>${list.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>`); list = []; };
  for (const line of md.split("\n")) {
    if (code !== null) { if (line.startsWith("```")) { out.push(`<pre>${esc(code.join("\n"))}</pre>`); code = null; } else code.push(line); continue; }
    if (line.startsWith("```")) { flush(); code = []; continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) { if (para.length || list.length) { const t = table; table = []; flush(); table = t; } table.push(line); continue; }
    if (table.length) flushTable();
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { flush(); out.push(`<h4>${inline(h[2])}</h4>`); continue; }
    if (line.startsWith(">")) { flush(); out.push(`<blockquote>${inline(line.replace(/^>\s?/, ""))}</blockquote>`); continue; }
    const li = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
    if (li) { if (para.length) { const keep = list; list = []; flush(); list = keep; } list.push(li[1]); continue; }
    if (list.length && /^\s+\S/.test(line)) { list[list.length - 1] += " " + line.trim(); continue; } // the item goes on
    if (!line.trim()) { flush(); continue; }
    para.push(line.trim());
  }
  flush();
  return out.join("");
}

// The sphere: lambert light from the upper left, craters where the facets are, a little mottling, then dithered.
function sphereImage(R, facets, on) {
  const S = 2, size = Math.ceil((R * 2 + 24) / S), c = size / 2, r = R / S;
  const cv = document.createElement("canvas"); cv.width = size; cv.height = size;
  const g = cv.getContext("2d"), img = g.createImageData(size, size), d = img.data;
  const lx = -0.55, ly = -0.62, lz = 0.56;
  const craters = facets.map((_, k) => {
    const lon = (rnd(k * 17 + 3) - 0.5) * 1.9, lat = (rnd(k * 29 + 5) - 0.5) * 1.5;
    return { x: Math.sin(lon) * Math.cos(lat), y: Math.sin(lat), z: Math.cos(lon) * Math.cos(lat), rad: 0.16 + rnd(k * 7) * 0.12 };
  });
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = (px - c) / r, y = (py - c) / r, rr = x * x + y * y, k = (py * size + px) * 4;
    let v = 0;
    if (rr <= 1) {
      const z = Math.sqrt(1 - rr);
      v = 0.05 + 0.95 * Math.pow(Math.max(0, x * lx + y * ly + z * lz), 1.15);
      v *= 0.86 + 0.28 * rnd(px * 3 + py * 977); // mottling
      for (let j = 0; j < craters.length; j++) {
        const cr = craters[j], dd = Math.hypot(x - cr.x, y - cr.y) / cr.rad;
        if (cr.z < 0.2 || dd > 1.25) continue;
        if (dd < 0.82) v *= 0.45 + 0.3 * dd; // the floor
        else if (dd < 1.05) v = Math.min(1, v * 1.5 + 0.12); // the rim catches the light
      }
    } else if (rr < 1.22) v = 0.09 * (1.22 - rr) / 0.22; // a faint halo
    const on1 = v * 16.5 > BAYER[(py & 3) * 4 + (px & 3)] + rnd(px * 13 + py * 31) * 0.8;
    d[k] = d[k + 1] = d[k + 2] = 242; d[k + 3] = on1 ? 255 : 0;
  }
  g.putImageData(img, 0, 0);
  return { cv, S, craters: craters.map((cr) => ({ ...cr, sx: cr.x * R, sy: cr.y * R, visible: cr.z >= 0.2 })) };
}

function drawPlate(cv, i, info) {
  const w = cv.clientWidth, h = cv.clientHeight, p = cv.getContext("2d"), dp = devicePixelRatio || 1;
  cv.width = w * dp; cv.height = h * dp; p.setTransform(dp, 0, 0, dp, 0, 0); p.clearRect(0, 0, w, h);
  plateHits = [];
  const R = Math.min(118, h * 0.27), cx = w / 2, cy = h * 0.44;
  const facets = info.facets;
  const sph = sphereImage(R, facets, facetOn);
  p.imageSmoothingEnabled = false;
  p.drawImage(sph.cv, cx - sph.cv.width * sph.S / 2, cy - sph.cv.height * sph.S / 2, sph.cv.width * sph.S, sph.cv.height * sph.S);
  const label = (text, x, y, colour, align, font, hit) => {
    p.font = font; p.fillStyle = colour; p.textAlign = align; p.textBaseline = "middle"; p.fillText(text, x, y);
    const tw = p.measureText(text).width, x0 = align === "right" ? x - tw : align === "center" ? x - tw / 2 : x;
    if (hit) plateHits.push({ box: [x0 - 4, y - 10, x0 + tw + 4, y + 10], ...hit });
  };
  // facets: leader lines from each crater out to its name, left or right of the sphere
  const vis = sph.craters.map((cr, k) => ({ ...cr, k })).filter((cr) => cr.visible);
  const left = vis.filter((cr) => cr.sx < 0).sort((a, b) => a.sy - b.sy), right = vis.filter((cr) => cr.sx >= 0).sort((a, b) => a.sy - b.sy);
  for (const [side, list] of [[-1, left], [1, right]]) {
    list.forEach((cr, j) => {
      const x0 = cx + cr.sx, y0 = cy + cr.sy, ly = cy - R * 0.8 + (j + 0.5) * ((R * 1.6) / Math.max(1, list.length));
      const xl = cx + side * (R + 70), on = cr.k === facetOn;
      p.strokeStyle = on ? C.ink : C.ink3; p.lineWidth = 1; p.beginPath(); p.moveTo(x0, y0); p.lineTo(cx + side * (R + 18), ly); p.lineTo(xl, ly); p.stroke();
      p.fillStyle = on ? C.ink : C.ink2; p.beginPath(); p.arc(x0, y0, 2.2, 0, 7); p.fill();
      if (on) { // a crosshair on the crater being read
        const rr = Math.max(9, cr.rad * R * 0.9);
        p.strokeStyle = C.ink; p.lineWidth = 1.4; p.beginPath(); p.arc(x0, y0, rr, 0, 7); p.stroke();
        p.beginPath(); p.moveTo(x0 - rr - 6, y0); p.lineTo(x0 - rr + 3, y0); p.moveTo(x0 + rr - 3, y0); p.lineTo(x0 + rr + 6, y0);
        p.moveTo(x0, y0 - rr - 6); p.lineTo(x0, y0 - rr + 3); p.moveTo(x0, y0 + rr - 3); p.lineTo(x0, y0 + rr + 6); p.stroke();
      }
      label(`${String(cr.k + 1).padStart(2, "0")}  ${facets[cr.k].name.toLowerCase()}`, xl + side * 8, ly, on ? C.ink : C.ink2, side < 0 ? "right" : "left", `12px "Fragment Mono", monospace`, { facet: cr.k });
    });
  }
  // what it rests on: a ground line beneath, leader lines down to each name
  const CAP = 7;
  const byWeight = (ks) => [...ks].sort((a, b) => up[b].length - up[a].length);
  const below1 = byWeight(down[i]).slice(0, CAP), gy = h - 46;
  p.strokeStyle = "rgba(242,242,242,0.18)"; p.beginPath(); p.moveTo(40, gy + 14); p.lineTo(w - 40, gy + 14); p.stroke();
  label("rests on", 40, gy + 30, C.ink3, "left", `500 10px "Martian Mono", monospace`);
  below1.forEach((k, j) => {
    const x = 60 + (j + 0.5) * ((w - 120) / below1.length);
    p.save(); p.strokeStyle = C.cyan; p.globalAlpha = 0.8; p.setLineDash([1.5, 3.5]); p.beginPath();
    p.moveTo(cx + (j - (below1.length - 1) / 2) * 6, cy + R); p.bezierCurveTo(cx, cy + R + 50, x, gy - 40, x, gy - 6); p.stroke(); p.restore();
    p.fillStyle = C.cyan; p.fillRect(x - 2, gy - 6, 4, 4);
    label(nodes[k].name.toLowerCase(), x, gy + 4 + (j % 2) * 15, C.cyan, "center", `11px "Fragment Mono", monospace`, { node: k });
  });
  if (down[i].length > CAP) label(`and ${down[i].length - CAP} more`, w - 40, gy + 30, C.ink3, "right", `11px "Fragment Mono", monospace`);
  // what is built on it: short streaks rising from the top, named
  const above1 = byWeight(up[i]).slice(0, CAP);
  above1.forEach((k, j) => {
    const x = cx + (j - (above1.length - 1) / 2) * Math.min(170, (w - 160) / Math.max(1, above1.length));
    const ly = 22 + (j % 2) * 16;
    p.save(); p.strokeStyle = C.yellow; p.globalAlpha = 0.85; p.setLineDash([1.5, 3.5]); p.beginPath(); p.moveTo(cx, cy - R - 4); p.quadraticCurveTo(cx, 60, x, ly + 12); p.stroke(); p.restore();
    label(nodes[k].name.toLowerCase(), x, ly, C.yellow, "center", `11px "Fragment Mono", monospace`, { node: k });
  });
  if (up[i].length > CAP) label(`and ${up[i].length - CAP} more built on it`, cx, 64, C.ink3, "center", `11px "Fragment Mono", monospace`);
  if (!above1.length) label("nothing is built on it yet", cx, 22, C.ink3, "center", `11px "Fragment Mono", monospace`);
  if (!facets.length) label("no facets: it is taught as one thing", cx, cy + R + 22, C.ink3, "center", `11px "Fragment Mono", monospace`);
}

async function page() {
  const g = $("page");
  if (sel < 0) { g.replaceChildren(el("p", { class: "copy" }, "pick a concept first.")); return; }
  const i = sel, d = nodes[i];
  g.replaceChildren(el("p", { class: "copy" }, "reading " + d.name.toLowerCase() + "…"));
  let info = pageCache.get(d.id);
  if (!info) {
    try { info = await (await fetch("/api/concept/" + encodeURIComponent(d.id))).json(); pageCache.set(d.id, info); }
    catch (e) { g.replaceChildren(el("p", { class: "copy" }, "could not read it: " + e.message)); return; }
  }
  if (sel !== i || view !== "page") return;
  const plate = el("canvas", { class: "plate", "aria-label": `${d.name}: its facets, what it rests on and what is built on it` });
  const sec = (title, note, ...body) => el("section", { class: "psec" }, el("div", { class: "plab" }, el("h3", {}, title), note ? el("p", {}, note) : null), el("div", { class: "pbody" }, ...body));
  const lessonBody = el("div", { class: "lesson" });
  if (info.lesson && info.lesson.text) lessonBody.innerHTML = markdown(info.lesson.text);
  else lessonBody.append(el("p", { class: "copy" }, "no lesson yet. the reference below is the best reading for now."));
  const ref = d.ref && d.ref.url ? el("figure", { class: "specimen" }, el("blockquote", {}, ...(info.reference || d.def || "").split(/\n+/).filter(Boolean).slice(0, 6).map((t) => el("p", {}, t))),
    el("figcaption", {}, el("a", { href: d.ref.url, target: "_blank", rel: "noopener" }, `${d.ref.source}: ${d.ref.title.toLowerCase()} ↗`))) : el("p", { class: "copy" }, "no reference yet.");
  const bySrc = new Map();
  for (const u of info.units) { const s = u.key.split("/")[0]; if (!bySrc.has(s)) bySrc.set(s, []); bySrc.get(s).push(u); }
  const used = el("div", {}, ...[...bySrc].map(([s, us]) => el("div", { class: "used" }, chip(short(s), (SRC[(srcIx.get(s) ?? 2) % SRC.length] || SRC[2])[0]),
    el("ul", { class: "rows" }, ...us.map((u) => el("li", {}, el("button", { class: "urow", onclick: () => go({ name: "unit", slug: s, unit: u.key.split("/")[1] || "" }) }, u.title.toLowerCase() || u.key, el("small", {}, u.key.split("/")[1] || ""))))))));
  const facetRows = el("ol", { class: "facets" }, ...info.facets.map((f, k) => el("li", { class: k === facetOn ? "on" : "", onclick: () => { facetOn = facetOn === k ? -1 : k; drawPlate(plate, i, info); [...facetRows.children].forEach((li, j) => li.className = j === facetOn ? "on" : ""); } },
    el("b", {}, String(k + 1).padStart(2, "0") + "  " + f.name.toLowerCase()), f.definition ? el("span", {}, f.definition) : null)));
  g.replaceChildren(
    el("div", { class: "platebox" }, plate, el("p", { class: "plate-cap" }, el("span", { class: "tri" }, "▶"), el("b", {}, info.facets.length ? "click a crater's name to read that facet." : "click a name to go to that concept."))),
    sec("the lesson", info.lesson ? `${info.lesson.kind === "standin" ? "a stand-in" : "a lesson"} · ${info.lesson.book.toLowerCase()}` : "none yet", lessonBody),
    sec("the reference", d.ref ? d.ref.source : "", ref),
    sec("used in", `${info.units.length} unit${info.units.length === 1 ? "" : "s"} rest on it`, info.units.length ? used : el("p", { class: "copy" }, "no unit rests on it directly.")),
    info.facets.length ? sec("facets", "taught inside its lesson", facetRows) : el("span"));
  requestAnimationFrame(() => drawPlate(plate, i, info));
  plate.addEventListener("click", (e) => {
    const r = plate.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const hit = plateHits.find((h) => mx >= h.box[0] && mx <= h.box[2] && my >= h.box[1] && my <= h.box[3]);
    if (!hit) return;
    if (hit.facet !== undefined) { facetOn = facetOn === hit.facet ? -1 : hit.facet; drawPlate(plate, i, info); [...facetRows.children].forEach((li, j) => li.className = j === facetOn ? "on" : ""); }
    else if (hit.node !== undefined) { facetOn = -1; select(hit.node, false); }
  });
  plate.addEventListener("mousemove", (e) => {
    const r = plate.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    plate.style.cursor = plateHits.some((h) => mx >= h.box[0] && mx <= h.box[2] && my >= h.box[1] && my <= h.box[3]) ? "pointer" : "default";
  });
  g.scrollTop = 0;
}

addEventListener("resize", () => { resize(); if (view === "page") page(); });

// ---- the rest of the app: home (the library), a source, a unit with your notes. The tree keeps its own views.
// Addresses: #/ home, #/source/<name>, #/unit/<name>/<unit>, #/tree, #/concept/<id>.
let route = { name: "home" };
const STAGES = [["convert", "readable text", C.cyan], ["prepare", "cut into units", C.orange], ["tutor", "taught, unit by unit", C.yellow], ["notes", "what you wrote", C.green]];
let libCache = null;
const srcCache = new Map();
const enc = encodeURIComponent;
const getJSON = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error((await r.text()).trim() || "status " + r.status); return r.json(); };
const ago = (ms) => { if (!ms) return "never"; const d = Math.floor((Date.now() - ms) / 86_400_000); return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 30 ? `${d} days ago` : `${Math.floor(d / 30)} months ago`; };
const kwords = (w) => w >= 1000 ? (w / 1000).toFixed(w >= 10000 ? 0 : 1) + "k words" : w + " words";
const titleOf = (s) => (s.title || s.slug).replace(/-the-complete-explanation/, "").replace(/-/g, " ").toLowerCase();
const stageReached = (s) => [s.converted, s.units > 0, s.ended > 0, s.notes > 0];

function go(r) {
  const h = r.name === "home" ? "#/" : r.name === "source" ? `#/source/${enc(r.slug)}` : r.name === "unit" ? `#/unit/${enc(r.slug)}/${r.unit}` : r.name === "concept" ? `#/concept/${r.id}` : "#/tree";
  if (location.hash !== h) location.hash = h; else applyRoute();
}
function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (parts[0] === "source" && parts[1]) return { name: "source", slug: parts[1] };
  if (parts[0] === "unit" && parts[1] && parts[2]) return { name: "unit", slug: parts[1], unit: parts[2] };
  if (parts[0] === "tree") return { name: "tree" };
  if (parts[0] === "concept" && at.has(parts[1])) return { name: "concept", id: parts[1] };
  return { name: "home" };
}
function applyRoute() {
  route = parseRoute();
  if (route.name === "concept") { route = { name: "tree" }; const k = at.get(parseRoute().id); view = "page"; select(k, false); }
  nav(); show();
}
function nav() {
  crumbs();
  const here = route.name === "tree" ? "tree" : "home";
  $("nav").replaceChildren(...[["home", "home"], ["tree", "tree"]].map(([key, label]) => el("button", {
    class: "tab", role: "tab", "aria-selected": String(here === key), onclick: () => go({ name: key }),
  }, label)));
  const treeOn = route.name === "tree";
  for (const id of ["views", "tabs"]) $(id).hidden = !treeOn;
  for (const sep of document.querySelectorAll(".tabsep")) sep.hidden = !treeOn;
}

// The side column and the prompt line follow the screen.
function side() { if (route.name === "tree") treeSide(); else if (route.name === "home") homeSide(); else if (route.name === "source") sourceSide(); else if (route.name === "unit") unitSide(); }
function prompt() {
  if (route.name === "tree") return treePrompt();
  const p = $("promptline"), r = $("resultline");
  const say = (a, b) => p.replaceChildren(a, el("span", { class: "tri" }, "▶"), el("b", {}, b));
  if (route.name === "home") { say("every source, where it stands.", "pick one up, or open the tree."); r.replaceChildren(); }
  if (route.name === "source") say("the source, unit by unit. the band above is the whole of it.", "click a slice or a unit to read it.");
  if (route.name === "unit") say("the unit's text, and your notes beside it.", "write as you read; ctrl+s keeps it.");
}

// ---- home
function homeSide() {
  const s = $("side"); s.replaceChildren();
  const L = libCache || [];
  const units = L.reduce((a, x) => a + x.units, 0), taught = L.reduce((a, x) => a + x.ended, 0), notes = L.reduce((a, x) => a + x.notes, 0);
  s.append(el("h1", { class: "wordmark" }, "morphe", el("i", {}, ".")));
  s.append(el("p", { class: "lede" }, chip(L.length + " sources", "cyan"), " turned into ", chip(units + " units", "orange"), ". ", chip(taught + " taught", "yellow"), ", ", chip(notes + " notes", "green"), " kept."));
  s.append(el("p", { class: "copy" }, "each source goes through four stages: made readable, cut into units, taught unit by unit, and kept as your notes. every concept it rests on sits on one tree."));
  s.append(el("a", { class: "go", href: "#/tree" }, "the prerequisite tree, " + n + " concepts ↗"));
  s.append(el("h2", {}, "shelves"));
  const shelves = [...new Set(L.map((x) => x.shelf))];
  s.append(bars(shelves.map((sh, j) => [sh.toLowerCase(), L.filter((x) => x.shelf === sh).length, [C.cyan, C.orange, C.yellow, C.green, C.violet, C.pink][j % 6]])));
}
async function home(g) {
  g.replaceChildren(el("p", { class: "copy" }, "reading the library…"));
  try { libCache = await getJSON("/api/library"); } catch (e) { g.replaceChildren(el("p", { class: "copy" }, "could not read the library: " + e.message)); return; }
  if (route.name !== "home") return;
  homeSide();
  const L = libCache, total = L.length;
  const sec = (title, note, ...body) => el("section", { class: "psec" }, el("div", { class: "plab" }, el("h3", {}, title), note ? el("p", {}, note) : null), el("div", { class: "pbody wide" }, ...body));
  // where every source stands: four rows, like a benchmark
  const flow = el("div", { class: "flow" }, ...STAGES.map(([name, line, colour], i) => {
    const c = L.filter((x) => stageReached(x)[i]).length;
    return el("div", { class: "flow-row" }, el("span", { class: "flow-n" }, String(101 + i)), el("b", {}, name), el("span", { class: "flow-line" }, line),
      el("div", { class: "track" }, ditherBar(c / Math.max(1, total), colour, i * 57)), el("span", { class: "flow-c" }, el("b", {}, String(c)), ` / ${total}`));
  }));
  // pick up where you left off: the sources studied lately
  const recent = L.filter((x) => x.last).sort((a, b) => b.last - a.last).slice(0, 6);
  const pick = el("ol", { class: "pick" }, ...recent.map((x) => el("li", {}, el("button", { onclick: () => go({ name: "source", slug: x.slug }) },
    el("span", { class: "pick-t" }, titleOf(x)), el("span", { class: "pick-m" }, `${x.ended} of ${x.units} taught · ${ago(x.last)}`),
    el("span", { class: "track" }, ditherBar(x.units ? x.ended / x.units : 0, C.yellow, x.units * 7)), el("span", { class: "pick-go" }, "▸ continue")))));
  // the library, shelf by shelf, each source with its four stage marks
  const shelves = [...new Set(L.map((x) => x.shelf))];
  const lib = el("div", {}, ...shelves.map((sh) => el("div", { class: "shelf" }, el("h4", {}, sh.toLowerCase(), el("small", {}, String(L.filter((x) => x.shelf === sh).length))),
    el("ul", { class: "srcs" }, ...L.filter((x) => x.shelf === sh).sort((a, b) => titleOf(a).localeCompare(titleOf(b))).map((x) => el("li", {}, el("button", { onclick: () => go({ name: "source", slug: x.slug }) },
      el("span", { class: "marks", title: STAGES.map(([nm], i) => `${nm}: ${stageReached(x)[i] ? "yes" : "not yet"}`).join(" · ") }, ...stageReached(x).map((on, i) => el("i", { style: on ? `background:${STAGES[i][2]}` : "" }))),
      el("span", { class: "srcs-t" }, titleOf(x)), el("small", {}, x.units ? `${x.units} units · ${kwords(x.words)}` : "not cut yet"))))))));
  g.replaceChildren(
    sec("where every source stands", `${total} sources`, flow),
    recent.length ? sec("pick up", "where you left off", pick) : el("span"),
    sec("the library", "every source, shelf by shelf", lib));
  g.scrollTop = 0;
}

// ---- a source
function sourceSide() {
  const s = $("side"); s.replaceChildren();
  const src = srcCache.get(route.slug), L = (libCache || []).find((x) => x.slug === route.slug);
  s.append(el("button", { class: "back", onclick: () => go({ name: "home" }) }, "← home"));
  s.append(el("h2", { class: "concept" }, src ? titleOf(src) : route.slug));
  if (!src) return;
  const ended = src.units.filter((u) => u.sitting === 2).length, started = src.units.filter((u) => u.sitting === 1).length;
  s.append(el("p", { class: "lede" }, chip(src.shelf, "ghost"), " ", chip(src.units.length + " units", "orange"), " ", chip(ended + " taught", "yellow")));
  const words = src.units.reduce((a, u) => a + u.words, 0);
  s.append(el("p", { class: "copy" }, `${kwords(words)}. ${ended} units taught, ${started} with a sitting made but not finished, ${src.units.length - ended - started} untouched. ${src.units.filter((u) => u.rests_on.length).length} planned on the tree.`));
  if (L && L.last) s.append(el("p", { class: "copy" }, "last studied " + ago(L.last) + "."));
  s.append(el("h2", {}, "your notes on it"));
  s.append(noteBox(src.slug, "_source", src.note, 6));
}
// A 5-pixel tile with one diagonal: untouched ground, as on the hatched tracks.
function hatchPattern(p) {
  const t = document.createElement("canvas"); t.width = 5; t.height = 5;
  const g = t.getContext("2d"); g.fillStyle = "rgba(242,242,242,0.38)";
  for (let k = 0; k < 5; k++) g.fillRect(4 - k, k, 1, 1);
  return p.createPattern(t, "repeat");
}
function coreSample(cv, src) {
  const w = cv.clientWidth, h = cv.clientHeight, p = cv.getContext("2d"), dp = devicePixelRatio || 1;
  cv.width = w * dp; cv.height = h * dp; p.setTransform(dp, 0, 0, dp, 0, 0); p.clearRect(0, 0, w, h);
  const total = src.units.reduce((a, u) => a + Math.max(u.words, 40), 0), top = 26, bh = h - top - 30;
  let x = 0; const hits = [];
  src.units.forEach((u, k) => {
    const uw = (Math.max(u.words, 40) / total) * w, x0 = Math.round(x), x1 = Math.round(x + uw) - 1;
    const colour = u.sitting === 2 ? C.green : u.sitting === 1 ? C.yellow : null;
    if (colour) { // dithered: taught is dense, a sitting made is half
      const dens = u.sitting === 2 ? 0.95 : 0.5;
      p.fillStyle = colour;
      for (let yy = 0; yy < bh; yy += 2) for (let xx = x0; xx < x1; xx += 2) if ((dens * 16) > BAYER[((yy >> 1) & 3) * 4 + ((xx >> 1) & 3)] + rnd(xx * 3 + yy * 11) * 2) p.fillRect(xx, top + yy, 2, 2);
    } else { // untouched: a hatched slice
      p.fillStyle = hatchPattern(p); p.fillRect(x0, top, x1 - x0, bh);
    }
    if (u.rests_on.length) { p.fillStyle = C.cyan; p.fillRect(x0, top - 5, Math.max(1, x1 - x0), 2); } // planned on the tree
    if (u.note) { p.fillStyle = C.ink; p.beginPath(); p.arc((x0 + x1) / 2, top + bh + 7, 2, 0, 7); p.fill(); } // a note of yours
    if (k === 0 || u.chapter !== src.units[k - 1].chapter) {
      p.fillStyle = C.ink3; p.font = `500 10px "Martian Mono", monospace`; p.textBaseline = "middle"; p.fillText(String(u.chapter), x0 + 2, 9);
      p.fillStyle = "rgba(242,242,242,0.35)"; p.fillRect(x0, 15, 1, top + bh - 15);
    }
    hits.push([x0, x1 + 1, k]);
    x += uw;
  });
  return hits;
}
async function sourceScreen(g) {
  g.replaceChildren(el("p", { class: "copy" }, "reading the source…"));
  let src;
  try { src = await getJSON("/api/source/" + enc(route.slug)); srcCache.set(route.slug, src); } catch (e) { g.replaceChildren(el("p", { class: "copy" }, "could not read it: " + e.message)); return; }
  if (!libCache) getJSON("/api/library").then((L) => { libCache = L; if (route.name === "source") sourceSide(); }).catch(() => {});
  if (route.name !== "source" || route.slug !== src.slug) return;
  sourceSide(); crumbs();
  const cv = el("canvas", { class: "sample", "aria-label": "the source as a band: each unit a slice as long as its text" });
  const legend = el("p", { class: "sample-key" }, el("i", { style: `background:${C.green}` }), "taught", el("i", { style: `background:${C.yellow}` }), "sitting made",
    el("i", { class: "hatch" }), "untouched", el("i", { style: `background:${C.cyan};height:2px` }), "planned on the tree", el("i", { class: "dotk" }), "your note");
  const chapters = [];
  for (const u of src.units) { if (!chapters.length || chapters[chapters.length - 1].n !== u.chapter) chapters.push({ n: u.chapter, title: u.chapter_title, units: [] }); chapters[chapters.length - 1].units.push(u); }
  const state = (u) => u.sitting === 2 ? chip("taught", "green") : u.sitting === 1 ? chip("sitting made", "yellow") : null;
  const body = el("div", {}, ...chapters.map((c) => el("section", { class: "psec tight" }, el("div", { class: "plab" }, el("h3", {}, "chapter " + c.n), el("p", {}, (c.title || "").toLowerCase())),
    el("div", { class: "pbody wide" }, el("ul", { class: "units" }, ...c.units.map((u) => el("li", {}, el("button", { onclick: () => go({ name: "unit", slug: src.slug, unit: u.id }) },
      el("span", { class: "u-id" }, u.id), el("span", { class: "u-t" }, (u.title || "untitled").toLowerCase()), state(u), u.note ? el("span", { class: "u-note", title: "your note" }, "✎") : null,
      u.rests_on.length ? el("span", { class: "u-rest" }, "rests on " + u.rests_on.length) : null, el("small", {}, kwords(u.words))))))))));
  g.replaceChildren(el("div", { class: "samplebox" }, cv, legend), body);
  let hits = [];
  requestAnimationFrame(() => { hits = coreSample(cv, src); });
  const at2 = (e) => { const r = cv.getBoundingClientRect(), mx = e.clientX - r.left; return hits.find(([a, b]) => mx >= a && mx < b); };
  cv.addEventListener("mousemove", (e) => {
    const hit = at2(e); cv.style.cursor = hit ? "pointer" : "default";
    if (hit) { const u = src.units[hit[2]]; $("resultline").replaceChildren(el("b", {}, u.id + "  " + (u.title || "").toLowerCase()), ` · ${kwords(u.words)} · ${u.sitting === 2 ? "taught" : u.sitting === 1 ? "sitting made" : "untouched"}${u.rests_on.length ? " · rests on " + u.rests_on.length : ""}`); }
  });
  cv.addEventListener("click", (e) => { const hit = at2(e); if (hit) go({ name: "unit", slug: src.slug, unit: src.units[hit[2]].id }); });
  g.scrollTop = 0;
}

// ---- a unit, and your notes
function noteBox(slug, unit, textNow, rows = 18) {
  const ta = el("textarea", { class: "note", rows: String(rows), spellcheck: "true", placeholder: unit === "_source" ? "what this source is about, for you…" : "what you take from this unit, in your words…" });
  ta.value = textNow || "";
  const st = el("span", { class: "note-st" }, textNow ? "kept" : "empty");
  let saved = ta.value;
  const save = async () => {
    if (ta.value === saved) return;
    st.textContent = "keeping…";
    try {
      const r = await fetch("/api/note", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, unit, text: ta.value }) });
      const got = await r.json().catch(() => ({}));
      if (!r.ok || got.error) throw new Error(got.error || "status " + r.status);
      saved = ta.value; st.textContent = "kept";
      const src = srcCache.get(slug); if (src) { if (unit === "_source") src.note = saved; else { const u = src.units.find((x) => x.id === unit); if (u) u.note = Boolean(saved.trim()); } }
    } catch (e) { st.textContent = "not kept: " + e.message; st.style.color = C.red; }
  };
  ta.addEventListener("input", () => { st.textContent = ta.value === saved ? "kept" : "not kept yet"; st.style.color = ""; });
  ta.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); } });
  ta.addEventListener("blur", save);
  return el("div", { class: "notebox" }, ta, el("div", { class: "note-bar" }, st, el("button", { class: "act", onclick: save }, "▸ keep it")));
}
function unitSide(info) {
  const s = $("side"); s.replaceChildren();
  const src = srcCache.get(route.slug), u = src && src.units.find((x) => x.id === route.unit);
  s.append(el("button", { class: "back", onclick: () => go({ name: "source", slug: route.slug }) }, "← " + (src ? titleOf(src) : route.slug)));
  s.append(el("h2", { class: "concept" }, ((info && info.title) || (u && u.title) || route.unit)));
  const tags = el("p", { class: "lede" }, chip(route.unit, "ghost"));
  if (info) tags.append(" ", chip(kwords(info.words), "ghost"));
  if (u && u.sitting === 2) tags.append(" ", chip("taught", "green")); else if (u && u.sitting === 1) tags.append(" ", chip("sitting made", "yellow"));
  s.append(tags);
  if (info && info.chapter_title) s.append(el("p", { class: "copy" }, "in " + info.chapter_title.toLowerCase() + "."));
  if (info && info.sitting) s.append(el("p", { class: "copy" }, `a sitting with ${info.sitting.model || "the tutor"}, ${info.sitting.turns} turn${info.sitting.turns === 1 ? "" : "s"}${info.sitting.ended ? ", finished" : ", not finished"}.`));
  if (u && u.rests_on.length) {
    s.append(el("h2", {}, `built on · ${u.rests_on.length}`));
    s.append(el("ul", { class: "rows" }, ...u.rests_on.filter((id) => at.has(id)).map((id) => { const k = at.get(id); return el("li", {}, el("button", { style: `--k:${nodes[k].known ? C.green : C.cyan}`, onclick: () => go({ name: "concept", id }) }, nodes[k].name.toLowerCase(), el("small", {}, nodes[k].known ? "known" : "L" + level(k)))); })));
  }
  if (u && u.terms.length) { s.append(el("h2", {}, "terms")); s.append(el("p", { class: "copy" }, u.terms.map((t) => t.toLowerCase()).join(" · "))); }
}
async function unitScreen(g) {
  g.replaceChildren(el("p", { class: "copy" }, "reading the unit…"));
  let info;
  try {
    if (!srcCache.has(route.slug)) srcCache.set(route.slug, await getJSON("/api/source/" + enc(route.slug)));
    info = await getJSON(`/api/unit/${enc(route.slug)}/${route.unit}`);
  } catch (e) { g.replaceChildren(el("p", { class: "copy" }, "could not read it: " + e.message)); return; }
  if (route.name !== "unit" || route.unit !== info.id) return;
  unitSide(info); crumbs();
  const src = srcCache.get(route.slug), k = src.units.findIndex((x) => x.id === info.id);
  const prev = src.units[k - 1], next = src.units[k + 1];
  const text = el("div", { class: "lesson" }); text.innerHTML = info.text ? markdown(info.text) : "<p>this unit has no text.</p>";
  const stepper = el("p", { class: "stepper" },
    prev ? el("button", { class: "act", onclick: () => go({ name: "unit", slug: route.slug, unit: prev.id }) }, "← " + prev.id + "  " + (prev.title || "").toLowerCase()) : el("span"),
    next ? el("button", { class: "act", onclick: () => go({ name: "unit", slug: route.slug, unit: next.id }) }, next.id + "  " + (next.title || "").toLowerCase() + " →") : el("span"));
  g.replaceChildren(el("div", { class: "reader" }, el("article", {}, text, stepper), el("aside", { class: "notes" }, el("h3", {}, "your notes"), el("p", {}, "the same notes as alt+n in the app."), noteBox(route.slug, info.id, info.note))));
  $("resultline").replaceChildren(el("b", {}, info.id + "  " + info.title.toLowerCase()), ` · ${kwords(info.words)} · unit ${k + 1} of ${src.units.length}`);
  g.scrollTop = 0;
}

function crumbs() {
  const c = $("crumbs"), parts = [["morphe", "#/"]];
  const src = route.slug ? srcCache.get(route.slug) : null;
  if (route.name === "source" || route.name === "unit") parts.push([src ? titleOf(src) : route.slug, `#/source/${enc(route.slug)}`]);
  if (route.name === "unit") parts.push([route.unit + (src && src.units.find((u) => u.id === route.unit) ? " " + (src.units.find((u) => u.id === route.unit).title || "").toLowerCase() : ""), ""]);
  if (route.name === "tree") { parts.push(["tree", "#/tree"]); if (sel >= 0) parts.push([nodes[sel].name.toLowerCase(), ""]); }
  c.replaceChildren(...parts.flatMap(([label, href], k) => {
    const last = k === parts.length - 1;
    const node = last && k > 0 ? el("span", { class: "here" }, label) : el("a", { href: href || "#/" }, label);
    return k ? [el("i", {}, "›"), node] : [node];
  }));
}
function themePick() {
  $("themepick").replaceChildren("theme", ...[["blood", "blood"], ["philos", "philos"]].map(([key, label]) => el("button", {
    "aria-pressed": String((philos() ? "philos" : "blood") === key), onclick: () => setTheme(key),
  }, label)));
}
function setTheme(t) {
  if (t === "philos") document.documentElement.dataset.theme = "philos"; else delete document.documentElement.dataset.theme;
  try { localStorage.setItem("morphe-theme", t); } catch {}
  readColours(); themePick(); show();
}

function renderScreen() {
  const g = $("screen");
  if (route.name === "home") home(g); else if (route.name === "source") sourceScreen(g); else if (route.name === "unit") unitScreen(g);
}
addEventListener("hashchange", applyRoute);
addEventListener("keydown", (e) => {
  if (e.altKey && e.key.toLowerCase() === "n") { const ta = document.querySelector(".notes textarea, .side textarea"); if (ta) { e.preventDefault(); ta.focus(); } }
});

await document.fonts.ready;
views(); tabs(); themePick(); resize(); fit(); applyRoute();
