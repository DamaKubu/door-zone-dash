// physics: the rider each step (lanes, jumps, roofs, surfing, sidewalk), collisions, crashes and the ragdoll
"use strict";

// ---------------------------------------------------------------- the run
function update(dt) {
  runT += dt;
  P.v = (9 + 16 * ramp(100)) * (hurt("leg") ? 0.92 : 1);   // 32 km/h at the start, ~58 after a minute, ~73 after two, never over 90; a cast slows you a little
  P.s += P.v * dt; P.dist += P.v * dt;
  while (segs[segs.length - 1].S < P.s + 260) addSeg();
  while (segs.length > 2 && segs[0].S + segs[0].len < P.s - BEHIND_KEEP) {
    const q = segs.shift();
    scene.remove(q.group);
    if (q.d.dots) { scene.remove(q.d.dots); }
    if (q.cross) { scene.remove(q.cross); }
    laneCache.clear(); rawCache.clear(); clipCache.clear(); walkCache.clear();
  }
  trackRun(dt);
  if (P.s >= run.endS) { levelCleared(); return; }
  tutorialTick(dt);
  // lane change: a quick ease-out from wherever you were; on a car's roof you sit where the car is
  P.t = Math.min(1, P.t + dt / (LANE_TIME * (hurt("arm") ? 1.5 : 1)));   // one-handed, lane changes are slower
  const ease = 1 - Math.pow(1 - P.t, 3), prevX = P.x;
  P.surfX += ((P.onCar ? SURF_X : 0) - P.surfX) * smooth(dt, 10);
  P.x = laneX(P.lane, P.s) + P.ox * (1 - ease) + P.surfX;
  // jump (buffered, with coyote time) and drop
  if (input.jump) { P.jumpBuf = JUMP_BUFFER; }
  if (input.drop && P.air) { P.vy = Math.min(P.vy, DROP_V); }
  input.jump = input.drop = 0;
  if (P.jumpBuf > 0 && (!P.air || P.coyote > 0)) {
    P.jumpBuf = 0; P.coyote = 0; P.vy = JUMP * (hurt("leg") ? 0.9 : 1); P.air = true; P.takeoffY = P.y;
    P.sqA = -0.45; P.sqT = 0;
    sfx("jump"); playLog.takeoff();
  }
  P.jumpBuf = Math.max(0, P.jumpBuf - dt); P.coyote = Math.max(0, P.coyote - dt); P.bumpT = Math.max(0, P.bumpT - dt); P.hurtT = Math.max(0, P.hurtT - dt);
  let support = 0, supportBy = null, wall = null;
  for (const o of objs) {
    if (o.dead) continue;
    if (o.kind === "slow" && o.base) { driveSlow(o, dt); }
    if (o.speed > 0) for (const f of objs) if (f !== o && !f.dead && f.lane === o.lane && f.s > o.s && f.s < o.s + o.len + 1.5) { o.speed = 0; o.s = Math.min(o.s, f.s - o.len - 1.2); }
    if (o.speed) { o.s += o.speed * dt * (o.turning ? 1 - o.turnT / TURN_TIME : 1); spinWheels(o.mesh, o.speed * dt); }
    if (o.kind === "door") { updateDoor(o, dt); }
    if (o.kind === "person") { updatePerson(o, dt); }
    const ox = objX(o);
    if (o.kind !== "door" && o.kind !== "person") { o.mesh.position.x = ox; o.mesh.position.z = -(o.s + o.len / 2); }
    if (o.turning) { const k = Math.min(1, o.turnT / TURN_TIME); o.mesh.rotation.y = -k * Math.PI / 2; o.mesh.position.x = laneX(1, o.s) + k * k * TURN_WIDE; }
    if (o.mesh.userData.haz) { const on = Math.floor(runT * 3) % 2 === 0; o.mesh.userData.haz.forEach((l) => (l.visible = on)); }
    if (o.kind === "person" && !o.passed && P.s - 1.2 > o.s + o.len) {   // squeezed past someone: a small bonus
      o.passed = true;
      if (Math.abs(P.x - ox) < CLOSE_CALL && !P.dead) { P.coins += 2; popText("CLOSE CALL  +2"); sfx("coin"); }
    }
    const overS = P.s > o.s && P.s - 1.2 < o.s + o.len, overX = Math.abs(P.x - ox) < hitWidth(o);
    if (!overS || !overX) continue;
    if (o.kind === "door" && o.angle < 0.6) continue;
    if (o.kind === "oncoming" && P.air && P.vy <= 0 && P.y >= o.h - 0.3 && P.y < o.h + HEAD_ON_REACH && o !== P.lastRoof) { P.y = o.h; headOnHop(o); continue; }   // touch its roof on the way down: boing
    const fromRoof = P.air && P.takeoffY >= o.h - ROOF_TO_ROOF;   // off one roof onto the next: you make it
    const reach = o.platform && (P.y >= o.h - 0.9 || fromRoof || (o.kind === "truck" && P.air && P.y >= TRUCK_REACH && P.takeoffY >= TRUCK_REACH));
    if (reach) {   // close enough: you scramble onto the roof (a truck from a car roof: any jump or drop at roof height gets you up)
      if (o.h > support) { support = o.h; supportBy = o; }
      continue;
    }
    if (P.y < o.h - 0.15) {
      if (SMASH.has(o.kind)) { smash(o); continue; }
      if (o.ghosted) { continue; }   // you were already inside it while seeing stars: let you out the other side
      // already alongside it while switching lanes: you came in from the side, so you bounce back instead of crashing
      const fromSide = P.s - o.s > 0.5;
      if (fromSide && (P.bumpT > 0 || P.t < 1)) {
        if (P.bumpT <= 0) { bounceBack(); }
        continue;
      }
      if (P.hurtT > 0) { o.ghosted = true; continue; }   // still seeing stars: you ghost through
      wall = o;
    }
  }
  if (wall) return crash(wall);
  const walkHit = sidewalkHit();
  if (walkHit) { return crash(walkHit); }
  // cars from behind are low too: high enough and one rolls in under you, you land on its roof and surf it
  const wasOn = P.onCar;
  P.onCar = null;
  for (const c of passers) {
    if (c.shrug || c.x === undefined) continue;
    if (P.s > c.s - 4.5 && P.s - 1.2 < c.s && Math.abs(P.x - c.x) < 1.2 && P.y >= roofCatch()) {
      if (1.5 >= support) { support = 1.5; supportBy = c; }
      P.onCar = c;
    }
  }
  if (P.onCar && !wasOn && !P.onCar.surfed) startSurf(P.onCar);
  if (P.lane === SIDEWALK && P.t > 0.5 && support < 0.15) { support = 0.15; supportBy = null; }   // up the kerb
  const yBefore = P.y;
  if (P.air) {
    const g = (P.vy > 0 ? G_UP : G_DOWN) * (Math.abs(P.vy) < HANG_V ? HANG_G : 1);
    P.y += P.vy * dt - 0.5 * g * dt * dt; P.vy -= g * dt;
    if (P.y <= support && P.vy <= 0) { land(support, supportBy, yBefore); }
  } else if (support < P.y - 0.05) {
    P.air = true; P.vy = 0; P.coyote = COYOTE; P.takeoffY = P.y;
  } else {
    P.y = support; P.coyote = COYOTE;
  }
  // coins
  for (const c of coins) {
    if (c.got) continue;
    if (c.car) c.speed = c.car.speed; c.s += c.speed * dt;
    const cx = laneX(c.lane, c.s);
    c.x = cx; c.turn += dt * 5;
    if (Math.abs(c.s - (P.s - 0.6)) < 0.9 && Math.abs(cx - P.x) < 0.7 && Math.abs(c.y - (P.y + 0.9)) < 1.0) { c.got = true; P.coins += P.sense; sfx("coin"); }
  }
  // cars from behind: they overtake beside the centre line; a warning shows ~2 s before they reach you
  if (runT > nextPasser && !passers.some((c) => c.hold > 0)) {
    nextPasser = runT + (2.6 - 1.7 * ramp(100)) * (0.6 + rand() * 0.8) * PASSER_EVERY[roomAhead(P.s)];
    const n = rand() < 0.35 ? 2 + (rand() < 0.4) : 1, v = Math.max(SPEED_LIMIT, P.v + PASS_EXTRA) + rand() * 2;   // sometimes a queue of 2-3
    for (let k = 0; k < n; k++) {
      const s = P.s - 34 - k * 9;
      if (passers.some((c) => Math.abs(c.s - s) < 8)) continue;
      passers.push({ s, v, v0: v, mesh: addCarMesh(), honked: false });
    }
  }
  let warn = false, warnHot = false;
  passers.sort((a, b) => b.s - a.s);
  for (let i = 0; i < passers.length; i++) {
    const c = passers[i], ahead = passers[i - 1], sBefore = c.s;
    const riding = c === P.onCar && !c.shrug;
    if (riding) { c.v += (P.v + 3 - c.v) * Math.min(1, dt * 2); }   // the driver notices and eases off a little
    if (c.shrug) { c.v += 9 * dt; }
    else if (!riding && c.v0) { c.v += (Math.max(c.v0, P.v + PASS_EXTRA) - c.v) * smooth(dt, 1.5); }   // held up behind another car: back up to speed once it's clear
    if (!riding && !c.shrug) { holdBack(c, dt); }
    c.s += c.v * dt;
    if (c.hold > 0) { c.s = Math.min(c.s, P.s - 1.2 - HOLD_GAP + (HOLD_GAP - TAIL_GAP) * (c.pressure || 0)); warn = true; }
    if (ahead && c.s > ahead.s - 7) { c.s = ahead.s - 7; c.v = Math.min(c.v, ahead.v); }   // no driving into the car in front
    if (riding) {   // the car carries you: you move exactly as it does, settling into the middle of the roof
      const gain = c.s - sBefore - P.v * dt + (c.s - 1.6 - P.s) * smooth(dt, 3);
      P.s += gain; P.dist += gain;
      surfTick(c, dt);
    }
    const x = passerX(c);
    if (c.x === undefined) { c.x = x; }
    c.x += (x - c.x) * Math.min(1, dt * 6);
    c.lane = 2;
    c.mesh.position.set(c.x, 0, -(c.s - 2.25));
    const behind = P.s - 1.2 - c.s, eta = behind / Math.max(1, c.v - P.v);
    if (behind > 0 && eta < 2.2) {
      warn = true;
      if (P.lane === c.lane && (c.close || practiceName) && !c.closeDone) { warnHot = true; }   // only a car that will really come through your line
      if (!c.honked && P.lane === c.lane) { c.honked = true; sfx("honk"); }
    }
    const underYou = c.s > P.s - 1.2 && c.s - 4.5 < P.s && Math.abs(P.x - c.x) < 1.2 && P.y < roofCatch();
    if (underYou && P.hurtT > 0) { c.ghosted = true; }
    if (underYou && c !== P.onCar && !c.shrug && !c.close && !c.ghosted && P.hurtT <= 0) {
      const fromSide = c.s - (P.s - 1.2) > 1.5;   // it was already beside you when you swerved into it
      if (fromSide && (P.bumpT > 0 || P.t < 1)) {
        if (P.bumpT <= 0) { bounceBack(); }
        continue;
      }
      return crash({ kind: "passer", lane: c.lane, s: c.s - 4.5, len: 4.5 });
    }
  }
  passers = passers.filter((c) => { if (c.s > P.s + 160 || c.s < P.s - BEHIND_KEEP) { dropMesh(c.mesh); return false; } return true; });
  P.warn = 0;
  if (warn) { P.warn = warnHot ? 2 : 1; }
  trackPasses(dt); zoneDoors(dt);
  updateRoom(dt);
  // oncoming traffic in its own lane: scenery, you never ride there
  const oneWayNear = segs.some((q) => q.d.level.one_way && P.s + 170 > q.S - GAP && P.s < q.S + q.len + GAP);   // a car spawned now would drive the wrong way down it
  if (runT > nextOncoming && !oneWayNear) {
    nextOncoming = runT + spawnOncoming();
  }
  if (runT > nextWalker) {   // people on both sidewalks, walking towards you or away
    const ws = P.s + 70 + rand() * 50, g = segAt(ws), busy = (g && g.d.level.colour_scan ? WALKER_GAP_BUSY : 1) * (low ? LOW_WALKERS : 1);
    nextWalker = runT + (WALKER_GAP[0] + rand() * (WALKER_GAP[1] - WALKER_GAP[0])) * busy;
    if (g) { addWalker(ws, g, rand() < 0.45 ? 1 : -1); }
  }
  updateSidewalk(dt);
  for (const o of scenery) {
    driveOncoming(o, dt);
    o.s -= o.v * dt; o.mesh.position.set(oncomingX(o.s), 0, -(o.s + o.len / 2)); spinWheels(o.mesh, -o.v * dt);
    if (o.stopAt === undefined) { setBrake(o.mesh, o.v < 0.3); }
  }
  scenery = scenery.filter((o) => { if (o.s < P.s - 20) { dropMesh(o.mesh); return false; } return true; });
  // new rows ahead; clean up behind
  const gap = 20 - 11 * ramp(110);
  while (nextPat < P.s + 120) {
    if (runT > 8 && rand() < 0.14) nextPat = spawnJam(nextPat) + gap * 0.7;   // now and then: a roof run
    else { spawnRow(nextPat); nextPat += gap * (0.85 + rand() * 0.3); }
  }
  objs = objs.filter((o) => { if (o.s + o.len < P.s - BEHIND_KEEP || o.s > P.s + 400 || (o.leaving && o.s + o.len < P.s - 8) || o.turned) { dropMesh(o.mesh); return false; } return true; });
  coins = coins.filter((c) => !c.got && c.s >= P.s - BEHIND_KEEP);
  poseRider(dt, prevX);
  // HUD
  updateEvent();
  setText("vCoins", P.coins); setText("vScore", Math.floor(P.dist + P.coins * 10)); setText("vSpeed", Math.round(P.v * 3.6));
  const here = blockAt(P.s);
  if (here && here !== P.block) {
    if (P.block && look === "auto") { autoNext(); }   // Auto: each new block gets the next layer
    P.block = here; showBlock(here);
  }
  music.tempo = 118 + Math.min(40, runT * 0.6);
}

