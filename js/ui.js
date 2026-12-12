// ui: status panel and messages, block labels, the debrief card, looks and settings, the menu and practice row
"use strict";

function updateRoom(dt) {   // the status panel: scanned free width where you are against the 4.55 m a legal pass needs, a car behind you, the street-sense multiplier
  const here = passAt(P.s);
  if ($("room").hidden) { $("room").hidden = false; $("roomNeed").style.left = (100 * PASS_NEED / ROOM_BAR_MAX) + "%"; }
  let free = 0, word = "crossing", colour = "";
  if (here) {
    free = here.free; word = ROOM_WORDS[here.cls]; colour = ROOM_CLASS[here.cls];
    P.room[here.cls] += P.v * dt;
  }
  setText("roomText", word);
  setText("roomFree", here ? free.toFixed(1) + " m" : "");
  $("roomBar").style.width = Math.min(100, 100 * free / ROOM_BAR_MAX).toFixed(0) + "%";
  const className = "status " + colour;
  if ($("room").className !== className) { $("room").className = className; }
  let pressure = 0, waiting = false;
  for (const c of passers) {
    if (c.hold > 0) { waiting = true; pressure = Math.max(pressure, c.pressure || 0); }
  }
  let warn = "";
  if (P.warn > 0) { warn = waiting ? "▲ car waiting" : "▲ car behind"; }
  setText("warnText", warn);
  $("pressureBar").style.width = waiting ? Math.round(pressure * 60) + "px" : "0";
  $("warn").classList.toggle("hot", P.warn === 2);
  setText("sense", P.sense > 1 ? `street sense ×${P.sense}` : "");
  const extra = warn !== "" || P.sense > 1;
  if ($("statusExtra").hidden === extra) { $("statusExtra").hidden = !extra; }
}
function updateEvent() {   // one pill above the status panel: riding a car's roof, the sidewalk, or a kerb hop waiting for a gap
  let text = "", kind = "", bar = -1;
  if (P.onCar && !P.onCar.shrug) { text = `CAR SURF +${5 + P.onCar.got}`; bar = 1 - P.onCar.rideT / SURF_TIME; }
  else if (P.lane === SIDEWALK) { text = "SIDEWALK"; kind = "walk"; bar = 1 - P.walkT / SIDEWALK_GRACE; }
  else if (P.kerbText) { text = P.kerbText; kind = "kerb"; }
  if ($("event").hidden !== (text === "")) { $("event").hidden = text === ""; }
  if (text === "") { return; }
  setText("eventText", text);
  const className = "event " + kind;
  if ($("event").className !== className) { $("event").className = className; }
  if ($("eventMeter").hidden !== (bar < 0)) { $("eventMeter").hidden = bar < 0; }
  if (bar >= 0) { $("eventBar").style.width = Math.max(0, 100 * bar).toFixed(1) + "%"; }
}
function roomLine() {   // one line for the end card, from the blocks actually ridden
  const total = P.room[0] + P.room[1] + P.room[2];
  if (total < 30 || practiceName) { return ""; }
  const pc = (i) => Math.round(100 * P.room[i] / total);
  return `<p class="roomline">You rode ${Math.round(total)} m of scanned street. A car could legally pass you outside the door zone on ${pc(0)}% of it, only in the door zone on ${pc(1)}%, and not at all on ${pc(2)}% (from our street measurements).</p>`;
}
function setText(id, v) { const el = $(id), t = String(v); if (el.textContent !== t) { el.textContent = t; } }
let whereTimer = 0;
function showBlock(q) {   // a small label as you ride into each scanned block; in Auto it also names the layer the dots just changed to
  const parts = q.d.level.name.split(" · ");
  let head = `block ${q.k + 1} · ${q.d.level.sensor || "OS1-128"}`;
  if (look === "auto") { head += " · " + (autoLayer === "colour" && !q.d.level.colour_scan ? "Combined" : LOOKS.find((l) => l[0] === autoLayer)[1]); }
  setText("whereN", head);
  let street = parts[1] ? parts[0] + ", " + parts[1] : parts[0];
  if (q.d.level.street) { street = q.d.level.street + (q.d.level.one_way ? " (one-way)" : ""); }   // the Rev8 blocks have no cross streets
  setText("whereStreet", street);
  setText("whereRoom", `room to pass outside the door zone: ${sideShare(q.d.level)}%`);
  $("where").classList.add("show");
  clearTimeout(whereTimer); whereTimer = setTimeout(() => $("where").classList.remove("show"), 2800);
}
function hideBlock() { clearTimeout(whereTimer); $("where").classList.remove("show"); }

