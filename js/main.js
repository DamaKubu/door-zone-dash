// main: input, starting a ride, practice set-ups, the frame loop, boot and test hooks
"use strict";

// ---------------------------------------------------------------- input
const input = { jump: 0, drop: 0 };
function moveLane(d) {
  if (mode !== "ride") return;
  const to = Math.max(SIDEWALK, Math.min(2, P.lane + d));
  if (to === P.lane) { bump(); return; }
  if (P.lane === SIDEWALK && to === 0 && parkedCarAt(P.s - 1.5, P.s + 3)) { P.wantDown = true; popText("← at the next gap", 900); return; }   // off the kerb at the next gap between parked cars
  if (d > 0) { P.wantUp = false; }
  if (to === SIDEWALK && parkedCarAt(P.s - 1.5, P.s + 3) && !(P.air && P.y > KERB_OVER)) {   // a parked car beside you: up the kerb at the next gap, by itself
    const gap = nextKerbGap(P.s);
    if (gap === null && !P.air) { P.vy = JUMP * 0.85; P.air = true; P.coyote = 0; P.takeoffY = P.y; sfx("jump"); }   // no gap near: bunny-hop over the parked car
    P.wantUp = true;
    return;
  }
  if (to === SIDEWALK) {   // a little hop up the kerb
    if (!P.air) { P.vy = 4.2; P.air = true; P.coyote = 0; }
    for (const o of objs) {
      if (o.kind === "person" && o.onWalk === 1 && Math.abs(o.s - P.s) < 4) { o.dodged = true; o.dodge = 1.1; o.dx = 1.1; }   // nobody gets landed on: whoever is right there jumps aside
    }
    if (!walkNoted) { walkNoted = true; store.set("dash-walknote", true); popText("SIDEWALK", 2600, "illegal in SF: 3 s free, then it costs coins"); }
  }
  if (P.lane === SIDEWALK && !P.air) { P.vy = 2.6; P.air = true; P.coyote = 0; }   // a little hop down off the kerb
  P.wantDown = false;
  setLane(to); sfx("swish");
}
function setLane(to) {   // ease from wherever you are now, so a second press mid-change never jumps
  P.ox = P.x - P.surfX - laneX(to, P.s);
  playLog.lane(P.lane, to);
  P.prevLane = P.lane; P.lane = to; P.t = 0;
}
function bump() { shake = 0.15; }
addEventListener("keydown", (e) => {
  // off the bike, any key moves on (except the settings keys and modifiers); held keys don't skip by accident
  const anyKey = !e.repeat && $("settings").hidden && !e.ctrlKey && !e.metaKey && !e.altKey && !NOT_ANY_KEY.includes(e.code) && !(e.target.closest && e.target.closest("button"));
  if (mode !== "ride" && mode !== "paused" && anyKey && moveOn()) { e.preventDefault(); return; }
  if (["ArrowLeft", "KeyA"].includes(e.code)) { e.preventDefault(); moveLane(+1); }   // lanes count right-to-left
  if (["ArrowRight", "KeyD"].includes(e.code)) { e.preventDefault(); moveLane(-1); }
  if (["ArrowUp", "KeyW", "Space"].includes(e.code)) { e.preventDefault(); if (mode === "ride") input.jump = 1; }
  if (["ArrowDown", "KeyS"].includes(e.code)) { input.drop = 1; e.preventDefault(); }
  if (e.code === "KeyM") toggleMusic();
  if (e.code === "KeyV") { nextLook(); }
  if (e.code === "KeyC") { nextCam(); }
  if (e.code === "Escape") { $("settings").hidden ? openSettings() : closeSettings(); }
});
let touch = null;
addEventListener("pointerdown", (e) => { if (e.target.closest && e.target.closest("button, a, .settings")) return; touch = { x: e.clientX, y: e.clientY, done: false }; });
addEventListener("pointermove", (e) => {
  if (!touch || mode !== "ride") return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  if (touch.done) return;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 28) return;
  touch.done = true;
  if (Math.abs(dx) > Math.abs(dy)) moveLane(dx < 0 ? +1 : -1); else if (dy < 0) input.jump = 1; else input.drop = 1;
});
addEventListener("pointerup", (e) => {
  const tap = touch && !touch.done;
  touch = null;
  if (!tap || (e.target.closest && e.target.closest("a, button, .settings"))) { return; }
  if (mode === "ride") { input.jump = 1; return; }
  moveOn();
});
function moveOn() {   // a key or tap off the bike: start, skip the tumble or the replay, ride on, ride again; true if it did something
  const now = performance.now();
  const play = $("play");
  if (mode === "menu" && META && !(play && play.disabled)) { play.click(); return true; }
  if (mode === "finale") { skipFinale(); return true; }
  if (mode === "crash" && now - crashAt > CRASH_SKIP) { skipCrash(); return true; }
  if (mode === "replay") { endReplay(); return true; }
  if (mode === "over" && now - overAt > CARD_LOCK && $("again")) { $("again").click(); return true; }
  return false;
}

