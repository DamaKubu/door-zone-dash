// tutorial: level 1 teaches by doing (a door, a lane change, a jump, a car roof) with a second go at each; one-time hints for the car behind and the first narrow stretch
"use strict";

// Level 1 (The Embarcadero) is laid out by hand: each beat is a situation on the street, coins show the line, and a 2-4 word
// hint shows the key (or the swipe on a phone) until you do it. Miss a beat and the street winds back a few seconds for a
// second go, in slow motion where it counts; miss it again and it plays out as usual. Hints show once (kept in the browser);
// Settings → Replay tutorial shows them again. Seeded rand() only, inside the ride, so other levels and their ghosts are untouched.
const TUT_KEY = "dash-tutorial";
const TUT_STAGE = 60, TUT_BACK = 28, TUT_AGAIN = 0.35, TUT_SLOW = 0.06, TUT_CALLOUT = 4.5;   // set a beat up this far ahead; a second go starts this far before it; game seconds before winding back; slow motion per step; seconds a panel callout stays
const TUT_COIN_STEP = 2.2, TUT_COIN_Y = 0.9;
const TUT_PARKED = "sedan", TUT_PARKED_COLOUR = 0x2f4f7a, TUT_HINGE_BACK = 1.6, TUT_DOOR_OFF = 0.85;   // the parked car whose door opens: in the empty parking stretch, its side 0.85 m from the door-zone line, hinged like the scanned ones
const TUT_BEATS = [   // where (metres into the block), the lane it shuts, the coin lines [lane, from, to], when the hint shows (seconds before you reach it)
  { name: "door", at: 46, lane: 0, coins: [[0, 12, 30], [1, 38, 60]], show: 0, assist: 1.6 },
  { name: "lane", at: 80, lane: 1, coins: [[2, 68, 90]], show: 2.2, assist: 1.2 },
  { name: "jump", at: 112, lane: -2, coins: [[1, 94, 104]], show: 0.65, assist: 0.65 },
  { name: "roof", at: 150, lane: 1, coins: [[1, 122, 140], [1, 162, 184]], show: 0.6, assist: 0.6 },
];
const TUT_TIMED = new Set(["door", "jump", "roof"]);   // beats where timing matters: slow motion on the first go too
const TUT_KEYS = { lane: ["←", "→"], door: ["←"], jump: ["↑", "space"], roof: ["↑"] };
const TUT_SWIPES = { lane: "side", door: "left", jump: "up", roof: "up" };
const TUT_WORDS = { lane: "switch lane", door: "leave the door zone", jump: "jump", roof: "jump onto its roof" };
const SWIPE_PATHS = { side: "M6 11h24M10 7l-4 4 4 4M26 7l4 4-4 4", left: "M30 11H6M10 7l-4 4 4 4", up: "M18 20V3M14 7l4-4 4 4" };
let tut = null;
let tutSeen = store.get(TUT_KEY, {});

function startTutorial() {   // from start(): level 1 gets the beats; every level can show the two one-time callouts
  hideHint();
  tut = { on: false, beats: [], pending: null, pendingT: 0, calloutT: 0 };
  if (!run || run.kind !== "level" || run.set !== "rev8" || run.level !== 0) { return; }
  tut.on = true;
  for (const spec of TUT_BEATS) {
    tut.beats.push({ spec, staged: false, objs: [], coins: [], target: null, tries: 0, props: [], acted: false, wasIn: false, onRoof: false, done: false, failed: false, coinsAt: null, runTAt: 0, shown: false });
  }
  nextPat = Infinity; nextPasser = Infinity;
}
function tutorialQuiet() { return tut !== null && tut.on; }   // no random doors or traffic in the tutorial
function tutorialTick(dt) {   // from update(), each step before collisions
  if (tut === null) { return; }
  if (tut.on) { tickBeats(dt); }
  tickCallouts(dt);
}
function tutorialCatch(o) {   // from crash() and smash(): a first miss on a beat winds back for a second go instead
  if (!tutorialQuiet()) { return false; }
  const b = tut.beats.find((x) => x.objs.includes(o));
  if (!b || b.done) { return false; }
  if (tut.pending === b) { return true; }
  if (b.tries > 0) { b.failed = true; b.done = true; hideHint(); return false; }
  b.tries = 1; o.ghosted = true;
  tut.pending = b; tut.pendingT = TUT_AGAIN;
  slow = Math.max(slow, 0.6); shake = Math.max(shake, 0.3); sfx("bonk");
  showHint("Oops!", "again", false);
  return true;
}
function replayTutorial() {   // Settings: forget the hints and ride level 1 again
  tutSeen = {}; store.set(TUT_KEY, tutSeen);
  closeSettings();
  if (META) { start("level", ["rev8", 0]); }
}

