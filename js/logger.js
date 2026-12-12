// logger: the play log for phone testing (frame times, inputs, jumps, events, crashes, dot loads, errors), kept in this browser only; Settings → Play log copies it
"use strict";

// Nothing leaves the device: the log lives in memory and in localStorage (the last few runs, about 200 KB at most).
// Frame times are counted into a fixed 1 ms histogram and written once a second, so riding costs no allocations per frame.
const LOG_KEY = "dash-playlog", LOG_ON_KEY = "dash-playlog-on", LOG_VERSION = 1;
const LOG_CAP = 200000, LOG_RUNS = 8, LOG_SAVE_EVERY = 30000, LOG_LONG_MS = 33, LOG_HIST = 101;
const LOG_LIST_MAX = 2500, LOG_FPS_MAX = 3600, LOG_ERR_MAX = 40, LOG_IDLE_MAX = 40;
const LOG_STALL_MS = 1000;   // a frame this long is the page put away or frozen: logged as a stall, not counted in the frame times
const LOG_JUMP_WAIT = 300, LOG_ERR_SAVE = 2000;   // ms a jump press may wait (buffer, landing) before it counts as missed; ms between saves while errors come in
const LOG_KEYS = {   // the order of the fields in each list, so the copied text stays small
  fps: ["s", "frames", "avg_ms", "p95_ms", "max_ms", "long"],
  in: ["ms", "src", "action", "outcome"],
  lanes: ["ms", "from", "to"],
  jumps: ["ms", "kind", "takeoff_y", "peak_y", "land_y", "on", "air_ms"],
  ev: ["ms", "kind", "info"],
  dots: ["ms", "block", "load_ms", "ok", "kb"],
  err: ["ms", "message", "where"],
};
const LOG_LANE_KEYS = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "jump", KeyW: "jump", Space: "jump", ArrowDown: "drop", KeyS: "drop" };