// ---------------------------------------------------------------- flow and loop
let overAt = 0;
function start(kind, arg) {   // kind: "level" (arg: [set, index]), "endless", "daily" or "practice" (arg: its name); one life each
  const k = kind || "endless";
  clearFinale();
  practiceName = k === "practice" ? arg : null;
  run = { kind: k, set: k === "level" ? arg[0] : "rev8", level: k === "level" ? arg[1] : -1, seedKey: seedKeyFor(k, arg), endS: Infinity, cleared: false,
    t: 0, nextSample: 0, samples: [], events: [], time: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], ghost: null };
  rand = Math.random;
  if (run.seedKey) { seedRandom(hashSeed(run.seedKey)); run.ghost = store.get("dash-ghost:" + run.seedKey, null); }
  ORDER = rideOrder(run);
  audio(); clearFx(); reset(); clearPop(); mode = "ride";
  if (k === "level") { run.endS = segs[0].S + segs[0].len; }
  if (practiceName) { stage(practiceName); }
  playLog.runStart();
  startTutorial();
  $("menu").hidden = true; $("replay").hidden = true; $("topbar").hidden = false;
  music.stop(); music.start();   // the groove starts from the top with each ride
}

function stage(name) {
  for (const o of objs) { scene.remove(o.mesh); }
  objs = []; coins = [];
  if (name === "surf") {   // three cars come up behind you, one after another: jump as each one reaches you
    setRunTime(8); setLaneNow(2);
    for (let k = 0; k < 3; k++) { passers.push({ s: P.s - 24 - k * 36, v: P.v + 8, v0: P.v + 8, mesh: addCarMesh(), honked: false }); }
    nextPasser = runT + 18; nextPat = P.s + 150;
    popText("Jump as a car reaches you", 2200);
  }
  if (name === "roofs") {   // vans shut both outer lanes: step across onto the jam's roofs, car to truck to car
    setRunTime(12); setLaneNow(0);
    const at = P.s + 22;
    let s = at;
    for (const truck of [false, true, false, false]) { s += addJamVehicle(truck, s) + 1.8; }
    place("van", 0, at + 6); place("van", 2, at + 6);
    nextPasser = runT + 12; nextPat = s + 25;
    popText("Jump on, then hop roof to roof", 2200);
  }
  if (name === "doors") {   // doors swing open on both sides, and people get out: jump them, or get out of the way
    setRunTime(10); setLaneNow(0);
    let last = P.s + 20, n = 0;
    for (const q of segs) {
      for (const h of q.hinges) {
        if (n < 3 && !h.used && h.s > last + 12 && Math.abs(h.x - 0.85 - laneX(0, h.s)) < 1.2) { place("door", 0, h.s, h); last = h.s; n++; }
      }
    }
    for (let k = n; k < 3; k++) { last += 18; place("cones", 0, last); }
    place("car", 1, last + 22, null, { door: 1, person: true });   // double-parked: the passenger gets out on your side
    place("van", 1, last + 50, null, { person: true });            // a delivery: the driver crosses with a parcel
    place("car", 1, last + 78, null, { door: -1, person: true });  // and a driver's door into the centre lane
    nextPasser = runT + 14; nextPat = last + 100;
    popText("Doors! Jump them", 2200);
  }
  if (name === "kerb") {   // all three lanes shut: hop up the kerb through a gap in the parked cars, then back down
    setRunTime(10); setLaneNow(0);
    let gap = P.s + 30;
    while (gap < P.s + 300 && (parkedCarAt(gap - 3, gap + 12) || !sidewalkClear(gap - 3, gap + 30))) { gap += 1; }
    if (gap >= P.s + 300) { gap = P.s + 30; while (gap < P.s + 160 && parkedCarAt(gap - 3, gap + 12)) { gap += 1; } }
    place("van", 0, gap + 16); place("truck", 1, gap + 18); place("van", 2, gap + 16);
    addPerson({ s: gap + 30, x: sidewalkX(gap + 30), vs: -1.1, onWalk: 1, dx: 0, trigger: 2.5 });   // someone walking towards you: jump them, or they step aside
    nextPasser = runT + 12; nextPat = gap + 60; nextWalker = runT + 6;
    popText("Hop the kerb: → through the gap, ← to drop back down", 2600);
  }
}
function setRunTime(t) { runT = t; P.v = 9 + 16 * ramp(100); nextOncoming = runT + 1; }
function setLaneNow(lane) {
  P.lane = P.prevLane = lane; P.t = 1; P.ox = 0; P.x = laneX(lane, P.s);
  cam.x = P.x; cam.lx = P.x;
}
function addCarMesh() { const mesh = makeVehicle(pick(LOW_CAR_KINDS), pick(CAR_COLOURS)); scene.add(mesh); return mesh; }