let walkNoted = store.get("dash-walknote", false);
function nextKerbGap(s) {   // where the next gap in the parked cars is, within reach; null if there's none
  for (let t = s; t < s + KERB_LOOK; t += 0.5) {
    if (!parkedCarAt(t - 1.5, t + 3)) { return t; }
  }
  return null;
}
function updateKerbHint(dt) {   // asked for the kerb beside a parked car: how far the gap is
  let text = "";
  if (P.wantUp && P.lane !== 0) { P.wantUp = false; }
  if (P.lane === 0 && !P.onCar) {
    P.kerbT -= dt;
    if (P.kerbT <= 0) { P.kerbT = 0.2; P.kerbGap = nextKerbGap(P.s); }
    const here = P.kerbGap !== null && P.kerbGap - P.s < 0.6;
    if (P.wantUp && (here || (P.air && P.y > KERB_OVER))) { P.wantUp = false; moveLane(-1); }
    else if (P.wantUp && P.kerbGap !== null) { text = `→ kerb in ${Math.ceil(P.kerbGap - P.s)} m`; }
    else if (P.wantUp && !P.air) { P.wantUp = false; }
  }
  P.kerbText = text;
}
function updateSidewalk(dt) {   // allowed for a moment; after that every half second costs a coin
  updateKerbHint(dt);
  if (P.wantDown && P.lane === SIDEWALK && !parkedCarAt(P.s - 1.5, P.s + 3)) { moveLane(1); }
  if (P.lane !== SIDEWALK) { P.walkT = 0; P.walkFine = 0; return; }
  P.walkT += dt;
  if (P.walkT < SIDEWALK_GRACE) { return; }
  if (P.walkFine === 0) { popText(pick(["HEY! SIDEWALK!", "GET OFF THE SIDEWALK!", "BIKE LANE'S THAT WAY!"])); }
  P.walkFine += dt;
  while (P.walkFine >= SIDEWALK_FINE_EVERY) { P.walkFine -= SIDEWALK_FINE_EVERY; if (P.coins > 0) { P.coins--; } }
}
function sidewalkClear(s0, s1) {   // no scanned tree, pole, hydrant or bin on the riding line between s0 and s1
  for (let s = s0; s < s1; s += 0.5) {
    const g = segAt(s);
    if (!g) { continue; }
    const off = sidewalkX(s) - kerbRightAt(s);
    for (const ob of g.d.walkObs) {
      if (Math.abs(ob.s - (s - g.S)) < ob.ls / 2 + 0.6 && Math.abs(ob.off - off) < ob.lo / 2 + 0.3) { return false; }
    }
  }
  return true;
}
function sidewalkHit() {   // trees, poles, hydrants and bins from the scan stand on the sidewalk
  if (P.lane !== SIDEWALK || P.t < 0.4 || P.hurtT > 0) { return null; }
  const g = segAt(P.s);
  if (!g) { return null; }
  const local = P.s - 0.6 - g.S, off = P.x - kerbRightAt(P.s), up = P.y - 0.15;
  for (const ob of g.d.walkObs) {
    if (Math.abs(ob.s - local) < ob.ls / 2 + 0.6 && Math.abs(ob.off - off) < ob.lo / 2 + 0.3 && up < ob.h - 0.15) {
      return { kind: ob.kind, lane: SIDEWALK, s: g.S + ob.s - ob.ls / 2, len: ob.ls, h: ob.h };
    }
  }
  return null;
}
function smooth(dt, rate) { return 1 - Math.exp(-dt * rate); }   // frame-rate independent easing towards a target
function land(h, by, yBefore) {
  const impact = Math.min(1, -P.vy / 12);
  P.yOff = Math.min(0, yBefore - h);   // scrambled up onto a roof: the body catches up over a few frames instead of popping
  P.y = h; P.air = false; P.vy = 0; P.coyote = COYOTE;
  P.sqA = 0.3 + 0.6 * impact; P.sqT = 0;
  sfx("land"); playLog.land(h, by);
  if (h <= 0.2) { P.chain = 0; P.lastRoof = null; P.headOn = 0; return; }
  if (by && by.kind === "oncoming") { headOnHop(by); return; }
  if (by === P.lastRoof) return;
  P.lastRoof = by; P.chain++;
  if (P.chain >= 2) { const bonus = P.chain - 1; P.coins += bonus; popText(`ROOF ×${P.chain}  +${bonus}`); }
}
function headOnHop(o) {   // landed on a car coming straight at you: its roof flings you up and over; chain them for more
  P.headOn++;
  const bonus = HEAD_ON_COINS * P.headOn;
  P.coins += bonus; P.lastRoof = o;
  P.vy = JUMP * 0.9; P.air = true; P.coyote = 0; P.takeoffY = P.y; P.sqA = -0.4; P.sqT = 0;
  popText(`HEAD-ON HOP ×${P.headOn}  +${bonus}`); sfx("honk"); playLog.event("head-on", P.headOn);
}
function bounceBack() {   // clipped something side-on: back to the lane you came from
  setLane(P.prevLane); P.bumpT = BUMP_GRACE; shake = Math.max(shake, 0.3); sfx("bonk");
}
function startSurf(c) {
  c.surfed = true; c.rideT = 0; c.coinT = 0; c.got = 0;
  P.coins += 5; sfx("honk"); playLog.event("surf");
  const w = sprite(pick(["FREE RIDE!", "WHEEE!", "CAR SURF!"]), "#7cf0ff"); w.position.set(P.x, 3.2, -(P.s + 2)); scene.add(w); fx.push({ m: w, word: true, follow: true, t: 0, life: 0.9 });
}
function surfTick(c, dt) {
  c.rideT += dt; c.coinT += dt;
  while (c.coinT >= SURF_COIN_EVERY) { c.coinT -= SURF_COIN_EVERY; c.got++; P.coins++; sfx("coin"); }
  if (c.rideT >= SURF_TIME) hopOff(c);
}
function hopOff(c) {   // the ride is over: a little hop off the back, and the driver speeds away
  c.shrug = true; P.onCar = null; playLog.event("surf-end", c.got);
  if (!P.air) { P.vy = 6.5; P.air = true; P.coyote = 0; P.sqA = -0.35; P.sqT = 0; sfx("jump"); }
  const w = sprite(pick(["THANKS!", "CHEERS!", "BYE!"]), "#7cf0ff"); w.position.set(P.x, 3.0, -(P.s + 2)); scene.add(w); fx.push({ m: w, word: true, follow: true, t: 0, life: 0.8 });
}
function poseRider(dt, prevX) {
  const vx = (P.x - prevX) / Math.max(dt, 1e-4);
  P.lean += (Math.max(-0.3, Math.min(0.3, -vx * 0.04)) - P.lean) * smooth(dt, 14);
  P.pitch += ((P.air ? Math.max(-0.25, Math.min(0.22, P.vy * 0.025)) : 0) - P.pitch) * smooth(dt, 10);
  P.yOff *= Math.exp(-dt * 14);
  P.sqT += dt;
  const sq = P.sqA * Math.exp(-P.sqT * 8) * Math.cos(P.sqT * 22);   // squash on landing, stretch on take-off, a little wobble
  rider.position.set(P.x, P.y + P.yOff, -(P.s - 0.75));
  rider.rotation.set(P.pitch, 0, P.lean);
  rider.scale.set(0.85 * (1 + sq * 0.15), 0.85 * (1 - sq * 0.3), 0.85 * (1 + sq * 0.15));
  const u = rider.userData, spin = P.s / (BIKE.r * 0.85);
  for (const w of u.wheels) { w.rotation.x = -spin; }
  poseLegs(u, -spin * 0.45, hurt("leg"));   // in a cast: the other leg does the work
  for (const m of u.armR) { m.visible = !hurt("arm") && (bodyShown || m !== u.armR[0]); }   // in POV only the hands show, on the bars
  rider.visible = P.hurtT <= 0 || Math.floor(P.hurtT * 12) % 2 === 0;
}

