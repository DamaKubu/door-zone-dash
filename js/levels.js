// levels: the scanned blocks and lanes, ride orders, level progress and records, the daily street, the ghost
"use strict";

// ---------------------------------------------------------------- the street: measured blocks stitched end to end
// blocks stitched end to end with a 14 m crossing between them. Each block is a level. The levels: the OS1 Max (Rev8) colour
// blocks, from calm (The Embarcadero, Gough St) to the squeeze (Jackson St, Chinatown); then the OS1-128 Pacific Heights
// blocks as a second set, the familiar opening first (never the same street twice in a row, easier blocks first).
// Endless and the daily street loop the Rev8 blocks. Numbers are within their own file; the Rev8 blocks come after the
// Pacific Heights ones in META.levels.
const REV8_ORDER = [2, 0, 1, 3, 4], PRACTICE_ORDER = [3, 4, 0, 1, 2];
const REV8_SHORT = ["Gough 1", "Gough 2", "Embarcadero", "Chinatown 1", "Chinatown 2"];
const PH_ORDER = [0, 1, 2, 6, 9, 3, 10, 7, 4, 12, 8, 14, 15, 11, 16, 13, 19, 17, 21, 18, 22, 20, 23], GAP = 14;
let ORDER = [], rev8Base = 0;
function levelList(set) {   // the levels of a set, as indices into META.levels
  if (set === "ph") { return PH_ORDER; }
  return REV8_ORDER.map((i) => rev8Base + i);
}
function rideOrder(r) {   // a level, then the rest of its set after it; practice from the blocks with the most parked cars; the daily street shuffled by its seed
  // never a short loop: a block is one street model and one set of dots, so it can't be laid down twice on the road at once
  const rev8 = levelList("rev8");
  if (r.kind === "level") {
    const list = levelList(r.set);
    return list.slice(r.level).concat(list.slice(0, r.level));
  }
  if (r.kind === "practice") { return PRACTICE_ORDER.map((i) => rev8Base + i); }
  if (r.kind === "daily") { return shuffled(rev8); }
  return rev8;
}
function shuffled(list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1)), t = out[i];
    out[i] = out[j]; out[j] = t;
  }
  return out;
}
const DOTS_AHEAD = 2, DOTS_TICK = 0.4, DECODE_SLICE = 60000;   // blocks of dots loaded ahead of the street; seconds between checks; points decoded between breathers
let META = null, LAYERS = null, segs = [];
const built = {};   // per level: street group (built once) and smoothed lane data
function prepare(li) {
  if (built[li]) return built[li];
  const level = META.levels[li], len = level.length, n = Math.ceil(len / 0.5) + 1;
  const group = buildStreet(level, { ext: GAP / 2, ground: false });
  const kr = (s) => level.kerb_right[Math.max(0, Math.min(level.kerb_right.length - 1, Math.round(s / 0.25)))];
  const kl = (s) => level.kerb_left[Math.max(0, Math.min(level.kerb_left.length - 1, Math.round(s / 0.25)))];
  // parked-car line: kerb or the inner edge of a right-hand parked car; min over ±8 m, then averaged over ±6 m:
  // smooth, and still never closer to a car than the raw line (each averaged value is a min over a window that contains s)
  const raw = new Float32Array(n), mn = new Float32Array(n), pr = new Float32Array(n), cc = new Float32Array(n), cs = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = i * 0.5; let v = kr(s);
    for (const c of level.cars) if (c.side === "right" && s > c.s0 - 0.5 && s < c.s1 + 0.5) v = Math.min(v, c.inner);
    raw[i] = v; cc[i] = (kr(s) - kl(s)) / 2;
  }
  for (let i = 0; i < n; i++) { let m = 99; for (let j = Math.max(0, i - 80); j <= Math.min(n - 1, i + 80); j++) m = Math.min(m, raw[j]); mn[i] = m; }
  for (let i = 0; i < n; i++) {
    let a = 0, b = 0, k = 0;
    for (let j = Math.max(0, i - 24); j <= Math.min(n - 1, i + 24); j++) { a += mn[j]; b += cc[j]; k++; }
    pr[i] = a / k; cs[i] = b / k;
  }
  const hinges = level.cars.filter((c) => c.side === "right" && c.s1 - c.s0 < 7 && c.s1 - c.s0 > 3).map((c) => ({ s: c.s1 - 1.6, x: c.inner }));
  // what stands on the right-hand sidewalk in the scan: trees, poles, hydrants and bins (offset in from the kerb)
  const sc = level.scene || {}, walkObs = [];
  // where the drawn street put them (shownOff): it moves trees off building fronts and drops poles and bins inside them
  for (const t of sc.trees || []) { if (t.side === "right") { walkObs.push({ kind: "tree", s: t.s, off: t.shownOff, ls: 0.45, lo: 0.45, h: 9 }); } }
  for (const p of sc.poles || []) { if (p.side === "right" && p.shownOff !== null) { walkObs.push({ kind: "pole", s: p.s, off: p.shownOff, ls: 0.2, lo: 0.2, h: Math.max(p.h, 0.6) }); } }
  for (const b of sc.boxes || []) {
    if (b.side === "right" && b.shownOff !== null) { walkObs.push({ kind: b.h < 1.1 ? "hydrant" : "bin", s: b.s, off: b.shownOff, ls: Math.max(b.ls, 0.3), lo: Math.max(b.lo, 0.3), h: b.h >= 2.1 ? 1.2 : Math.max(b.h, 0.5) }); }
  }
  const walkOff = sidewalkLine(level, walkObs, kr);
  return (built[li] = { li, level, len, group, pr, cs, hinges, raw, walkObs, walkOff, dots: null, failed: false });
}
function sidewalkLine(level, obs, kr) {   // the line you ride on the right sidewalk, as an offset in from the smoothed kerb every half metre:
  // the cheapest path that keeps clear of the trees, poles, hydrants and bins and half a metre off the buildings, and only drifts sideways gently
  const n = Math.ceil(level.length / 0.5) + 1, k = WALK_OFFS.length, avg = new Float32Array(n), room = new Float32Array(n).fill(WALK_OFFS[k - 1]);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = -8; j <= 8; j++) { sum += kr(Math.max(0, Math.min(level.length, (i + j) * 0.5))); }
    avg[i] = sum / 17;
  }
  for (const b of (level.scene && level.scene.buildings) || []) {
    if (b.side !== "right") { continue; }
    for (let i = Math.max(0, Math.floor(b.s0 * 2)); i <= Math.min(n - 1, Math.ceil(b.s1 * 2)); i++) { room[i] = Math.min(room[i], kr(i * 0.5) + b.off - avg[i] - 0.5); }
  }
  const cost = new Float32Array(n * k);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < k; j++) { cost[i * k + j] = Math.abs(WALK_OFFS[j] - SIDE_OFF) + (WALK_OFFS[j] > room[i] ? 40 : 0); }
  }
  for (const ob of obs) {
    const rel = kr(ob.s) + ob.off, i0 = Math.max(0, Math.floor((ob.s - ob.ls / 2 - 1.0) * 2)), i1 = Math.min(n - 1, Math.ceil((ob.s + ob.ls / 2 + 1.0) * 2));
    for (let i = i0; i <= i1; i++) {
      for (let j = 0; j < k; j++) {
        if (Math.abs(avg[i] + WALK_OFFS[j] - rel) < ob.lo / 2 + 0.45) { cost[i * k + j] += 100; }
      }
    }
  }
  const total = new Float32Array(n * k), from = new Int8Array(n * k), start = WALK_OFFS.indexOf(SIDE_OFF);
  for (let j = 0; j < k; j++) { total[j] = cost[j] + (j === start ? 0 : 1000); }
  for (let i = 1; i < n; i++) {
    for (let j = 0; j < k; j++) {
      let bestJ = j;
      for (let d = -1; d <= 1; d++) {
        const q = j + d;
        if (q >= 0 && q < k && total[(i - 1) * k + q] + Math.abs(d) * 0.3 < total[(i - 1) * k + bestJ] + Math.abs(bestJ - j) * 0.3) { bestJ = q; }
      }
      total[i * k + j] = total[(i - 1) * k + bestJ] + Math.abs(bestJ - j) * 0.3 + cost[i * k + j] + (i === n - 1 && j !== start ? 1000 : 0);
      from[i * k + j] = bestJ;
    }
  }
  const off = new Float32Array(n);
  let j = start;
  for (let i = n - 1; i >= 0; i--) { off[i] = WALK_OFFS[j]; j = from[i * k + j]; }
  return off;
}
function addSeg() {
  const k = segs.length ? segs[segs.length - 1].k + 1 : 0, prev = segs[segs.length - 1];
  const d = prepare(ORDER[k % ORDER.length]);
  if (segs.some((q) => q.d === d)) { console.error("block " + d.li + " is already on the road: the ride order loops too soon"); }
  const S = prev ? prev.S + prev.len + GAP : 0;
  d.group.position.z = -S; scene.add(d.group);
  if (d.dots) { d.dots.position.z = -S; scene.add(d.dots); }
  d.group.visible = look === "street" || !d.dots;
  if (d.dots) { d.dots.visible = look !== "street"; }
  let cross = null;
  if (prev) {
    cross = crossingDots(); cross.position.z = -(prev.S + prev.len); cross.visible = look !== "street" && !!d.dots; scene.add(cross);
  }
  segs.push({ k, S, len: d.len, d, group: d.group, cross, hinges: d.hinges.map((h) => ({ s: S + h.s, x: h.x, used: false })) });
}
function hardLine(s) {   // the raw kerb/parked-car line where you are (no smoothing); 99 in the crossings
  for (const g of segs) if (s >= g.S && s <= g.S + g.len) return g.d.raw[Math.max(0, Math.min(g.d.raw.length - 1, Math.round((s - g.S) / 0.5)))];
  // in a crossing: hold the tighter of the two block ends, so the lane doesn't swing right and back
  for (let k = 0; k + 1 < segs.length; k++) if (s > segs[k].S + segs[k].len && s < segs[k + 1].S) return Math.min(segs[k].d.raw[segs[k].d.raw.length - 1], segs[k + 1].d.raw[0]);
  return 99;
}
function at(g, t) { const i = Math.max(0, Math.min(g.d.pr.length - 1, Math.round(t / 0.5))); return [g.d.pr[i], g.d.cs[i]]; }
function geo(s) {
  let i = 0;
  for (let k = 0; k < segs.length; k++) if (s >= segs[k].S - GAP) i = k;
  let p = segs[i], q = segs[i + 1];
  if (s < p.S && i > 0) { q = p; p = segs[i - 1]; }
  const a = at(p, Math.min(p.len, Math.max(0, s - p.S)));
  if (!q) return { pr: a[0], c: a[1] };
  // across the crossing between blocks: ease from the end of one block to the start of the next over ±8 m
  const z0 = p.S + p.len - 8, z1 = q.S + 8;
  if (s <= z0) return { pr: a[0], c: a[1] };
  const b = at(q, Math.max(0, s - q.S)), w0 = Math.min(1, (s - z0) / (z1 - z0)), w = w0 * w0 * (3 - 2 * w0);
  let pr = a[0] + (b[0] - a[0]) * w, c = a[1] + (b[1] - a[1]) * w;
  return { pr, c };
}
const laneCache = new Map(), rawCache = new Map();
function rawLanes(key) {
  let v = rawCache.get(key);
  if (v) return v;
  const g = geo(key / 2);
  const A = g.pr - 0.85, C = Math.min(g.c + 0.75, A - 2.6);
  v = [A, (A + C) / 2, C]; rawCache.set(key, v);
  if (rawCache.size > 6000) rawCache.clear();
  return v;
}
const clipCache = new Map();
function clipA(key) {   // no swinging right and back: never further right than the line on both sides within 30 m
  let v = clipCache.get(key);
  if (v !== undefined) return v;
  let l = 99, r = 99;
  for (let j = 1; j <= 60; j++) { l = Math.min(l, rawLanes(key - j)[0]); r = Math.min(r, rawLanes(key + j)[0]); }
  v = Math.min(rawLanes(key)[0], Math.max(l, r)); clipCache.set(key, v);
  if (clipCache.size > 6000) clipCache.clear();
  return v;
}
function lanes(s) {
  // door zone | middle | beside the centre line; averaged over ±6 m so lanes bend instead of stepping
  const key = Math.round(s * 2);
  let v = laneCache.get(key);
  if (v) return v;
  const sum = [0, 0, 0];
  for (let j = -12; j <= 12; j++) { const r = rawLanes(key + j); sum[0] += clipA(key + j); sum[1] += r[1]; sum[2] += r[2]; }
  // stay 0.85 m off any parked car within ±2 m, easing in and out at 15 cm per metre so the lane bends rather than jumps
  let hard = 99; for (let j = -60; j <= 60; j++) hard = Math.min(hard, hardLine((key + j) / 2) + Math.max(0, Math.abs(j) * 0.5 - 2) * 0.15);
  v = [Math.min(sum[0] / 25, hard - 0.85), 0, sum[2] / 25];
  v[2] = Math.min(v[2], v[0] - 2.6); v[1] = (v[0] + v[2]) / 2;
  v[1] = (v[0] + v[2]) / 2;
  laneCache.set(key, v);
  if (laneCache.size > 4000) laneCache.clear();
  return v;
}
const laneX = (i, s) => {   // between half-metre samples, interpolate; lane -1 is the sidewalk
  if (i === SIDEWALK) { return sidewalkX(s); }
  const a = Math.floor(s * 2) / 2, f = (s - a) * 2, u = lanes(a)[i], v = lanes(a + 0.5)[i];
  return u + (v - u) * f;
};
function kerbRightAt(s) {   // the right kerb line where you are; across a crossing, eased from one block's end to the next one's start
  for (const g of segs) {
    if (s >= g.S && s <= g.S + g.len) { const k = g.d.level.kerb_right; return k[Math.max(0, Math.min(k.length - 1, Math.round((s - g.S) / 0.25)))]; }
  }
  for (let k = 0; k + 1 < segs.length; k++) {
    const a = segs[k], b = segs[k + 1];
    if (s > a.S + a.len && s < b.S) {
      const ka = a.d.level.kerb_right, kb = b.d.level.kerb_right, f = (s - a.S - a.len) / (b.S - a.S - a.len);
      return ka[ka.length - 1] + (kb[0] - ka[ka.length - 1]) * f;
    }
  }
  return 5;
}
const walkCache = new Map();
function sidewalkX(s) {   // where you ride on the sidewalk: the kerb averaged over ±4 m so it doesn't wiggle, plus the line that weaves round obstacles
  const a = Math.floor(s * 2) / 2, f = (s - a) * 2;
  return walkAt(a) + (walkAt(a + 0.5) - walkAt(a)) * f;
}
function walkAt(s) {
  const key = Math.round(s * 2);
  let v = walkCache.get(key);
  if (v !== undefined) { return v; }
  let sum = 0;
  for (let j = -8; j <= 8; j++) { sum += kerbRightAt((key + j) / 2); }
  const g = segAt(key / 2);
  let off = SIDE_OFF;
  if (g) { off = g.d.walkOff[Math.max(0, Math.min(g.d.walkOff.length - 1, Math.round((key / 2 - g.S) * 2)))]; }
  v = sum / 17 + off; walkCache.set(key, v);
  if (walkCache.size > 4000) { walkCache.clear(); }
  return v;
}
function kerbLeftAt(s) {   // the left kerb, as a distance from the centreline (so the left sidewalk is at minus this)
  const g = segAt(s);
  if (!g) { return 7; }
  const k = g.d.level.kerb_left;
  return k[Math.max(0, Math.min(k.length - 1, Math.round((s - g.S) / 0.25)))];
}
function parkedCarAt(s0, s1) {   // is a scanned parked car on the right between s0 and s1? Then you can't get past it onto the kerb
  for (const g of segs) {
    for (const c of g.d.level.cars) {
      if (c.side === "right" && g.S + c.s0 < s1 && g.S + c.s1 > s0) { return true; }
    }
  }
  return false;
}
function segAt(s) {
  for (const g of segs) {
    if (s >= g.S && s <= g.S + g.len) { return g; }
  }
  return null;
}
function laneOfX(x, s) {   // the nearest lane to a spot across the road (people walk across them)
  let best = 0, gap = 99;
  for (const i of [SIDEWALK, 0, 1, 2]) {
    const d = Math.abs(laneX(i, s) - x);
    if (d < gap) { gap = d; best = i; }
  }
  return best;
}
const oncomingX = (s) => geo(s).c - 1.9;
function oneWayAt(s) {   // 1 in a one-way block, 0 in a two-way one, easing across the crossing between them
  let w = 0;
  for (const q of segs) {
    if (!q.d.level.one_way) { continue; }
    const into = Math.min(s - (q.S - GAP), q.S + q.len + GAP - s) / GAP;
    w = Math.max(w, Math.max(0, Math.min(1, into)));
  }
  return w;
}