let last = performance.now();
function frame(now) {
  playLog.frame(now);
  watchFrameRate((now - last) / 1000);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (slow > 0) { slow -= dt; dt *= 0.4; }   // slow motion right after a crash
  if (mode === "ride") {   // the same physics at any frame rate: never step more than STEP at a time
    const n = Math.ceil(dt / STEP - 1e-6);
    for (let k = 0; k < n && mode === "ride"; k++) update(dt / n);
  }
  else if (mode === "menu" && P) { P.s += dt * 6; while (segs[segs.length - 1].S < P.s + 200) addSeg(); rider.position.set(laneX(1, P.s), 0, -(P.s - 0.75)); P.x = laneX(1, P.s); }
  if (mode === "replay") {
    updateReplay(dt);
  } else {
    updateFx(dt);
    if (mode === "ride" || mode === "crash") recordFrame(dt);
    if (finale) { updateFinale(dt); }
    else if (P) { updateCamera(dt); }
  }
  paintLoading();
  dotsTickT += dt;
  if (dotsTickT > DOTS_TICK) { dotsTickT = 0; tendDots(); }
  updateDotScale(); updateAuto(dt);
  drawCoins();
  if (P) { updateGuide(); }
  updateGhost();
  renderMirror();
  const hidden = mode === "replay" ? [] : hideNearCamera();
  renderer.render(scene, camera);
  for (const m of hidden) { m.visible = true; }
  requestAnimationFrame(frame);
}
(async function boot() {
  try {
    META = await (await fetch("levels.json")).json();   // the first six blocks (classic mode reads only this file)
    const more = await (await fetch("levels_more.json")).json();   // the other Pacific Heights blocks, numbered on from 6
    META.levels = META.levels.concat(more.levels);
    LAYERS = await (await fetch("layers.json")).json();
    const rev8 = await (await fetch("levels_rev8.json")).json(), rev8Layers = await (await fetch("layers_rev8.json")).json();   // the main ride, numbered on after them
    rev8Base = META.levels.length;
    META.levels = META.levels.concat(rev8.levels);
    for (const key of Object.keys(rev8Layers.levels)) { LAYERS.levels[String(rev8Base + Number(key))] = rev8Layers.levels[key]; }
  }
  catch (e) { $("card").insertAdjacentHTML("beforeend", "<p>Couldn't load the streets. Reload the page to try again.</p>"); return; }
  $("play").textContent = "Loading streets…"; $("play").disabled = true;
  await new Promise((r) => setTimeout(r, 30));
  ORDER = levelList("rev8"); reset(); applyLook();
  tendDots();   // in the background, the first block first; the drawn street shows until they arrive
  $("play").disabled = false;
  fillMenu();
  requestAnimationFrame(frame);
  if (location.hash === "#lanes") {
    let worst = [0, 0, 0], at = [0, 0, 0], tight = 99;
    for (let x = 0; x < 2000; x += 0.5) {
      while (segs[segs.length - 1].S < x + 300) addSeg();
      for (let i = 0; i < 3; i++) { const d = Math.abs(laneX(i, x + 0.5) - laneX(i, x)); if (d > worst[i]) { worst[i] = d; at[i] = x; } }
      tight = Math.min(tight, hardLine(x) - laneX(0, x));
    }
    // right-then-back bulges: how far lane A swings right of the line on both sides within ±30 m
    const xs = []; for (let x = 0; x < 2000; x += 0.5) xs.push(laneX(0, x));
    let big = 0, worstB = 0, run = false;
    for (let i = 60; i < xs.length - 60; i++) {
      let l = 99, r = 99; for (let j = 1; j <= 60; j++) { l = Math.min(l, xs[i - j]); r = Math.min(r, xs[i + j]); }
      const b = xs[i] - Math.max(l, r); worstB = Math.max(worstB, b);
      if (b > 0.3 && !run) { big++; run = true; console.log("BULGES at " + i / 2 + " segs " + segs.map((q) => q.S + "-" + (q.S + q.len).toFixed(0)).join(",")); } else if (b < 0.1) run = false;
    }
    console.log("BULGES over 0.3 m: " + big + " worst " + worstB.toFixed(2) + " m");
    console.log("LANES worst step per 0.5 m: " + worst.map((w, i) => w.toFixed(3) + " at s=" + at[i]).join(" | ") + " ; min gap lane A to parked line " + tight.toFixed(2));
  }
  if (location.hash === "#keys") {   // test: any key starts, M/V don't; any key retries after a crash
    const k = (code) => dispatchEvent(new KeyboardEvent("keydown", { code, key: code }));
    k("KeyM"); const a = mode; k("Enter"); const b = mode; endAttempt(); overAt = -1e9; k("KeyX"); const c = mode;
    console.log(`BOT keys afterM=${a} afterEnter=${b} afterX=${c}`); toggleMusic();
  }
  if (location.hash.startsWith("#rag")) {   // test: crash at speed, let the ragdoll play for N ticks, freeze for a screenshot
    const n = parseInt(location.hash.slice(4)) || 50;
    start(); runT = 20; for (let k = 0; k < 30; k++) { objs.length = 0; update(1 / 30); updateCamera(1 / 30); }
    P.noOver = true; crash({ kind: "van", lane: P.lane, s: P.s, len: 4.5 });
    for (let k = 0; k < n; k++) { updateFx(1 / 60); updateCamera(1 / 60); }
    const r = rag.pts; console.log(`BOT rag t=${rag.t.toFixed(2)} hits=${rag.hits} broken=${rag.broken} head=${r.head.y.toFixed(2)} pelvis=${r.pelvis.y.toFixed(2)} armgap=${Math.hypot(r.rSh.x - r.neck.x, r.rSh.y - r.neck.y, r.rSh.z - r.neck.z).toFixed(2)} spread=${(r.head.z - r.lFt.z).toFixed(2)}`);
    slow = 0; mode = "pause"; rag.acc = -1e9;
    if (location.hash.endsWith("card")) { P.noOver = false; endAttempt(); console.log("BOT card " + $("card").innerText.replace(/\s+/g, " ")); }
  }
  if (location.hash === "#roof") {   // test: a jam right ahead (car, truck, car); the bot rides the roofs
    start(); runT = 10; for (const o of objs) scene.remove(o.mesh); objs.length = 0; P.lane = P.from = 1; P.t = 1;
    addJamVehicle(false, P.s + 20); addJamVehicle(true, P.s + 26.5); addJamVehicle(false, P.s + 37.5);
    nextPat = P.s + 200; nextPasser = 999;
    let maxY = 0, onTruck = 0;
    for (let k = 0; k < 150 && mode === "ride"; k++) {
      const t = objs.find((o) => o.lane === 1 && o.s + o.len > P.s && o.s < P.s + 14 && !(P.y >= o.h - 0.3));
      if (t && !P.air && t.s - P.s < 1.5 + P.v * (t.kind === "truck" ? 0.15 : 0.18)) input.jump = 1;
      update(1 / 30); updateCamera(1 / 30); maxY = Math.max(maxY, P.y); if (P.y > 3) onTruck++;
    }
    console.log(`BOT roof mode=${mode} maxY=${maxY.toFixed(2)} ticksOnTruck=${onTruck} dist=${Math.round(P.dist)}`);
  }
  if (location.hash === "#surf") {
    start(); runT = 6; for (const o of objs) scene.remove(o.mesh); objs.length = 0; nextPat = P.s + 400; nextPasser = 999;
    P.lane = P.from = 2; P.t = 1; P.x = laneX(2, P.s);
    const mesh = makeVehicle("sedan", 0x2f4f7a); scene.add(mesh); passers.push({ s: P.s - 12, v: P.v + 8, mesh, honked: false });
    let maxGain = 0, rode = 0, s0 = P.s, t0 = 0;
    for (let k = 0; k < 240 && mode === "ride"; k++) {
      const c = passers[0]; if (c && !P.air && !P.onCar && P.s - 1.2 - c.s < (c.v - P.v) * 0.25 && P.s - 1.2 - c.s > 0) input.jump = 1;
      update(1 / 30); updateCamera(1 / 30); if (P.onCar) rode++;
    }
    console.log(`BOT surf mode=${mode} ticksOnCar=${rode} coins=${P.coins} y=${P.y.toFixed(2)} extra=${(P.s - s0 - 8 * 0).toFixed(1)}`);
  }
  if (location.hash === "#side") {   // jump in the door-zone lane, switch into the middle lane onto a stopped car's roof
    start(); runT = 6; for (const o of objs) scene.remove(o.mesh); objs.length = 0; nextPat = P.s + 400; nextPasser = 999;
    const mesh = makeVehicle("sedan", 0xd8dde3); scene.add(mesh); objs.push({ kind: "car", lane: 1, s: P.s + 8, len: 4.5, h: 1.5, mesh, speed: 0, platform: true });
    let maxY = 0, onRoof = 0;
    for (let k = 0; k < 90 && mode === "ride"; k++) {
      if (k === 2) input.jump = 1; if (k === 6) moveLane(1);
      update(1 / 30); updateCamera(1 / 30); if (Math.abs(P.y - 1.5) < 0.01 && !P.air) onRoof++;
    }
    console.log(`BOT side mode=${mode} ticksOnRoof=${onRoof} lane=${P.lane}`);
  }
  if (location.hash === "#finale") {   // test: straight to the finale; logs the shares it computed
    startFinale(); console.log("BOT finale share " + finale.share.join("/") + " of " + finale.share.metres + " m, length " + finaleLength() + " s");
  }
  if (location.hash.startsWith("#bot")) runBot(parseInt(location.hash.slice(4)) || 2400);
})();