// ---------------------------------------------------------------- crash: cartoon tumble, then the score
const WORDS = { squeeze: ["CLIPPED!", "TOO CLOSE!"], passer: ["HONK HONK!", "WHAM!", "RUDE!"], door: ["DOORED!", "THWACK!"], car: ["BONK!", "CRUNCH!"], slow: ["BONK!", "SPLAT!"], van: ["CLANG!", "BONK!"], truck: ["KLONK!", "WALL OF TRUCK!", "BOOM!"], oncoming: ["KA-BLAM!", "HONK HONK!"],
  person: ["SORRY!", "OOF!", "WATCH IT!"], tree: ["THWACK!", "TIMBER!"], pole: ["BONG!", "DING!"], hydrant: ["CLONK!", "FWOOSH!"], bin: ["CLONK!", "BINNED!"],
  cones: ["OOF!", "WHOOPS!"], boxes: ["OOF!", "FLOP!"], bin: ["DONK!", "CLONK!"], barrier: ["CLANG!", "OUCH!"] };
function sprite(text, colour) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 160; const g = c.getContext("2d");
  g.font = "800 96px 'Bricolage Grotesque', Impact, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.translate(256, 82); g.rotate(-0.08);
  g.lineJoin = "round"; g.lineWidth = 18; g.strokeStyle = "#1a0b03"; g.strokeText(text, 0, 0); g.fillStyle = colour; g.fillText(text, 0, 0);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); sp.renderOrder = 20; return sp;
}
const SMASH = new Set(["cones", "boxes"]);
function smash(o) {   // ride straight through: it goes BOOM, the bits fly, you lose a few coins and a little speed
  if (tutorialCatch(o)) { return; }
  o.dead = true; scene.remove(o.mesh);
  const base = o.mesh.position.clone();
  for (const part of o.mesh.children) {
    const ch = part.clone(); ch.position.add(base); scene.add(ch);
    fx.push({ m: ch, v: new THREE.Vector3((rand() - 0.5) * 7, 4 + rand() * 4, -(P.v * 0.7 + rand() * 4)), w: new THREE.Vector3(rand() * 12, rand() * 12, rand() * 12), g: 0.1, life: 1.6 });
  }
  const word = sprite(pick(["BOOM!", "KA-POW!", "SMASH!", "BLAM!"]), "#ff8a2b"); word.position.set(P.x, 2.4, -(P.s + 1.5)); scene.add(word);
  fx.push({ m: word, word: true, t: 0, life: 0.7 });
  const lost = Math.min(3, P.coins); P.coins -= lost; runT = Math.max(0, runT - 2);   // speed comes from run time: a small slow-down
  shake = Math.max(shake, 0.45); sfx("boom");   // smashes keep the full jolt; only the big crash is calm
  try { navigator.vibrate && navigator.vibrate(40); } catch (e) {}
}
// ---------------------------------------------------------------- ragdoll: position-based particles, bones, joint limits and soft joints
// Fifteen particles (head, neck, shoulders, elbows, hands, pelvis, hips, knees, feet) joined by bones of fixed length; the
// torso is braced into a rigid box. Each step: gravity, then a few passes over the bones, the joint limits (knees and
// elbows bend one way only, hips and shoulders within a cone, the neck a little) and a soft pull back towards a relaxed
// pose, so the body tumbles like a body and comes to rest lying naturally. The street and the vehicles nearby are solid,
// with sliding friction.
let rag = null;
const RAG_PTS = { head: [0, 1.62, -0.32], neck: [0, 1.4, -0.16], pelvis: [0, 0.92, 0.08], lSh: [0.2, 1.36, -0.14], rSh: [-0.2, 1.36, -0.14],
  lEl: [0.26, 1.12, -0.36], rEl: [-0.26, 1.12, -0.36], lHa: [0.26, 1.0, -0.6], rHa: [-0.26, 1.0, -0.6],
  lHip: [0.12, 0.9, 0.08], rHip: [-0.12, 0.9, 0.08], lKn: [0.13, 0.68, -0.22], rKn: [-0.13, 0.68, -0.22], lFt: [0.13, 0.28, -0.05], rFt: [-0.13, 0.28, -0.05] };