let popTimer = 0, popWait = 0, popShownAt = 0;
function popText(text, ms, sub) {   // one message at a time: each stays at least POP_MIN, a newer one waits its turn (and replaces any other waiting)
  clearTimeout(popWait);
  const wait = popShownAt + POP_MIN - performance.now();
  if (wait > 0) { popWait = setTimeout(() => popText(text, ms, sub), wait); return; }
  popShownAt = performance.now();
  setText("popText", text); setText("popSub", sub || "");
  $("pop").classList.add("show");
  clearTimeout(popTimer); popTimer = setTimeout(() => $("pop").classList.remove("show"), Math.max(POP_MIN, ms || 900));
}
function clearPop() { clearTimeout(popWait); clearTimeout(popTimer); $("pop").classList.remove("show"); popShownAt = 0; hideHint(); }

// ---------------------------------------------------------------- the debrief: where you rode against what the street allowed
// Logged quietly while you ride (nothing shows until the end): seconds in each position (door zone, lane, centre line,
// sidewalk) on each pass class, a sample every tenth of a second for the map and the ghost, and what happened where.
const SAMPLE_T = 0.1, SAMPLE_MAX = 6000;
const SENSE_GOOD = [[false, true, true, false], [false, true, true, false], [false, false, true, false]];   // per pass class: where a driver has no reason to squeeze you or a door to hit you
const SENSE_EVENT = { close: -8, door: -6, bump: -3, held: 4 }, SENSE_MIN_T = 4, STARS_AT = [60, 80], SIDEWALK_SHARE = 0.3;
const STRIP_H = 96, STRIP_DRAW = 2.5, STRIP_LEFT = 62, STRIP_CLASS = ["rgba(63, 174, 79, 0.5)", "rgba(224, 160, 48, 0.55)", "rgba(216, 52, 44, 0.55)"];
const STRIP_MARKS = { close: ["!", "#ff6b5e"], door: ["D", "#e0a030"], bump: ["•", "#c9d3df"], held: ["✓", "#6fdc7f"], crash: ["✕", "#ffffff"] };
function trackRun(dt) {
  run.t += dt;
  const here = passAt(P.s);
  if (here) { run.time[here.cls][P.lane === SIDEWALK ? 3 : P.lane] += dt; }
  if (run.t >= run.nextSample && run.samples.length < SAMPLE_MAX) {
    run.nextSample += SAMPLE_T;
    run.samples.push({ d: P.dist, x: rider.position.x, y: rider.position.y, z: rider.position.z, u: acrossOf(P.x, P.s), cls: here ? here.cls : -1, park: parkedCarAt(P.s - 1, P.s + 1) });
  }
}
function markEvent(kind) {
  if (run) { run.events.push({ d: P.dist, k: kind }); }
  playLog.event(kind);
}
function acrossOf(x, s) {   // where you are across the street in lane steps: 0 sidewalk, 1 door zone, 2 lane, 3 centre line
  const xs = [laneX(SIDEWALK, s), laneX(0, s), laneX(1, s), laneX(2, s)];
  for (let i = 0; i < 3; i++) {
    const f = (x - xs[i]) / (xs[i + 1] - xs[i]);
    if (f <= 1) { return i + Math.max(0, f); }
  }
  return 3;
}
function streetSense(r) {   // 0 to 100: the share of time your position fitted the street, less close passes, doors and bumps, plus held lanes
  let good = 0, all = 0;
  for (let c = 0; c < 3; c++) {
    for (let k = 0; k < 4; k++) {
      all += r.time[c][k];
      if (SENSE_GOOD[c][k]) { good += r.time[c][k]; }
    }
  }
  if (all < SENSE_MIN_T) { return null; }
  let n = 100 * good / all;
  for (const e of r.events) { n += SENSE_EVENT[e.k] || 0; }
  return Math.max(0, Math.min(100, Math.round(n)));
}
function starsFor(r, sense) {   // a cleared level: one star; good street sense two; excellent and no close pass three
  if (!r.cleared) { return 0; }
  let n = 1;
  if (sense !== null && sense >= STARS_AT[0]) { n = 2; }
  if (sense !== null && sense >= STARS_AT[1] && !r.events.some((e) => e.k === "close")) { n = 3; }
  return n;
}
function senseSentence(r) {   // one plain line comparing where you rode with what the street allowed
  const share = (c, k) => {
    const t = r.time[c], all = t[0] + t[1] + t[2] + t[3];
    return all < 2 ? null : Math.round(100 * t[k] / all);
  };
  const amber = share(1, 0), red = share(2, 2), green = share(0, 0);
  let walk = 0, all = 0;
  for (const t of r.time) { walk += t[3]; all += t[0] + t[1] + t[2] + t[3]; }
  if (all > 2 && walk / all > SIDEWALK_SHARE) { return `You rode ${Math.round(100 * walk / all)}% of the way on the sidewalk: illegal in San Francisco, and the street's room to pass never reached you there.`; }
  if (amber !== null) { return `On the amber stretches you rode in the door zone ${amber}% of the time: that's where the street leaves room for cars to pass.`; }
  if (red !== null) { return `On the red stretches you held the centre line ${red}% of the time: there no car can pass you legally.`; }
  if (green !== null) { return `On the green stretches you rode in the door zone ${green}% of the time: there a car could pass you outside it.`; }
  return "";
}
function levelCleared() {
  run.cleared = true; sfx("coin");
  endAttempt();
}
function endAttempt() {   // the end of an attempt, cleared or crashed: the map of the ride, street sense, and go again
  if (P.noOver) { return; }
  playLog.runEnd(run.cleared ? "clear" : "crash");
  clearPop();
  const J = run.cleared ? null : judgeCrash(), style = J ? J.pts : 0;
  const score = Math.floor(P.dist + P.coins * 10 + style), sense = streetSense(run), stars = starsFor(run, sense);
  const was = saveRecord(score, sense, stars);
  saveGhost(score);
  mode = "over"; overAt = performance.now(); $("topbar").hidden = true; $("room").hidden = true; $("event").hidden = true;
  if (finaleDue()) { startFinale(); return; }
  const next = run.kind === "level" && run.cleared && run.level + 1 < levelList(run.set).length ? run.level + 1 : -1;
  let go = "Retry", goTo = () => start(run.kind, run.kind === "level" ? [run.set, run.level] : practiceName);
  if (next >= 0) { go = "Next level"; goTo = () => start("level", [run.set, next]); }
  else if (run.kind === "level" && run.cleared) { go = "Endless"; goTo = () => start("endless"); }
  else if (run.kind === "endless" || run.kind === "daily") { go = "Ride again"; }
  $("card").innerHTML = `<h2>${titleFor()}</h2>
    <canvas class="strip" id="strip"></canvas>
    <div class="legend">your line over the street · ! close pass · D door · ✓ held lane · ✕ crash</div>
    ${senseHtml(sense, stars, was)}
    <p class="roomline">${senseSentence(run)}</p>
    ${roomLine()}
    <div class="big"><div><b>${score}</b>score</div><div><b>${P.coins}</b>coins</div><div><b>${Math.round(P.dist)} m</b>ridden</div></div>
    ${J ? `<div class="keys">Crash style: <b>${J.name}</b> +${J.pts}</div>` : ""}
    ${run.kind === "daily" ? dailyHtml(score, sense) : ""}
    <button class="go" id="again" type="button">${go}</button>
    <div class="modes" id="after"></div>`;
  $("card").classList.add("debrief");
  $("again").onclick = goTo;
  if (run.kind === "level" && run.cleared) { addLink($("after"), "Retry for stars", () => start("level", [run.set, run.level]), false); }
  addLink($("after"), "Menu", showMenu, false);
  $("after").insertAdjacentHTML("beforeend", `<span class="keys">any key: ${go.toLowerCase()}</span>`);
  if ($("copy")) { $("copy").onclick = () => { copyText($("shareLine").textContent); $("copy").textContent = "Copied"; }; }
  $("menu").hidden = false;
  drawStrip($("strip"), run);
}
function titleFor() {
  if (run.kind === "level") { return `Level ${run.level + 1} ${run.cleared ? "cleared" : "· crashed"}`; }
  if (run.kind === "daily") { return `Daily · ${dayLabel()}`; }
  if (run.kind === "practice") { return "Practice · " + PRACTICE.find((p) => p[0] === practiceName)[1]; }
  return "Run over";
}
function senseHtml(sense, stars, was) {
  if (sense === null || run.kind === "practice") { return ""; }
  const best = was && was.sense !== null && was.sense !== undefined ? ` <small>best ${Math.max(was.sense, sense)}</small>` : "";
  return `<div class="sense">Street sense<b>${sense}</b>${best}${run.kind === "level" ? `<i>${starsHtml(stars)}</i>` : ""}</div>`;
}