function passAt(s) {   // scanned free width and pass class where you are; null in a crossing
  for (const q of segs) {
    if (s >= q.S && s <= q.S + q.len) {
      const st = q.d.level.stations, i = Math.max(0, Math.min(st.cls.length - 1, Math.floor((s - q.S) / 0.5)));
      return { free: st.free[i], cls: st.cls[i] };
    }
  }
  return null;
}
function sideShare(level) {   // share of the block, on the side you ride, with a legal pass outside the door zone
  const cls = level.stations.cls;
  let n = 0;
  for (const c of cls) {
    if (c === 0) { n++; }
  }
  return Math.round(100 * n / cls.length);
}
function blockAt(s) {   // the block you are riding into: it counts from a few metres before its first kerb
  let here = null;
  for (const q of segs) {
    if (s >= q.S - 4) { here = q; }
  }
  return here;
}

function saveRecord(score, sense, stars) {   // per level (and endless, and each day's daily): best score, best street sense, most stars; returns what was there before
  if (run.kind === "practice") { return null; }
  const recs = store.get("dash-records", {});
  let key = run.kind;
  if (run.kind === "level") { key = levelKey(run.set, run.level); }
  if (run.kind === "daily") { key = "daily:" + today(); }
  const was = recs[key] || null, now = { score, sense, stars, dist: Math.round(P.dist) };
  if (was) {
    now.score = Math.max(was.score, score); now.stars = Math.max(was.stars, stars); now.dist = Math.max(was.dist, now.dist);
    if (was.sense !== null && (sense === null || was.sense > sense)) { now.sense = was.sense; }
  }
  recs[key] = now;
  store.set("dash-records", recs);
  if (run.kind === "daily") { saveDay(); }
  return was;
}
function saveDay() {   // the days you rode the daily street, for the streak (a record, never a penalty)
  const days = store.get("dash-days", []), d = today();
  if (!days.includes(d)) { days.push(d); }
  store.set("dash-days", days.slice(-400));
}
function streaks() {   // days in a row up to today, and the longest run of days
  const set = new Set(store.get("dash-days", [])), day = new Date();
  let now = 0;
  while (set.has(dateKey(day))) { now++; day.setDate(day.getDate() - 1); }
  let longest = 0, len = 0, prev = null;
  for (const d of Array.from(set).sort()) {
    const t = new Date(d + "T12:00:00");
    len = prev && Math.round((t - prev) / 86400000) === 1 ? len + 1 : 1;
    longest = Math.max(longest, len); prev = t;
  }
  return { now, longest };
}
function dateKey(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }

function seedKeyFor(kind, arg) {   // the same seed, the same street and traffic: levels, the daily street and practice; endless is new every time
  if (kind === "level") { return "level:" + arg[0] + ":" + arg[1]; }
  if (kind === "daily") { return "daily:" + today(); }
  if (kind === "practice") { return "practice:" + arg; }
  return null;
}
function today() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function dayLabel() { return new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" }); }

function levelKey(set, i) { return "level:" + set + ":" + i; }
function cleared(set, i) {
  const rec = store.get("dash-records", {})[levelKey(set, i)];
  return !!(rec && rec.stars > 0);
}
function unlocked(set, i) { return i === 0 || cleared(set, i - 1); }
function nextLevel(set) {   // the first level not yet cleared, or -1 when all are
  const n = levelList(set).length;
  for (let i = 0; i < n; i++) {
    if (!cleared(set, i)) { return i; }
  }
  return -1;
}
function starsHtml(n) {
  let html = "";
  for (let i = 0; i < 3; i++) { html += i < n ? "★" : `<span class="off">★</span>`; }
  return html;
}

// ---------------------------------------------------------------- the ghost: a faint rider where your best go on this seed was at this moment
const GHOST_MAT = new THREE.MeshBasicMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.28, depthWrite: false });
const ghostRider = makeGhost();
function makeGhost() {
  const g = makeRider();
  g.traverse((m) => {
    if (m.material) { m.material = GHOST_MAT; }
  });
  for (const [key] of INJURIES) { g.userData[key].visible = false; }
  g.scale.setScalar(0.85); g.visible = false; scene.add(g);
  return g;
}
function setGhost(on) { ghostOn = on; store.set("dash-ghost-on", on); paintSettings(); }
function updateGhost() {
  const G = run && ghostOn && mode === "ride" ? run.ghost : null;
  if (!G) { ghostRider.visible = false; return; }
  const f = run.t / SAMPLE_T, i = Math.floor(f), p = G.p;
  if ((i + 1) * 3 >= p.length) { ghostRider.visible = false; return; }
  const k = f - i, a = i * 3, b = a + 3;
  ghostRider.position.set(p[a] + (p[b] - p[a]) * k, p[a + 1] + (p[b + 1] - p[a + 1]) * k, p[a + 2] + (p[b + 2] - p[a + 2]) * k);
  ghostRider.visible = true;
}
function saveGhost(score) {   // keep the best go on this seed, a tenth of a second at a time
  if (!run.seedKey || run.samples.length < 10) { return; }
  const key = "dash-ghost:" + run.seedKey, old = store.get(key, null);
  if (old && old.score >= score) { return; }
  const p = [];
  for (const q of run.samples) { p.push(Math.round(q.x * 100) / 100, Math.round(q.y * 100) / 100, Math.round(q.z * 100) / 100); }
  store.set(key, { score, p });
}