const RAG_RADIUS = { head: 0.13, neck: 0.08, pelvis: 0.12, lSh: 0.08, rSh: 0.08, lHip: 0.1, rHip: 0.1 };   // the rest: 0.06
const RAG_TORSO = ["neck", "lSh", "rSh", "pelvis", "lHip", "rHip"];   // braced into one rigid block, every pair
const RAG_BONES_JOIN = [["head", "neck"], ["lSh", "lEl"], ["lEl", "lHa"], ["rSh", "rEl"], ["rEl", "rHa"], ["lHip", "lKn"], ["lKn", "lFt"], ["rHip", "rKn"], ["rKn", "rFt"]];
// [parent, child, relaxed direction in the torso's frame (side, up, forward)]: arms hang a little forward with soft elbows, legs slightly bent
const RAG_REST = [["neck", "head", [0, 1, 0.12]], ["lSh", "lEl", [0.15, -1, 0.25]], ["lEl", "lHa", [0, -1, 0.75]], ["rSh", "rEl", [-0.15, -1, 0.25]], ["rEl", "rHa", [0, -1, 0.75]],
  ["lHip", "lKn", [0.04, -1, 0.2]], ["lKn", "lFt", [0, -1, -0.12]], ["rHip", "rKn", [-0.04, -1, 0.2]], ["rKn", "rFt", [0, -1, -0.12]]];