function dailyHtml(score, sense) {   // a spoiler-free line to paste anywhere, and the streak as a record
  const line = `Door Zone Dash · ${dayLabel()} · ${Math.round(P.dist)} m · street sense ${sense === null ? "–" : sense}`;
  const st = streaks();
  return `<div class="share"><span id="shareLine">${line}</span><button type="button" id="copy">Copy</button></div>
    ${st.now > 1 ? `<div class="keys">Daily streak ${st.now} days · longest ${st.longest}</div>` : ""}`;
}
function copyText(text) {
  if (navigator.clipboard) { navigator.clipboard.writeText(text).catch(() => {}); }
}
function drawStrip(cv, r) {   // top-down map of the ride, start on the left: centre line at the top, the sidewalk at the bottom, your line drawn in
  const S = r.samples;
  if (S.length < 2) { cv.hidden = true; return; }
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = STRIP_H;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const g = cv.getContext("2d");
  g.scale(dpr, dpr);
  const d0 = S[0].d, span = Math.max(1, S[S.length - 1].d - d0), top = 14, rowH = (h - top - 4) / 4;
  const X = (d) => STRIP_LEFT + (w - STRIP_LEFT - 4) * (d - d0) / span, Y = (u) => top + (3.5 - u) * rowH;
  for (let i = 0; i < S.length - 1; i++) {
    const a = S[i], x0 = X(a.d), x1 = X(S[i + 1].d) + 0.6;
    g.fillStyle = a.cls >= 0 ? STRIP_CLASS[a.cls] : "rgba(120, 128, 140, 0.35)"; g.fillRect(x0, top, x1 - x0, rowH * 3);
    g.fillStyle = "rgba(60, 66, 78, 0.8)"; g.fillRect(x0, top + rowH * 3, x1 - x0, rowH);
    if (a.park) { g.fillStyle = "rgba(205, 210, 220, 0.75)"; g.fillRect(x0, top + rowH * 2.6, x1 - x0, rowH * 0.4); }
  }
  g.strokeStyle = "rgba(255, 210, 63, 0.9)"; g.setLineDash([6, 5]); g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(STRIP_LEFT, top); g.lineTo(w - 4, top); g.stroke(); g.setLineDash([]);
  g.font = "9px IBM Plex Mono, monospace"; g.fillStyle = "rgba(255, 255, 255, 0.6)"; g.textAlign = "right";
  const rows = ["centre", "lane", "door zone", "sidewalk"];
  for (let i = 0; i < 4; i++) { g.fillText(rows[i], STRIP_LEFT - 5, top + rowH * (i + 0.5) + 3); }
  g.textAlign = "left";
  for (const e of r.events) {
    const m = STRIP_MARKS[e.k];
    g.fillStyle = m[1]; g.font = "bold 11px IBM Plex Mono, monospace"; g.fillText(m[0], X(e.d) - 3, 10);
  }
  const t0 = performance.now(), path = () => {
    if (!cv.isConnected) { return; }
    const upTo = Math.min(S.length, Math.ceil(S.length * (performance.now() - t0) / (STRIP_DRAW * 1000)));
    g.strokeStyle = "#ffffff"; g.lineWidth = 2; g.lineJoin = "round";
    g.beginPath(); g.moveTo(X(S[0].d), Y(S[0].u));
    for (let i = 1; i < upTo; i++) { g.lineTo(X(S[i].d), Y(S[i].u)); }
    g.stroke();
    if (upTo < S.length) { requestAnimationFrame(path); }
  };
  path();
}