function tickBeats(dt) {
  if (tut.pending) {
    tut.pendingT -= dt;
    if (tut.pendingT <= 0) { windBack(tut.pending); }
    return;
  }
  for (const b of tut.beats) {
    if (b.done) { continue; }
    if (!b.staged && P.s >= beatAt(b) - TUT_STAGE) { stageBeat(b); }
    if (!b.staged) { return; }
    if (b.coinsAt === null && P.s >= beatAt(b) - TUT_BACK) { b.coinsAt = P.coins; b.runTAt = runT; }
    tickBeat(b);
    return;
  }
}
function tickBeat(b) {
  const t = b.target, name = b.spec.name;
  if (!t || t.dead) { b.done = true; hideHint(); return; }
  const closing = Math.max(0.5, P.v - (t.speed || 0)), soon = (t.s - P.s) / closing;
  const inLane = b.spec.lane < -1 || P.lane === t.lane;
  if (inLane) { b.wasIn = true; }
  if (!b.acted && b.wasIn && P.s < t.s && acted(b, t)) { b.acted = true; hideHint(); }
  if (P.lastRoof === t) { b.onRoof = true; }
  if (P.s - 1.2 > t.s + t.len) {
    b.done = true; hideHint();
    if (b.acted && !b.failed && (name !== "roof" || b.onRoof)) { tutSeen[name] = true; store.set(TUT_KEY, tutSeen); }
    return;
  }
  if (b.acted || !inLane || P.s >= t.s) { return; }
  const due = name === "door" ? t.cracked : soon < b.spec.show;
  if (due && (b.tries > 0 || !tutSeen[name])) {
    if (!b.shown) { b.shown = true; showHint("", "", true, name, b.tries > 0); }
    if (soon < b.spec.assist && (b.tries > 0 || TUT_TIMED.has(name))) { slow = Math.max(slow, TUT_SLOW); }
  }
}
function acted(b, t) {
  const name = b.spec.name;
  if (name === "lane" || name === "door") { return P.lane !== t.lane || P.air; }
  return P.air && P.vy > 0;
}
function beatAt(b) { return blockS() + b.spec.at; }
function blockS() { return segs[0].S; }
function parkCar(b, end) {   // a parked car at the door-zone line, ending at end; returns its door hinge
  const type = CAR_TYPES[TUT_PARKED], hinge = end - TUT_HINGE_BACK, x = laneX(0, hinge) + TUT_DOOR_OFF;
  const mesh = makeVehicle(TUT_PARKED, TUT_PARKED_COLOUR);
  mesh.position.set(x + type.W / 2, 0, -(end - type.L / 2));
  scene.add(mesh); b.props.push(mesh);
  return { s: hinge, x, used: false };
}
function stageBeat(b) {
  const name = b.spec.name, at = beatAt(b), objsBefore = objs.length, coinsBefore = coins.length;
  b.staged = true; b.acted = false; b.wasIn = false; b.shown = false; b.target = null;
  if (name === "lane") {
    place("cones", b.spec.lane, at);
    coins.length = coinsBefore;   // no arc over the cones: the coins show the way round
  }
  if (name === "door") {
    const h = parkCar(b, at + TUT_HINGE_BACK);
    place("door", 0, h.s, h);
    coins.length = coinsBefore;   // no arc over the door: the coins show the way out
  }
  if (name === "jump") {
    for (const lane of [0, 1, 2]) { place("boxes", lane, at); }
  }
  if (name === "roof") {
    place("slow", 1, at);
  }
  for (const [lane, from, to] of b.spec.coins) {
    for (let s = from; s <= to; s += TUT_COIN_STEP) { addCoin(lane, blockS() + s, TUT_COIN_Y); }
  }
  b.objs = objs.slice(objsBefore); b.coins = coins.slice(coinsBefore);
  for (const o of b.objs) {
    if (o.kind === "door") { o.rider = null; }
    if (b.target === null && o.kind !== "person") { b.target = o; }
  }
  if (b.target === null) { b.done = true; }
}
function windBack(b) {   // the second go: back a few seconds before the beat, the beat and everything after it set up again
  tut.pending = null;
  const from = tut.beats.indexOf(b);
  if (b.coinsAt !== null) { P.coins = b.coinsAt; runT = b.runTAt; }
  for (let i = from; i < tut.beats.length; i++) { unstage(tut.beats[i]); }
  P.s = beatAt(b) - TUT_BACK;
  P.y = 0; P.vy = 0; P.air = false; P.onCar = null; P.lastRoof = null; P.chain = 0; P.jumpBuf = 0; P.yOff = 0; P.wantUp = false; P.wantDown = false; P.kerbText = "";
  input.jump = 0; input.drop = 0;
  setLaneNow(b.spec.lane >= 0 ? b.spec.lane : P.lane);
  stageBeat(b);
  slow = 0;
  hideHint();
}
function unstage(b) {
  for (const o of b.objs) { o.dead = true; dropMesh(o.mesh); }
  for (const m of b.props) { dropMesh(m); }
  b.props = [];
  objs = objs.filter((o) => !b.objs.includes(o));
  coins = coins.filter((c) => !b.coins.includes(c));
  b.objs = []; b.coins = []; b.staged = false; b.target = null; b.coinsAt = null; b.onRoof = false;
}