// hinges: [upper, middle, lower, which way the middle joint must point (+1 forward: knees; -1 back: elbows), shortest fold as a share of the full reach]
const RAG_HINGES = [["lHip", "lKn", "lFt", 1, 0.45], ["rHip", "rKn", "rFt", 1, 0.45], ["lSh", "lEl", "lHa", -1, 0.35], ["rSh", "rEl", "rHa", -1, 0.35]];
// cones: [joint, child, side (+1 left, -1 right), most it may swing behind the body, how far across the body]
const RAG_CONES = [["lHip", "lKn", 1, 0.45, 0.25], ["rHip", "rKn", -1, 0.45, 0.25], ["lSh", "lEl", 1, 0.9, 0.35], ["rSh", "rEl", -1, 0.9, 0.35]];
const RAG_G = 14, RAG_STEP = 1 / 120, RAG_PASSES = 6, RAG_AIR_DAMP = 0.998, RAG_FRICTION = 0.7, RAG_BOUNCE = 0.15, RAG_NECK = 0.85, RAG_LIMIT = 0.6;
const RAG_TONE = [0.05, 0.012], RAG_TONE_FADE = 1.5;   // pull towards the relaxed pose per step: bracing at first, then limp
const RAG_SOLID = new Set(["car", "slow", "van", "truck", "bin", "barrier"]);
// what you see: [from, to, thickness, colour]; the torso is drawn as one block
const RAG_LIMBS = [["lSh", "lEl", 0.11, 0x3fa9f5], ["lEl", "lHa", 0.09, 0x3fa9f5], ["rSh", "rEl", 0.11, 0x3fa9f5], ["rEl", "rHa", 0.09, 0x3fa9f5],
  ["lHip", "lKn", 0.14, 0x1d2533], ["lKn", "lFt", 0.11, 0x1d2533], ["rHip", "rKn", 0.14, 0x1d2533], ["rKn", "rFt", 0.11, 0x1d2533], ["neck", "head", 0.07, 0xd9a77f]];