let look = storedLook(), pausedBy = null;
function storedLook() {   // new visitors, and looks that no longer exist, get Auto
  const v = store.get("dash-look", "");
  if (!LOOKS.some((l) => l[0] === v)) { return "auto"; }
  return v;
}
function setLook(v) { look = v; store.set("dash-look", v); applyLook(); paintSettings(); showLook(); }
function nextLook() {   // V: from Auto to the layer after the one showing, then round the list
  if (look === "auto") { setLook(LAYERS_SHOWN[(LAYERS_SHOWN.indexOf(autoLayer) + 1) % LAYERS_SHOWN.length]); return; }
  const i = LOOKS.findIndex((l) => l[0] === look);
  setLook(LOOKS[(i + 1) % LOOKS.length][0]);
}
let autoLayer = "colour", blend = null, menuCycleT = 0;
function autoNext() {   // Auto: crossfade to the next coloured layer
  const i = (LAYERS_SHOWN.indexOf(autoLayer) + 1) % LAYERS_SHOWN.length;
  blend = { from: LAYERS_SHOWN.indexOf(autoLayer), t: 0 };
  autoLayer = LAYERS_SHOWN[i];
  DOT_SHARED.uLayer.value = blend.from; DOT_SHARED.uLayerB.value = i; DOT_SHARED.uBlend.value = 0;
  if (mode === "menu") { showLook(); }   // while riding, the block label names it
}
function updateAuto(dt) {
  if (look === "auto" && mode === "menu") {
    menuCycleT += dt;
    if (menuCycleT > MENU_CYCLE) { menuCycleT = 0; autoNext(); }
  }
  if (!blend) { return; }
  blend.t += dt / BLEND_TIME;
  DOT_SHARED.uBlend.value = Math.min(1, blend.t * blend.t * (3 - 2 * blend.t));
  if (blend.t >= 1) { DOT_SHARED.uLayer.value = DOT_SHARED.uLayerB.value; DOT_SHARED.uBlend.value = 0; blend = null; }
}
let noteTimer = 0;
function showLook() {
  const entry = LOOKS.find((l) => l[0] === (look === "auto" ? autoLayer : look));
  showNote((look === "auto" ? "Auto · " : "") + entry[1], entry[2]);
}
function showNote(name, what) {   // a small pill naming a look or a camera for a moment
  setText("noteName", name); setText("noteWhat", what);
  $("note").classList.add("show");
  clearTimeout(noteTimer); noteTimer = setTimeout(() => $("note").classList.remove("show"), NOTE_MS);
}
function paintSettings() {
  for (const btn of $("looks").children) { btn.classList.toggle("on", btn.dataset.look === look); }
  $("musicOn").classList.toggle("on", music.on); $("musicOff").classList.toggle("on", !music.on);
  $("ghostOn").classList.toggle("on", ghostOn); $("ghostOff").classList.toggle("on", !ghostOn);
  for (const btn of $("cams").children) { btn.classList.toggle("on", btn.dataset.cam === camMode); }
  for (const btn of $("quality").children) { btn.classList.toggle("on", btn.dataset.quality === quality); }
  paintPlayLog();
}
function openSettings() { $("settings").hidden = false; if (mode === "ride") { pausedBy = "settings"; mode = "paused"; } paintSettings(); }
function closeSettings() { $("settings").hidden = true; if (pausedBy === "settings") { pausedBy = null; mode = "ride"; last = performance.now(); } }
$("gear").onclick = (e) => { e.stopPropagation(); audio(); $("settings").hidden ? openSettings() : closeSettings(); };
$("closeSettings").onclick = closeSettings;
for (const [key, name] of LOOKS) {
  const btn = document.createElement("button"); btn.type = "button"; btn.textContent = name; btn.dataset.look = key;
  btn.onclick = () => setLook(key);
  $("looks").append(btn);
}
for (const [key, name] of QUALITIES) {
  const btn = document.createElement("button"); btn.type = "button"; btn.textContent = name; btn.dataset.quality = key;
  btn.onclick = () => setQuality(key);
  $("quality").append(btn);
}
for (const [key, name] of CAMS) {
  const btn = document.createElement("button"); btn.type = "button"; btn.textContent = name; btn.dataset.cam = key;
  btn.onclick = () => setCam(key);
  $("cams").append(btn);
}
$("musicOn").onclick = () => setMusic(true); $("musicOff").onclick = () => setMusic(false);
$("ghostOn").onclick = () => setGhost(true); $("ghostOff").onclick = () => setGhost(false);
paintSettings();