const playLog = {
  on: store.get(LOG_ON_KEY, true),
  data: loadPlayLog(),
  cur: null,
  hist: new Uint32Array(LOG_HIST),   // this second's frame times, 1 ms a bucket (the last one is 100 ms and over)
  sec: { t0: 0, n: 0, sum: 0, max: 0, long: 0 },
  lastNow: 0, wasRiding: false, lastLow: low, lastBlock: null,
  air: false, airAt: 0, peak: 0, jumpKind: "auto",
  pendIn: null, pendAt: 0,
  pre: { mode: "", lane: 0, t: 1, air: false, wantUp: false, wantDown: false, touch: null, done: false },
  lastSave: 0, gpu: "",

  runStart() {
    if (!this.on) { return; }
    this.closeRun("quit");
    const prev = this.data.runs[this.data.runs.length - 1];
    this.cur = { at: new Date().toISOString(), kind: run.kind, set: run.set, level: run.level, seed: run.seedKey || "",
      retry: Boolean(prev && prev.seed && prev.seed === run.seedKey), dev: this.device(), t0: performance.now(), end: null,
      fps: [], hist: new Array(LOG_HIST).fill(0), in: [], lanes: [], jumps: [], ev: [], hits: [], dots: [], err: [], no_dots_s: 0, cut: 0 };
    this.data.runs.push(this.cur);
    while (this.data.runs.length > LOG_RUNS) { this.data.runs.shift(); }
    this.resetSecond(performance.now());
    this.air = false; this.lastBlock = null; this.pendIn = null; this.lastLow = low;
  },
  runEnd(how) {
    if (!this.cur) { return; }
    this.closeRun(how);
    this.save();
  },
  frame(now) {
    if (!this.on) { return; }
    const dt = now - this.lastNow, riding = mode === "ride" && this.cur !== null;
    this.lastNow = now;
    if (riding && this.wasRiding && dt > LOG_STALL_MS) { this.event("stall", Math.round(dt)); }
    else if (riding && this.wasRiding) {
      const s = this.sec;
      s.n++; s.sum += dt;
      if (dt > s.max) { s.max = dt; }
      if (dt > LOG_LONG_MS) { s.long++; }
      this.hist[Math.min(LOG_HIST - 1, Math.floor(dt))]++;
    }
    if (riding && !this.wasRiding) { this.resetSecond(now); }
    this.wasRiding = riding;
    if (!riding) { return; }
    this.watchAir(now);
    if (this.pendIn !== null && now - this.pendAt > LOG_JUMP_WAIT) { this.pendIn[3] = "missed"; this.pendIn = null; }
    if (now - this.sec.t0 >= 1000) { this.endSecond(now); }
  },
  takeoff() {   // a jump you asked for left the ground
    if (!this.cur) { return; }
    this.jumpKind = "jump";
    if (this.pendIn !== null) { this.pendIn = null; }
  },
  land(h, by) {
    if (!this.cur) { return; }
    let on = "street";
    if (h > 0.2) { on = by ? by.kind : "roof"; }
    else if (h > 0.1) { on = "kerb"; }
    const peak = this.air ? Math.max(this.peak, P.takeoffY) : P.takeoffY, airMs = this.air ? Math.round(performance.now() - this.airAt) : 0;
    this.push(this.cur.jumps, [this.ms(), this.jumpKind, round2(P.takeoffY), round2(peak), round2(h), on, airMs]);
    this.air = false; this.jumpKind = "auto";
  },
  lane(from, to) {
    if (!this.cur) { return; }
    this.push(this.cur.lanes, [this.ms(), from, to]);
    if (to === SIDEWALK && from !== SIDEWALK) { this.event("kerb-up"); }
    if (from === SIDEWALK && to !== SIDEWALK) { this.event("kerb-down"); }
  },
  event(kind, info) {
    if (!this.cur) { return; }
    this.push(this.cur.ev, [this.ms(), kind, info === undefined ? "" : info]);
  },
  crash(o, light) {
    if (!this.cur) { return; }
    const hit = { ms: this.ms(), kind: o.kind, ends: !light, kmh: Math.round(P.v * 3.6), lane: P.lane, obj_lane: o.lane === undefined ? null : o.lane,
      ds: round2(o.s - P.s), dx: null, y: round2(P.y), h: o.h === undefined ? null : round2(o.h), air: P.air, shown: null, in_view: null, cam_m: null,
      dots: Boolean(P.block && P.block.d.dots), cam: camMode };
    if (o.mesh) {
      hit.dx = round2(o.mesh.position.x - P.x);
      hit.shown = o.mesh.visible && o.mesh.parent !== null;
      LOG_BOX.setFromObject(o.mesh);
      LOG_FRUSTUM.setFromProjectionMatrix(LOG_MATRIX.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      hit.in_view = LOG_FRUSTUM.intersectsBox(LOG_BOX);
      hit.cam_m = round2(LOG_BOX.distanceToPoint(camera.position));
    }
    this.push(this.cur.hits, hit);
  },
  dotsLoaded(li, ms, ok, bytes) {
    if (!this.on) { return; }
    const row = [this.cur ? this.ms() : Math.round(performance.now()), li, Math.round(ms), ok, Math.round(bytes / 1024)];
    if (this.cur) { this.push(this.cur.dots, row); }
    else { this.idle(this.data.idle.dots, row); }
  },
  error(message, where) {
    if (!this.on) { return; }
    const row = [this.cur ? this.ms() : Math.round(performance.now()), String(message).slice(0, 300), String(where).slice(0, 300)];
    if (this.cur && this.cur.err.length < LOG_ERR_MAX) { this.cur.err.push(row); }
    else if (!this.cur) { this.idle(this.data.idle.err, row); }
    if (performance.now() - this.lastSave > LOG_ERR_SAVE) { this.save(); }
  },
  snapshot() {   // before main.js sees an input: what it may change
    const p = this.pre;
    p.mode = mode; p.touch = touch; p.done = touch !== null && touch.done;
    if (P) { p.lane = P.lane; p.t = P.t; p.air = P.air; p.wantUp = P.wantUp; p.wantDown = P.wantDown; }
  },
  keyDone(e) {   // after main.js handled a key
    const action = LOG_LANE_KEYS[e.code];
    if (!this.cur || action === undefined) { return; }
    this.input("key" + (e.repeat ? "-repeat" : ""), action);
  },
  moveDone(e) {   // after main.js handled a finger move: did it just call it a swipe?
    if (!this.cur || this.pre.touch === null || this.pre.done || touch === null || !touch.done) { return; }
    const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
    let action = dy < 0 ? "jump" : "drop";
    if (Math.abs(dx) > Math.abs(dy)) { action = dx < 0 ? "left" : "right"; }
    this.input(e.pointerType + "-swipe", action);
  },
  upDone(e) {   // after main.js handled a finger lift: a tap is a jump while riding, otherwise start, skip or retry
    if (!this.cur || this.pre.touch === null || this.pre.done) { return; }
    this.input(e.pointerType + "-tap", this.pre.mode === "ride" ? "jump" : "next");
  },
  input(src, action) {
    const p = this.pre, row = [this.ms(), src, action, "ok"];
    if (p.mode !== "ride") { row[3] = mode !== p.mode ? "ok:" + mode : "ignored:" + p.mode; }
    else if (action === "left" || action === "right") { row[3] = this.laneOutcome(); }
    else if (action === "jump") {
      if (this.pendIn !== null) { this.pendIn[3] = "doubled"; }
      row[3] = p.air ? "buffered" : "ok";
      this.pendIn = row; this.pendAt = performance.now();
    }
    else if (action === "drop") { row[3] = p.air ? "ok" : "ignored:ground"; }
    this.push(this.cur.in, row);
  },
  copyText() {
    this.closeSecondForCopy();
    const out = { v: LOG_VERSION, made: new Date().toISOString(), game: document.title, keys: LOG_KEYS, idle: this.data.idle, runs: this.data.runs.map(compactRun) };
    return "Door Zone Dash play log · " + this.summary() + "\n" + JSON.stringify(out);
  },
  summary() {
    const runs = this.data.runs, hist = new Array(LOG_HIST).fill(0), crashes = [], hits = [];
    let frames = 0, ms = 0, long = 0, swipes = 0, taps = 0, keys = 0, missed = 0, errors = this.data.idle.err.length;
    for (const r of runs) {
      for (let i = 0; i < LOG_HIST; i++) { hist[i] += r.hist[i]; }
      for (const f of r.fps) { frames += f[1]; ms += f[1] * f[2]; long += f[5]; }
      for (const h of r.hits) {
        if (h.ends) { crashes.push(h.kind); }
        else { hits.push(h.kind); }
      }
      for (const i of r.in) {
        if (i[1].endsWith("-swipe")) { swipes++; }
        else if (i[1].endsWith("-tap")) { taps++; }
        else { keys++; }
        if (i[3] === "missed" || i[3].startsWith("ignored")) { missed++; }
      }
      errors += r.err.length;
    }
    const parts = [runs.length + (runs.length === 1 ? " run" : " runs")];
    if (frames > 0) {
      parts.push("avg " + Math.round(1000 * frames / ms) + " fps");
      parts.push("p95 " + histP95(hist) + " ms");
      parts.push(long + " long frames");
    }
    parts.push(crashes.length + (crashes.length === 1 ? " crash" : " crashes") + (crashes.length ? ": " + crashes.join(", ") : ""));
    if (hits.length) { parts.push(hits.length + " light hits: " + hits.join(", ")); }
    let inputs = "swipes " + swipes + ", taps " + taps;
    if (keys > 0) { inputs += ", keys " + keys; }
    parts.push(inputs + ", missed " + missed);
    if (errors > 0) { parts.push(errors + " errors"); }
    return parts.join(" · ");
  },
  sizeText() {
    const kb = Math.max(1, Math.round(this.bytes() / 1024)), n = this.data.runs.length;
    return n + (n === 1 ? " run · " : " runs · ") + kb + " KB";
  },
  bytes() { return JSON.stringify(this.data).length; },
  clear() {
    this.data = emptyPlayLog(); this.cur = null; this.pendIn = null;
    try { localStorage.removeItem(LOG_KEY); } catch (e) {}
  },
  setOn(v) {
    this.on = v; store.set(LOG_ON_KEY, v);
    if (!v) { this.closeRun("off"); this.save(); }
  },
  save() {
    let text = JSON.stringify(this.data);
    while (text.length > LOG_CAP && this.data.runs.length > 1) { this.data.runs.shift(); text = JSON.stringify(this.data); }
    if (text.length > LOG_CAP) { trimRun(this.data.runs[0]); text = JSON.stringify(this.data); }
    try { localStorage.setItem(LOG_KEY, text); } catch (e) {}
    this.lastSave = performance.now();
  },

  device() {
    if (this.gpu === "") { this.gpu = gpuName(); }
    return { ua: navigator.userAgent, screen: screen.width + "x" + screen.height, window: innerWidth + "x" + innerHeight, dpr: window.devicePixelRatio || 1,
      phone: PHONE, touch_points: navigator.maxTouchPoints || 0, quality, low, pixel_ratio: renderer.getPixelRatio(), camera: camMode,
      look: look === "auto" ? "auto:" + autoLayer : look, gpu: this.gpu };
  },
  closeRun(how) {
    const r = this.cur;
    if (!r) { return; }
    if (this.sec.n > 0) { this.endSecond(performance.now()); }
    r.end = { ms: this.ms(), how, dist: P ? Math.round(P.dist) : 0, coins: P ? P.coins : 0, hurts: P ? P.hurts.length : 0, run_s: Math.round(runT) };
    if (this.pendIn !== null) { this.pendIn[3] = "missed"; this.pendIn = null; }
    this.cur = null;
  },
  closeSecondForCopy() {
    if (this.cur && this.sec.n > 0) { this.endSecond(performance.now()); }
  },
  laneOutcome() {
    const p = this.pre;
    if (P.lane !== p.lane) { return "ok"; }
    if (P.wantUp !== p.wantUp || P.wantDown !== p.wantDown) { return "buffered:kerb"; }
    if (P.wantUp || P.wantDown) { return "buffered:kerb"; }
    return "ignored:edge";
  },
  watchAir(now) {
    if (P.air && !this.air) { this.air = true; this.airAt = now; this.peak = P.y; }
    if (P.air && P.y > this.peak) { this.peak = P.y; }
    if (P.block !== this.lastBlock) {
      this.lastBlock = P.block;
      if (P.block) { this.event("block", P.block.d.li + (P.block.d.dots ? "" : ":no-dots")); }
    }
  },
  endSecond(now) {
    const s = this.sec, r = this.cur;
    if (s.n > 0 && r.fps.length < LOG_FPS_MAX) {
      r.fps.push([Math.round((s.t0 - r.t0) / 1000), s.n, Math.round(10 * s.sum / s.n) / 10, histP95(this.hist), Math.round(s.max), s.long]);
    }
    for (let i = 0; i < LOG_HIST; i++) { r.hist[i] += this.hist[i]; }
    if (P.block && !P.block.d.dots && look !== "street") { r.no_dots_s++; }
    if (low !== this.lastLow) { this.lastLow = low; this.event("quality", low ? "low" : "high"); }
    this.resetSecond(now);
    if (now - this.lastSave > LOG_SAVE_EVERY) { this.lastSave = now; idleCall(() => this.save()); }
  },
  resetSecond(now) {
    this.hist.fill(0);
    const s = this.sec;
    s.t0 = now; s.n = 0; s.sum = 0; s.max = 0; s.long = 0;
  },
  push(list, row) {
    if (list.length < LOG_LIST_MAX) { list.push(row); }
    else { this.cur.cut++; }
  },
  idle(list, row) {
    if (list.length >= LOG_IDLE_MAX) { list.shift(); }
    list.push(row);
  },
  ms() { return Math.round(performance.now() - this.cur.t0); },
};
const LOG_BOX = new THREE.Box3(), LOG_FRUSTUM = new THREE.Frustum(), LOG_MATRIX = new THREE.Matrix4();

function emptyPlayLog() { return { v: LOG_VERSION, runs: [], idle: { dots: [], err: [] } }; }
function loadPlayLog() {
  const d = store.get(LOG_KEY, null);
  if (!d || d.v !== LOG_VERSION || !Array.isArray(d.runs)) { return emptyPlayLog(); }
  return d;
}
function round2(v) { return Math.round(v * 100) / 100; }
function histP95(hist) {
  let all = 0;
  for (let i = 0; i < LOG_HIST; i++) { all += hist[i]; }
  let seen = 0;
  for (let i = 0; i < LOG_HIST; i++) {
    seen += hist[i];
    if (seen >= all * 0.95) { return i + 1; }
  }
  return 0;
}
function compactRun(r) {   // the histogram is only needed for the summary; the rest goes as it is
  const out = {};
  for (const key of Object.keys(r)) {
    if (key !== "hist" && key !== "t0") { out[key] = r[key]; }
  }
  out.p95_ms = histP95(r.hist);
  return out;
}
function trimRun(r) {   // one run alone over the cap: keep its start, drop the middle of the long lists
  for (const key of ["fps", "in", "lanes", "jumps", "ev"]) {
    if (r[key].length > 400) { r.cut += r[key].length - 400; r[key].splice(200, r[key].length - 400); }
  }
}
function gpuName() {
  try {
    const gl = renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (ext) { return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)); }
  } catch (e) {}
  return "";
}
function idleCall(fn) {
  if (window.requestIdleCallback) { requestIdleCallback(fn, { timeout: 2000 }); }
  else { setTimeout(fn, 0); }
}