const _gs = new THREE.Vector3(), _gu = new THREE.Vector3(), _gf = new THREE.Vector3(), _ga = new THREE.Vector3(), _gb = new THREE.Vector3(), _gm = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function makeRagdoll(at, vel) {
  const pts = {};
  for (const [k, p] of Object.entries(RAG_PTS)) {
    const x = at.x + p[0], y = at.y + p[1] * 0.95, z = at.z + p[2];
    const vz = vel[2] - Math.max(0, p[1] - 0.9) * 5;   // the top of the body pitches forward over the bars
    pts[k] = { x, y, z, px: x - vel[0] * RAG_STEP, py: y - vel[1] * RAG_STEP, pz: z - vz * RAG_STEP, r: RAG_RADIUS[k] || 0.06 };
  }
  const dist = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y, pts[a].z - pts[b].z);
  const sticks = [];
  for (let i = 0; i < RAG_TORSO.length; i++) {
    for (let j = i + 1; j < RAG_TORSO.length; j++) { sticks.push({ a: RAG_TORSO[i], b: RAG_TORSO[j], len: dist(RAG_TORSO[i], RAG_TORSO[j]) }); }
  }
  for (const [a, b] of RAG_BONES_JOIN) { sticks.push({ a, b, len: dist(a, b) }); }
  const lens = {};
  for (const st of sticks) { lens[st.a + st.b] = st.len; }
  const torsoLocal = {};   // where the torso's points sit in its own frame, to keep it a block
  const bones = RAG_LIMBS.map(([a, b, t, c]) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(t / 2, t / 2, 1, 8), mat(c)); scene.add(m);
    return { a, b, m };
  });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1, 0.22), mat(0x3fa9f5)); scene.add(torso);
  const head = new THREE.Group();
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), mat(0xd9a77f)));
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xf4f4f4)); helmet.position.y = 0.03; head.add(helmet);
  scene.add(head);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.18), mat(0xffd23f)); scene.add(pack);
  addRagInjuries(bones, head);
  return { pts, list: Object.values(pts), sticks, lens, torsoLocal, bones, torso, head, pack, boxes: ragBoxes(at), t: 0, broken: false, hits: 0, acc: 0,
    st: { maxH: 0, air: 0, rot: 0, ang: null, bounces: 0, down: false, slide: 0, x0: at.x, z0: at.z, landed: false } };
}
function addRagInjuries(bones, head) {   // the sling, the cast and the bandage stay on
  const white = mat(0xf2f2f2);
  if (hurt("arm")) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.7, 8), white); bones[1].m.add(s); }
  if (hurt("leg")) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.8, 8), white); bones[7].m.add(c); }
  if (hurt("head")) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.025, 6, 16), white); b.rotation.x = Math.PI / 2; b.position.y = -0.02; head.add(b); }
}
function ragBoxes(at) {   // vehicles and street furniture close by, as boxes the body lands on or bounces off
  const out = [];
  for (const o of objs) {
    if (!o.mesh || !RAG_SOLID.has(o.kind) || Math.abs(-o.s - at.z) > 25) { continue; }
    out.push(new THREE.Box3().setFromObject(o.mesh));
  }
  return out;
}
function torsoFrame(r) {   // side (right to left shoulder), up (pelvis to neck), forward (out of the chest)
  const p = r.pts;
  _gu.set(p.neck.x - p.pelvis.x, p.neck.y - p.pelvis.y, p.neck.z - p.pelvis.z).normalize();
  _gs.set(p.lSh.x - p.rSh.x, p.lSh.y - p.rSh.y, p.lSh.z - p.rSh.z);
  _gs.addScaledVector(_gu, -_gs.dot(_gu)).normalize();
  _gf.crossVectors(_gu, _gs);
}
function stepRagdoll(r, dt) {
  r.t += dt;
  r.acc = Math.min(0.1, r.acc + dt);
  for (; r.acc >= RAG_STEP; r.acc -= RAG_STEP) { ragTick(r, RAG_STEP); }
  drawRagdoll(r);
  ragStyle(r, dt);
  const Pv = r.pts.pelvis, still = Math.hypot(Pv.x - Pv.px, Pv.y - Pv.py, Pv.z - Pv.pz) < 0.003;
  if (!r.over && (r.t > 3 || (r.t > 1.4 && still))) { r.over = true; setTimeout(finishCrash, 350); }
  // keep the game's position on the body (ground, culling)
  const k = Math.min(1, dt * 3);
  P.s += (-Pv.z + 3 - P.s) * k; P.x += (Pv.x - P.x) * k; P.y += (Math.max(0, Pv.y - 0.9) - P.y) * k;
}
function ragTick(r, h) {
  for (const p of r.list) {
    const vx = (p.x - p.px) * RAG_AIR_DAMP, vy = (p.y - p.py) * RAG_AIR_DAMP, vz = (p.z - p.pz) * RAG_AIR_DAMP;
    p.px = p.x; p.py = p.y; p.pz = p.z;
    p.x += vx; p.y += vy - RAG_G * h * h; p.z += vz;
  }
  const tone = RAG_TONE[1] + (RAG_TONE[0] - RAG_TONE[1]) * Math.max(0, 1 - r.t / RAG_TONE_FADE);
  for (let pass = 0; pass < RAG_PASSES; pass++) {
    for (const st of r.sticks) { ragStick(r.pts[st.a], r.pts[st.b], st.len, 1); }
    torsoFrame(r);
    ragJoints(r, pass === 0 ? tone : 0);
    for (const p of r.list) { ragCollide(r, p, h); }
  }
}
function ragStick(A, B, len, k) {
  const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, d = Math.hypot(dx, dy, dz) || 1e-6, f = (d - len) / d * 0.5 * k;
  A.x += dx * f; A.y += dy * f; A.z += dz * f; B.x -= dx * f; B.y -= dy * f; B.z -= dz * f;
}
function ragJoints(r, tone) {
  const p = r.pts;
  if (tone > 0) {   // soft joints: each limb eases towards its relaxed direction from where its parent actually is
    for (const [a, b, dir] of RAG_REST) {
      const len = r.lens[a + b] || r.lens[b + a], A = p[a], B = p[b];
      _ga.set(0, 0, 0).addScaledVector(_gs, dir[0]).addScaledVector(_gu, dir[1]).addScaledVector(_gf, dir[2]).normalize().multiplyScalar(len);
      B.x += (A.x + _ga.x - B.x) * tone; B.y += (A.y + _ga.y - B.y) * tone; B.z += (A.z + _ga.z - B.z) * tone;
    }
  }
  for (const [a, m, c, way, fold] of RAG_HINGES) {   // knees and elbows: bend one way, and not further than a fold
    const A = p[a], M = p[m], C = p[c], reach = r.lens[a + m] + r.lens[m + c];
    const ac = Math.hypot(C.x - A.x, C.y - A.y, C.z - A.z);
    if (ac < reach * fold) { ragStick(A, C, reach * fold, RAG_LIMIT); }
    _ga.set(C.x - A.x, C.y - A.y, C.z - A.z); const L2 = _ga.lengthSq() || 1e-6;
    _gb.set(M.x - A.x, M.y - A.y, M.z - A.z); _gb.addScaledVector(_ga, -_gb.dot(_ga) / L2);   // the joint's offset from the straight line
    const out = _gb.dot(_gf) * way;
    if (out < 0) { M.x -= _gf.x * out * way * RAG_LIMIT; M.y -= _gf.y * out * way * RAG_LIMIT; M.z -= _gf.z * out * way * RAG_LIMIT; }
  }
  for (const [j, c, side, back, across] of RAG_CONES) {   // hips and shoulders: not far behind the body, not through it
    const J = p[j], C = p[c], len = r.lens[j + c];
    _ga.set(C.x - J.x, C.y - J.y, C.z - J.z);
    const b = _ga.dot(_gf) + back * len, s = _ga.dot(_gs) * side + across * len;
    if (b < 0) { C.x -= _gf.x * b * RAG_LIMIT; C.y -= _gf.y * b * RAG_LIMIT; C.z -= _gf.z * b * RAG_LIMIT; }
    if (s < 0) { C.x -= _gs.x * s * side * RAG_LIMIT; C.y -= _gs.y * s * side * RAG_LIMIT; C.z -= _gs.z * s * side * RAG_LIMIT; }
  }
  const H = p.head, N = p.neck;   // the neck: the head stays within about 30 degrees of the spine
  _ga.set(H.x - N.x, H.y - N.y, H.z - N.z); const hl = _ga.length() || 1e-6;
  if (_ga.dot(_gu) / hl < RAG_NECK) {
    _gb.copy(_ga).multiplyScalar(1 / hl).lerp(_gu, 0.5).normalize().multiplyScalar(hl);
    H.x += (N.x + _gb.x - H.x) * RAG_LIMIT; H.y += (N.y + _gb.y - H.y) * RAG_LIMIT; H.z += (N.z + _gb.z - H.z) * RAG_LIMIT;
  }
}
function ragCollide(r, p, h) {   // the street and the boxes: pushed out, then sliding friction on what you rest on
  let floor = p.r, onTop = false;
  for (const B of r.boxes) {
    if (p.x < B.min.x - p.r || p.x > B.max.x + p.r || p.z < B.min.z - p.r || p.z > B.max.z + p.r || p.y > B.max.y + p.r || p.y < B.min.y) { continue; }
    const pen = [B.max.y + p.r - p.y, p.x - (B.min.x - p.r), B.max.x + p.r - p.x, p.z - (B.min.z - p.r), B.max.z + p.r - p.z];
    let best = 0;
    for (let i = 1; i < 5; i++) { if (pen[i] < pen[best]) { best = i; } }
    if (best === 0) { floor = Math.max(floor, B.max.y + p.r); onTop = true; }
    if (best === 1) { p.x = B.min.x - p.r; }
    if (best === 2) { p.x = B.max.x + p.r; }
    if (best === 3) { p.z = B.min.z - p.r; }
    if (best === 4) { p.z = B.max.z + p.r; }
  }
  if (p.y >= floor) { return; }
  const vy = p.y - p.py;
  if (vy < -0.02 && !onTop) { r.hits++; }
  p.y = floor; p.py = floor + vy * RAG_BOUNCE;
  const vx = p.x - p.px, vz = p.z - p.pz, v = Math.hypot(vx, vz), slow = RAG_FRICTION * RAG_G * h * h / RAG_PASSES;
  const keep = v > slow ? (v - slow) / v : 0;
  p.px = p.x - vx * keep; p.pz = p.z - vz * keep;
}
function drawRagdoll(r) {
  for (const b of r.bones) { placeBetween(b.m, r.pts[b.a], r.pts[b.b]); }
  torsoFrame(r);
  const N = r.pts.neck, Pv = r.pts.pelvis, len = Math.hypot(N.x - Pv.x, N.y - Pv.y, N.z - Pv.z);
  _gm.makeBasis(_gs, _gu, _gf); r.torso.quaternion.setFromRotationMatrix(_gm);
  r.torso.position.set((N.x + Pv.x) / 2, (N.y + Pv.y) / 2, (N.z + Pv.z) / 2); r.torso.scale.y = len;
  r.pack.quaternion.copy(r.torso.quaternion); r.pack.position.copy(r.torso.position).addScaledVector(_gf, -0.2);
  const H = r.pts.head;
  r.head.position.set(H.x, H.y, H.z); r.head.quaternion.copy(r.torso.quaternion);
}
function placeBetween(m, A, B) {
  _d.set(B.x - A.x, B.y - A.y, B.z - A.z); const len = _d.length();
  m.position.set((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); m.scale.y = Math.max(0.01, len);
  if (len > 1e-4) { m.quaternion.setFromUnitVectors(_up, _d.normalize()); }
}
function ragStyle(r, dt) {   // style: how high, how long in the air, how many flips, how many bounces, how far it slid
  const S = r.st, pv = r.pts.pelvis, nk = r.pts.neck;
  S.maxH = Math.max(S.maxH, pv.y);
  if (!S.landed) {
    if (pv.y > 0.35) { S.air += dt; }
    else if (r.t > 0.15) { S.landed = true; }
  }
  const ang = Math.atan2(nk.y - pv.y, -(nk.z - pv.z));
  if (S.ang !== null) {
    let d = ang - S.ang;
    if (d > Math.PI) { d -= 2 * Math.PI; }
    if (d < -Math.PI) { d += 2 * Math.PI; }
    S.rot += Math.abs(d);
  }
  S.ang = ang;
  if (pv.y < 0.16 && !S.down) { S.down = true; S.bounces++; }
  else if (pv.y > 0.35) { S.down = false; }
  S.slide = Math.hypot(pv.x - S.x0, pv.z - S.z0);
}
function clearRag() {
  if (!rag) { return; }
  for (const b of rag.bones) { scene.remove(b.m); }
  scene.remove(rag.torso); scene.remove(rag.head); scene.remove(rag.pack); rag = null;
}
function hurt(key) { return P !== null && P.hurts.includes(key); }
function lightCrash(o) {   // most bumps cost a limb, not the run; head-on into something big, or a fourth crash, ends it
  if (P.hurts.length >= INJURIES.length || HARD_ALWAYS.has(o.kind)) { return false; }
  if (["car", "slow", "bin", "barrier"].includes(o.kind) && P.v >= HARD_SPEED) { return false; }
  return true;
}
function roofCatch() {   // how high you must be for a car from behind to scoop you onto its roof: lower in the air
  if (P.air) { return PASSER_CATCH; }
  return 0.65;
}
function hitWidth(o) {   // how close across the road counts as hitting it (forgiving: well inside what you see)
  if (o.kind === "door") { return 0.85; }
  if (o.kind === "person") { return 0.55; }
  return 0.75;
}
function passGap(c) { return Math.abs(c.x - P.x) - CAR_HALF - BIKE_HALF; }   // the side-to-side gap between you and a car beside you
function hitName(kind) { return "hit: " + (HIT_NAMES[kind] || kind); }
function logCrash(o) {
  let shown = "no mesh";
  if (o.mesh) { shown = o.mesh.visible && o.mesh.parent !== null ? "visible" : "HIDDEN"; }
  console.log(`BOT crash ${o.kind} light=${lightCrash(o)} ${shown} lane=${o.lane} P.lane=${P.lane} y=${P.y.toFixed(2)} air=${P.air} os=${o.s.toFixed(1)} ps=${P.s.toFixed(1)} px=${P.x.toFixed(2)} hurtT=${P.hurtT.toFixed(2)}`);
}
function ouch(o) {
  const injury = INJURIES[P.hurts.length];
  P.hurts.push(injury[0]); rider.userData[injury[0]].visible = true;
  P.hurtT = HURT_TIME; slow = 0.8; shake = 0.45; runT = Math.max(0, runT - 4); P.sense = 1;
  markEvent(o.kind === "door" ? "door" : "bump");
  if (!P.air) { P.vy = 5; P.air = true; P.takeoffY = P.y; }
  if (o.kind === "person") { o.dead = true; o.mesh.rotation.x = -1.4; o.mesh.position.y = 0.2; }   // knocked flat, cartoon style
  sfx("bonk"); sfx("snap");
  try { navigator.vibrate && navigator.vibrate(80); } catch (e) {}
  const w = sprite(pick(WORDS[o.kind] || ["OUCH!"]), "#ffd23f"); w.position.set(P.x, 2.6, -(P.s + 2)); scene.add(w); fx.push({ m: w, word: true, follow: true, t: 0, life: 0.9 });
  clearPop(); popText("OUCH · " + injury[1], 1500, hitName(o.kind) + (P.hurts.length === INJURIES.length ? " · the next crash ends it" : ""));
}
function crash(o) {
  if (P.dead) return;
  if (tutorialCatch(o)) { return; }
  playLog.crash(o, lightCrash(o));
  P.hitBy = o.kind;
  if (CRASH_LOG) { logCrash(o); }
  if (lightCrash(o)) { ouch(o); return; }
  hideBlock(); clearPop(); markEvent("crash");
  P.dead = true; mode = "crash"; crashAt = performance.now(); rec.crashT = rec.t; slow = 1.1; $("room").hidden = true; $("event").hidden = true; shake = 0.18; sfx("crash");
  try { navigator.vibrate && navigator.vibrate(150); } catch (e) {}
  rider.visible = false;
  const at = new THREE.Vector3(P.x, P.y, -(P.s - 0.75)), f = P.v * 0.5 + 2;
  // low things you go over the top of; the back of a car, van or truck bounces you back onto the street instead of through it
  let vel = [(rand() - 0.5) * 2, 7.5, -f * 0.75];
  if (o.kind === "door") { vel = [-3.5, 6.5, -f * 0.5]; }
  else if (o.kind === "passer") { vel = [4, 7, -f * 1.2]; }
  else if (o.h > 1.2) { vel = [(rand() - 0.5) * 3, 6.5, f * 0.35]; }
  rag = makeRagdoll(at, vel);
  // the bike comes apart: the frame tumbles, both wheels roll off on their own
  const frameM = new THREE.Group(), wreck = makeBike(false);
  wreck.g.position.set(0, -0.5, 0); wreck.g.scale.setScalar(0.85); frameM.add(wreck.g);
  frameM.position.copy(at).add(new THREE.Vector3(0, 0.5, 0)); scene.add(frameM);
  fx.push({ m: frameM, v: new THREE.Vector3(vel[0] * 0.5, 3, vel[2] * 0.5), w: new THREE.Vector3(6, 9, 3), g: 0.12 });
  for (const [z, side] of [[-0.55, 1], [0.5, -1]]) {
    const w = makeWheel(mat(0x22252b), mat(0xb8bec7)).g; w.scale.setScalar(0.85);
    w.position.copy(at).add(new THREE.Vector3(0, 0.3, z)); scene.add(w);
    fx.push({ m: w, v: new THREE.Vector3(side * (1 + rand() * 2), 2.5 + rand() * 2, vel[2] * (0.6 + rand() * 0.5)), w: new THREE.Vector3(10, 0, side * 3), g: 0.33 });
  }
  const word = sprite(pick(WORDS[o.kind] || ["BONK!"]), "#ffd23f"); word.position.copy(at).add(new THREE.Vector3(0, 2.6, 0)); scene.add(word);
  fx.push({ m: word, word: true, t: 0, life: 1.0 });
}
function updateFx(dt) {
  if (rag) stepRagdoll(rag, dt);
  fx = fx.filter((f) => { if (f.life === undefined) return true; f.life -= dt; if (f.life > 0) return true; scene.remove(f.m); return false; });
  for (const f of fx) {
    if (f.word) {
      f.t += dt; const p = Math.min(1, f.t / 0.14); f.m.scale.set(3.6 * p, 1.12 * p, 1); f.m.position.y += dt * 0.6;
      if (f.follow && mode === "ride") { f.m.position.x = P.x; f.m.position.z = -(P.s + 2); }   // rides along with you instead of flying past the camera
      continue;
    }
    f.v.y -= 14 * dt; f.m.position.addScaledVector(f.v, dt); f.m.rotation.x += f.w.x * dt; f.m.rotation.y += f.w.y * dt; f.m.rotation.z += f.w.z * dt;
    if (f.m.position.y < f.g) { f.m.position.y = f.g; f.v.y = Math.abs(f.v.y) * 0.4; f.v.x *= 0.6; f.v.z *= 0.6; f.w.multiplyScalar(0.55); }
  }
}
function clearFx() { for (const f of fx) scene.remove(f.m); fx = []; clearRag(); }

const STYLE_NAMES = [[0, "A polite tip-over"], [60, "Solid faceplant"], [120, "Textbook yard sale"], [180, "Beautiful disaster"], [260, "Interpretive dance"], [340, "A masterpiece of pain"]];
function judgeCrash() {
  if (!rag) return null;
  const S = rag.st, flips = S.rot / (2 * Math.PI);
  const pts = Math.round(0.4 * (S.maxH * 60 + S.air * 120 + flips * 140 + Math.min(S.bounces, 8) * 25 + Math.min(S.slide, 20) * 6 + (rag.broken ? 150 : 0) + P.hurts.length * 100));   // a bonus, not more than a good ride
  const name = STYLE_NAMES.filter(([t]) => pts >= t).pop()[1];
  return { pts, name, flips, air: S.air, h: S.maxH };
}