function showMenu() {   // back to the start card, with a fresh street rolling behind it
  clearFinale();
  rand = Math.random; run = null; practiceName = null;
  ORDER = levelList("rev8"); clearFx(); reset(); mode = "menu";
  rider.visible = true; slow = 0;
  $("card").innerHTML = MENU_HTML; $("card").classList.remove("debrief");
  $("topbar").hidden = true; $("room").hidden = true; $("event").hidden = true; $("replay").hidden = true; $("menu").hidden = false;
  fillMenu();
}
let menuSet = "rev8";
function fillMenu() {   // Ride goes to the next level to clear; tiles for each level; daily, endless and the other set below
  const next = nextLevel("rev8");
  if (next < 0) {
    $("play").textContent = "Ride · Endless"; $("play").onclick = () => start("endless");
  }
  else {
    $("play").textContent = `Ride · level ${next + 1}`; $("play").onclick = () => start("level", ["rev8", next]);
  }
  if (PHONE) { $("keys").innerHTML = "<b>swipe</b> left / right: lane · <b>tap</b> or swipe up: jump · swipe down: drop"; }
  fillLevels($("levels"), menuSet);
  const modes = $("modes"), recs = store.get("dash-records", {}), daily = recs["daily:" + today()];
  modes.textContent = "";
  addLink(modes, `Daily · ${dayLabel()}${daily ? ` · best ${daily.dist} m` : ""}`, () => start("daily"), false);
  addLink(modes, "Endless", () => start("endless"), nextLevel("rev8") >= 0, "clear the five Rev8 levels first");
  addLink(modes, "Finale", startFinale, nextLevel("rev8") >= 0, "clear the five Rev8 levels first");
  const other = menuSet === "rev8" ? "Pacific Heights levels (OS1-128)" : "Rev8 levels";
  addLink(modes, other, () => { menuSet = menuSet === "rev8" ? "ph" : "rev8"; fillMenu(); }, false);
  fillPractice($("practice"));
}
function addLink(el, text, onclick, disabled, why) {
  const b = document.createElement("button"); b.type = "button"; b.className = "alt"; b.textContent = text; b.onclick = onclick; b.disabled = disabled;
  if (disabled && why) { b.title = why; }
  el.append(b);
}
function fillLevels(el, set) {   // one tile a level: number, street, stars; locked ones dimmed
  el.textContent = ""; el.classList.toggle("many", set !== "rev8");
  const list = levelList(set), recs = store.get("dash-records", {}), next = nextLevel(set);
  for (let i = 0; i < list.length; i++) {
    const rec = recs[levelKey(set, i)], b = document.createElement("button");
    b.type = "button"; b.disabled = !unlocked(set, i);
    b.innerHTML = `<b>${i + 1}</b>${set === "rev8" ? REV8_SHORT[REV8_ORDER[i]] : ""}<i>${starsHtml(rec ? rec.stars : 0)}</i>`;
    b.title = META.levels[list[i]].name + (rec && rec.stars ? ` · best ${rec.score}` : "");
    b.classList.toggle("next", i === next);
    b.onclick = () => start("level", [set, i]);
    el.append(b);
  }
}

// ---------------------------------------------------------------- practice: straight into one situation, then the ride goes on as usual
const PRACTICE = [["surf", "Car surf"], ["roofs", "Roof hops"], ["doors", "Doors"], ["kerb", "Kerb hop"]];
let practiceName = null;
function fillPractice(el) {
  el.textContent = "";
  const label = document.createElement("span"); label.textContent = "Practice"; el.append(label);
  for (const [name, text] of PRACTICE) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = text;
    b.onclick = () => start("practice", name);
    el.append(b);
  }
}

function paintLoading() {   // the lidar look is on but this block's dots haven't arrived yet (or didn't load: the drawn street stands in)
  const here = P ? blockAt(P.s) : null, waiting = look !== "street" && here !== null && !here.d.dots && mode !== "replay";
  if ($("loading").hidden === waiting) { $("loading").hidden = !waiting; }
  if (waiting) { setText("loading", here.d.failed ? "lidar dots didn't load for this block: showing the drawn street" : "loading lidar dots…"); }
}