// errors anywhere on the page
addEventListener("error", (e) => { playLog.error(e.message, (e.filename || "").split("/").pop() + ":" + e.lineno + ":" + e.colno + (e.error && e.error.stack ? " " + e.error.stack : "")); });
addEventListener("unhandledrejection", (e) => {
  const r = e.reason;
  playLog.error("unhandled rejection: " + (r && r.message ? r.message : String(r)), r && r.stack ? r.stack : "");
});
// inputs: a look before main.js handles them (capture), and the outcome after (listeners added once every script has run, so they come after main.js's)
for (const type of ["keydown", "pointermove", "pointerup"]) {
  addEventListener(type, () => { if (playLog.cur) { playLog.snapshot(); } }, true);
}
addEventListener("DOMContentLoaded", () => {
  addEventListener("keydown", (e) => playLog.keyDone(e));
  addEventListener("pointermove", (e) => playLog.moveDone(e));
  addEventListener("pointerup", (e) => playLog.upDone(e));
});
addEventListener("pagehide", () => { playLog.closeSecondForCopy(); playLog.save(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { playLog.closeSecondForCopy(); playLog.save(); }
});

// Settings → Play log: on or off, its size, Copy and Clear
function paintPlayLog() {
  $("logOn").classList.toggle("on", playLog.on); $("logOff").classList.toggle("on", !playLog.on);
  $("logSize").textContent = playLog.sizeText();
}
function copyPlayLog() {
  const text = playLog.copyText(), box = $("logText");
  const fallback = () => {
    box.hidden = false; box.value = text; box.focus(); box.select(); box.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) {}
    $("logSize").textContent = ok ? "copied · " + playLog.sizeText() : "copy the text below";
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => { box.hidden = true; $("logSize").textContent = "copied · " + playLog.sizeText(); }, fallback);
    return;
  }
  fallback();
}
$("logOn").onclick = () => { playLog.setOn(true); paintPlayLog(); };
$("logOff").onclick = () => { playLog.setOn(false); paintPlayLog(); };
$("logCopy").onclick = copyPlayLog;
$("logClear").onclick = () => { playLog.clear(); $("logText").hidden = true; $("logText").value = ""; paintPlayLog(); };