// test bot (#bot): plays at a fixed tick and logs what happened
async function runBot(ticks) {
  start();
  for (let k = 0; k < ticks && mode === "ride"; k++) {
    // look ahead: if the current lane is blocked by something not jumpable within 14 m, switch to a free lane; jump low things
    const threat = (lane) => objs.find((o) => !o.dead && o.lane === lane && o.s + o.len > P.s && o.s < P.s + 14 + Math.max(0, -(o.speed || 0)) * 1.2 && !(o.platform && P.y >= o.h - 0.3));
    const passerSoon = passers.some((c) => { const b = P.s - 1.2 - c.s; return b > -4.5 && b / Math.max(1, c.v - P.v) < 1.8; });
    if (P.lane === 2 && passerSoon && P.t >= 1 && !threat(1)) moveLane(-1);
    const t = threat(P.lane);
    if (t && P.t >= 1) {
      if (["cones", "boxes", "bin", "barrier", "person"].includes(t.kind) && t.s - P.s < 1.5 + P.v * 0.12) input.jump = 1;
      else if (["car", "slow"].includes(t.kind) && t.s - P.s < 1.5 + P.v * 0.18) input.jump = 1;
      else if (t.kind === "door" && t.s - P.s < 1.5 + P.v * 0.2) input.jump = 1;
      else if (t.kind === "truck" && P.y > 1.2 && !P.air && t.s - P.s < 1.5 + P.v * 0.15) input.jump = 1;   // car roof -> truck roof
      else if (t.kind === "van" || t.kind === "truck") { for (const l of [0, 1, 2]) if (l !== P.lane && !threat(l) && !(l === 2 && passerSoon)) { moveLane(l - P.lane > 0 ? 1 : -1); break; } }
    }
    update(1 / 30); updateFx(1 / 30); updateCamera(1 / 30);
  }
  if (ticks < 2400 && mode === "ride") mode = "pause";
  console.log(`BOT end mode=${mode} dist=${Math.round(P.dist)} coins=${P.coins} speed=${Math.round(P.v * 3.6)} t=${runT.toFixed(1)}`);
}