function tickCallouts(dt) {   // the first car behind (with room to pass), and the first narrow stretch, once each
  if (tut.calloutT > 0) {
    tut.calloutT -= dt;
    if (tut.calloutT <= 0) { hideHint(); }
    return;
  }
  if (run.kind !== "level" || tutorialQuiet()) { return; }
  const here = passAt(P.s);
  if (here === null) { return; }
  if (!tutSeen.behind && P.warn > 0 && here.cls === 0) { callout("behind", "▲ car behind", "room to pass: wide enough, it passes you with 3 ft"); return; }
  if (!tutSeen.narrow && here.cls === 1) { callout("narrow", "Too narrow:", "hold your lane, or move into the door zone?"); }
}
function callout(name, big, small) {
  tutSeen[name] = true; store.set(TUT_KEY, tutSeen);
  tut.calloutT = TUT_CALLOUT;
  showHint(big, small, false);
  $("hint").classList.add("panel");
  $("room").classList.add("glow");
}

function showHint(big, small, keys, name, again) {   // the message line: a few words, the key (or the swipe on a phone)
  const el = $("hint");
  el.classList.remove("panel");
  if (keys) {
    $("hintText").innerHTML = hintHtml(name);
    setText("hintSub", again ? "again" : "");
  } else {
    setText("hintText", big); setText("hintSub", small);
  }
  el.classList.add("show");
}
function hintHtml(name) {
  let how = "";
  if (PHONE) { how = `<svg class="swipe" viewBox="0 0 36 24" aria-label="swipe"><circle cx="18" cy="11" r="3.2"/><path d="${SWIPE_PATHS[TUT_SWIPES[name]]}"/></svg>`; }
  else { how = TUT_KEYS[name].map((k) => `<kbd>${k}</kbd>`).join(""); }
  return `${how} ${TUT_WORDS[name]}`;
}
function hideHint() {
  const el = $("hint");
  if (el.classList.contains("show")) { el.classList.remove("show"); }
  $("room").classList.remove("glow");
}
$("replayTutorial").onclick = replayTutorial;
