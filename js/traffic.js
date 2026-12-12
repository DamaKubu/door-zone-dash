// traffic: obstacle rows, jams, doors, people, cars from behind and oncoming, room-to-pass behaviour
"use strict";

// ---------------------------------------------------------------- patterns: one row every gap metres; never all three lanes shut
const BLOCKING = new Set(["van", "truck"]);
function weighted(list) { let t = 0; for (const [, w] of list) t += w; let r = rand() * t; for (const [k, w] of list) { r -= w; if (r <= 0) return k; } return list[0][0]; }
function spawnRow(s) {
  const easy = Math.max(0, 1 - runT / 40);   // the first 40 s are gentler
  const hinge = segs.flatMap((q) => q.hinges).find((h) => !h.used && Math.abs(h.s - s) < 5 && Math.abs(h.x - 0.85 - laneX(0, h.s)) < 1.2);
  const A = hinge && rand() < 0.6 ? "door" : weighted([["cones", 2], ["boxes", 1.5], ["bin", 1], ["coins", 2], ["empty", 1 + 3 * easy]]);
  let B = weighted([["slow", 3], ["car", 1.3], ["van", 0.8], ["truck", 0.7], ["barrier", 1], ["cones", 1], ["coins", 1.5], ["empty", 1 + 3 * easy]]);
  let C = weighted([["coins", 2], ["empty", 2.5 + 2 * easy], ["oncoming", 0.9 * (1 - easy)]]);
  if (oneWayAt(s) > 0 && C === "oncoming") { C = "coins"; }   // one-way street: nobody comes the other way
  const row = [A, B, C];
  if (row.every((k) => BLOCKING.has(k))) row[(rand() * 3) | 0] = "coins";
  row.forEach((kind, lane) => place(kind, lane, s, lane === 0 ? hinge : null));
}
function spawnJam(s) {
  // a jam in the middle lane: 3-5 stopped vehicles nose to tail, small gaps you hop; a truck only ever follows a car
  const n = 3 + ((rand() * 3) | 0); let at = s, prev = null;
  for (let k = 0; k < n; k++) {
    const truck = prev === "car" && k < n - 1 && rand() < 0.45;
    at += addJamVehicle(truck, at) + 1.6 + rand() * 1.6;
    prev = truck ? "truck" : "car";
  }
  // beside it: the door zone gets a van at the start now and then, so the roofs are the way through
  if (rand() < 0.5) place("van", 0, s + 3);
  else for (let k = 0; k < 5; k++) addCoin(0, s + 4 + k * 2.2, 0.9);
  return at;
}
function addJamVehicle(truck, at) {   // a stopped car or truck in the middle lane, coins along its roof; returns its length
  const type = pick(CAR_KINDS), len = truck ? 9 : CAR_TYPES[type].L, h = truck ? 3.4 : CAR_TYPES[type].H;
  const mesh = truck ? truckMesh() : makeVehicle(type, pick(CAR_COLOURS)); scene.add(mesh);
  if (truck) { mesh.userData.haz.forEach((l) => (l.visible = false)); }
  const o = { kind: truck ? "truck" : "car", lane: 1, s: at, len, h, mesh, speed: 0, platform: true, jam: true };
  objs.push(o);
  const per = truck ? 7 : 3;
  for (let j = 0; j < per; j++) { addCoin(1, at + 0.7 + j * ((len - 1.4) / (per - 1)), h + 0.7, 0, o); }
  return len;
}
function addCarDoor(car, side, colour, withPerson) {   // a stopped car's door: +1 the passenger side into the door zone, -1 the driver's into the centre lane
  const hingeS = car.s + car.len - 1.25, x = laneX(1, car.s + car.len / 2) + car.xOff + side * 0.93;
  const mesh = doorMesh(colour); mesh.position.set(x, 0, -hingeS); scene.add(mesh);
  const lane = side > 0 ? 0 : 2;
  objs.push({ kind: "door", lane, s: hingeS - 1.1, len: 1.1, h: 1.2, mesh, x, side, angle: 0, open: false, cracked: false, rider: withPerson ? "waiting" : null });
  for (let k = -2; k <= 2; k++) { addCoin(lane, hingeS - 0.55 + k * 1.3, 1.2 + 1.0 * Math.cos((k / 2.5) * Math.PI / 2)); }
}
function addPerson(p) {   // s, x; tx: where they walk to across the road (or null); vs: along the street; trigger: start when you're this many seconds away
  const mesh = personMesh(!!p.carrying, p.extra); scene.add(mesh);
  const o = { kind: "person", lane: laneOfX(p.x, p.s), s: p.s, len: p.extra ? 1.2 : 0.45, h: 1.75, mesh, x: p.x, tx: p.tx === undefined ? null : p.tx, vs: p.vs || 0,
    trigger: p.trigger || 0, wait: p.wait || 0, onWalk: p.onWalk || 0, dx: p.dx || 0, t: rand() * 3, passed: false, stopS: p.stopS === undefined ? null : p.stopS, dodge: 0, dodged: false };
  objs.push(o);
  updatePerson(o, 0);
  return o;
}
function updatePerson(o, dt) {
  o.t += dt;
  let vx = 0, vs = 0;
  if (o.wait > 0) { o.wait -= dt; }
  else if (o.trigger > 0 && o.s - P.s > P.v * o.trigger) { vx = 0; }   // waits until you come close: you see them standing there first
  else {
    o.trigger = 0; vs = o.vs;
    if (o.tx !== null && Math.abs(o.tx - o.x) > 0.02) {
      const dir = Math.sign(o.tx - o.x);
      vx = dir * WALK; o.x += dir * Math.min(Math.abs(o.tx - o.x), WALK * dt);
    }
    o.s += vs * dt;
    if (o.stopS !== null && (o.s - o.stopS) * Math.sign(o.vs) > 0) { o.stopS = null; o.wait = 1.5 + rand() * 3; vs = 0; o.mesh.rotation.y = -o.onWalk * Math.PI / 2; }   // a look in a shop window
  }
  if (o.onWalk === 1) {
    if (!o.dodged && P.lane === SIDEWALK && o.s > P.s && o.s - P.s < P.v * 1.1) { o.dodged = true; o.dodge = rand() < DODGE_CHANCE ? 1.1 : 0; }   // some see you coming and step aside
    o.dx += Math.max(-dt * 2, Math.min(dt * 2, o.dodge - o.dx));
    o.x = sidewalkX(o.s) + o.dx;
  }
  if (o.onWalk === -1) { o.x = -kerbLeftAt(o.s) - LEFT_WALK_IN + o.dx; }
  o.lane = laneOfX(o.x, o.s);
  const u = o.mesh.userData, walking = vx !== 0 || vs !== 0, swing = walking ? Math.sin(o.t * 9) * 0.55 : 0;
  o.mesh.position.set(o.x, o.onWalk !== 0 || o.x > kerbRightAt(o.s) ? 0.15 : 0, -(o.s + o.len / 2));
  if (walking) { o.mesh.rotation.y = Math.atan2(-vx, vs); }
  if (u.dog) { u.dog.position.y = walking ? Math.abs(Math.sin(o.t * 12)) * 0.05 : 0; }
  u.legL.rotation.x = swing; u.legR.rotation.x = -swing;
  if (!u.carrying) { u.armL.rotation.x = -swing * 0.8; u.armR.rotation.x = swing * 0.8; }
}
function addWalker(s, g, side) {   // a pedestrian on the right (1) or left (-1) sidewalk; some walk a dog or push a pram, some stop at a shop front
  const vs = (rand() < 0.55 ? -1 : 1) * (1.0 + rand() * 0.4), r = rand();
  let extra = null;
  if (r < 0.12) { extra = "dog"; }
  else if (r < 0.2) { extra = "pram"; }
  let stopS = null;
  if (rand() < 0.35) {
    for (const b of (g.d.level.scene && g.d.level.scene.buildings) || []) {
      const at = g.S + b.s0;
      if (b.side === (side > 0 ? "right" : "left") && (at - s) * Math.sign(vs) > 3 && (at - s) * Math.sign(vs) < 25) { stopS = at; break; }
    }
  }
  const x = side > 0 ? sidewalkX(s) : -kerbLeftAt(s) - LEFT_WALK_IN;
  return addPerson({ s, x, vs, onWalk: side, dx: (rand() - 0.5) * 0.6, extra, stopS });
}
function objX(o) {   // where an obstacle is across the road
  if (o.kind === "door") { return o.x + 0.55 * o.side; }
  if (o.kind === "person") { return o.x; }
  return laneX(o.lane, o.s + o.len / 2) + (o.xOff || 0);
}
function place(kind, lane, s, hinge, opts) {
  opts = opts || {};
  const v = P.v, tMeet = Math.max(0.5, (s - P.s) / v);
  if (kind === "empty") return;
  if (kind === "coins") { for (let k = 0; k < 6; k++) addCoin(lane, s + k * 2.2, 0.9); return; }
  if (kind === "door") {
    hinge.used = true;
    const mesh = doorMesh(); mesh.position.set(hinge.x, 0, -hinge.s); scene.add(mesh);
    objs.push({ kind, lane, s: hinge.s - 1.1, len: 1.1, h: 1.2, mesh, x: hinge.x, side: -1, angle: 0, open: false, cracked: false, rider: rand() < 0.4 ? "waiting" : null });   // top of the door ~1.25 m: a jump clears it
    for (let k = -2; k <= 2; k++) addCoin(lane, hinge.s - 0.55 + k * 1.3, 1.2 + 1.0 * Math.cos((k / 2.5) * Math.PI / 2));   // an arc of coins shows the way over
    return;
  }
  if (kind === "truck" && lane === P.lane && s - P.s < 90 && rand() < 0.5) { kind = "car"; }   // fewer tall trucks right in front of you
  if (kind === "truck") {   // a parked delivery truck: 3.4 m tall, too big to jump from the street: change lanes, or come in from a car roof
    const tm = Math.max(0.5, (s - P.s) / P.v);
    if (objs.some((o) => o.lane === lane && o.len > 3 && o.s + (o.speed || 0) * tm < s + 9 && o.s + (o.speed || 0) * tm + o.len > s - 9)) { for (let k = 0; k < 6; k++) addCoin(lane, s + k * 2.2, 0.9); return; }
    const len = 9, mesh = truckMesh(); scene.add(mesh);
    objs.push({ kind, lane, s: s - len / 2, len, h: 3.4, mesh, speed: 0, platform: true });   // only reachable from a car roof
    return;
  }
  if (kind === "car" || kind === "slow" || kind === "van" || kind === "oncoming") {
    const tm = Math.max(0.5, (s - P.s) / P.v);
    if (objs.some((o) => o.lane === lane && o.len > 3 && o.s + (o.speed || 0) * tm < s + 7 && o.s + (o.speed || 0) * tm + o.len > s - 7)) { for (let k = 0; k < 6; k++) addCoin(lane, s + k * 2.2, 0.9); return; }
    const van = kind === "van", type = van ? "van" : pick(kind === "oncoming" ? LOW_CAR_KINDS : CAR_KINDS), colour = pick(CAR_COLOURS);
    const len = CAR_TYPES[type].L, h = CAR_TYPES[type].H, mesh = makeVehicle(type, colour);
    // slow traffic brakes, creeps and pulls away again: its speed swings around base; you meet it about where you'd expect
    const base = kind === "slow" ? Math.min(SPEED_LIMIT, P.v * (SLOW_SHARE[0] + rand() * (SLOW_SHARE[1] - SLOW_SHARE[0]))) : 0, phase = rand() * 6.28;
    let speed = 0;
    if (kind === "slow") { speed = base * 0.8; }
    if (kind === "oncoming") { speed = -(8 + rand() * 4); }
    const s0 = s - speed * tMeet;   // where it has to start so you meet it at s
    if (kind === "slow" && objs.some((f) => f.lane === lane && !f.speed && f.s + f.len > s0 - len - 3 && f.s < s)) {   // something standing in its way before you'd meet it
      for (let k = 0; k < 6; k++) { addCoin(lane, s + k * 2.2, 0.9); }
      dropMesh(mesh); return;
    }
    if (kind === "oncoming") { mesh.rotation.y = Math.PI; }
    const o = { kind, lane, s: s0 - len / 2, len, h, mesh, speed, base, phase, platform: !van, xOff: 0 };
    if (kind === "slow" && rand() < TURN_SHARE) {
      const line = segs.find((q) => q.S + q.len > s + len);
      if (line) { o.turnAt = line.S + line.len; }
    }
    if (kind === "car") {   // double-parked: nosed in towards the kerb, hazards on, and a door may open on either side
      o.xOff = 0.3; mesh.rotation.y = -0.06; addHazards(mesh, len, 0.75, 0.75);
    }
    if (van) {   // a delivery: hazards, back doors swung open, and the driver with a parcel behind it
      addHazards(mesh, len, 0.75, 0.9);
      for (const x of [-1.1, 1.1]) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.7, 1.0), mat(colour)); d.position.set(x, 1.05, len / 2 + 0.5); mesh.add(d); }
    }
    scene.add(mesh); objs.push(o);
    if (kind === "car") {
      let side = opts.door;
      if (side === undefined) { side = rand() < 0.55 ? 1 : rand() < 0.5 ? -1 : 0; }
      if (side !== 0) { addCarDoor(o, side, colour, opts.person !== undefined ? opts.person : rand() < 0.7); }
    }
    if (van && (opts.person !== undefined ? opts.person : rand() < 0.6)) {
      addPerson({ s: o.s - 1.2, x: laneX(1, o.s) + 0.4, tx: sidewalkX(o.s - 1.2), vs: 0, trigger: 2.0, carrying: true });
    }
    if (!van && kind !== "car" && rand() < 0.5) { for (let k = 0; k < 4; k++) { addCoin(lane, s0 - len / 2 + 0.6 + k * 1.1, h + 0.7, speed, o); } }   // coins on the roof
    return;
  }
  const w = kind === "barrier" ? 1.9 : kind === "cones" ? 1.5 : kind === "boxes" ? 1.0 : 0.7;
  const mesh = kind === "cones" ? coneRow(w) : kind === "boxes" ? boxes(w) : kind === "bin" ? bin() : barrier(w);
  scene.add(mesh);
  const h = { cones: 0.62, boxes: 0.42, bin: 1.05, barrier: 0.95 }[kind];
  objs.push({ kind, lane, s, len: kind === "barrier" ? 0.3 : 0.6, h, mesh });
  for (let k = -2; k <= 2; k++) addCoin(lane, s + 0.3 + k * 1.3, 0.9 + 1.1 * Math.cos((k / 2.5) * Math.PI / 2));   // an arc of coins over it
}
function addCoin(lane, s, y, speed, car) {
  coins.push({ lane, s, y, x: laneX(lane, s), turn: 0, speed: speed || 0, car: car || null });
}

function idmAccel(v, v0, gap, dv, a) {   // the intelligent driver model: free-road pull towards v0 at up to a, braking for a gap that is too short
  const free = 1 - Math.pow(v / Math.max(0.1, v0), 4);
  if (gap === null) { return a * free; }
  const want = IDM_S0 + Math.max(0, v * IDM_T + v * dv / (2 * Math.sqrt(a * IDM_B)));
  return Math.max(-9, a * (free - Math.pow(want / Math.max(0.1, gap), 2)));
}
function signalRed(k) { return (runT + k * SIGNAL_OFFSET) % SIGNAL_CYCLE < SIGNAL_RED; }
function stopLineAhead(front) {   // the next block end ahead of a car going your way: { at, k }; null if none near
  for (const q of segs) {
    const end = q.S + q.len;
    if (end >= front - 0.5 && end - front < SIGNAL_LOOK) { return { at: end, k: q.k }; }
  }
  return null;
}
function stopLineOncoming(front) {   // the next block start ahead of an oncoming car (it drives towards lower s)
  for (const q of segs) {
    if (q.S <= front + 0.5 && front - q.S < SIGNAL_LOOK && q.k > 0) { return { at: q.S, k: q.k - 1 }; }
  }
  return null;
}
function driveSlow(o, dt) {   // a middle-lane car: follows what's ahead, stops at a red signal, may indicate and turn right
  const front = o.s + o.len;
  let gap = null, dv = 0;
  for (const f of objs) {
    if (f !== o && !f.dead && f.lane === o.lane && f.s > o.s && TRAFFIC.has(f.kind)) {   // other traffic; cones and barriers it only stops at when it gets there
      const g = f.s - front;
      if (g < IDM_LOOK && (gap === null || g < gap)) { gap = g; dv = o.speed - (f.speed || 0); }
    }
  }
  const line = stopLineAhead(front);
  if (line && signalRed(line.k) && !o.turning) {
    const g = line.at - front - 0.5, canStop = o.speed * o.speed / (2 * IDM_B) < g + 1;
    if (canStop && (gap === null || g < gap)) { gap = Math.max(0.01, g); dv = o.speed; }
  }
  o.speed = Math.max(0, o.speed + idmAccel(o.speed, o.base, gap, dv, IDM_A) * dt);
  setBrake(o.mesh, o.speed < 0.3 || o.speed < (o.lastSpeed || 0) - 0.004); o.lastSpeed = o.speed;
  if (o.turnAt !== undefined) { indicate(o, front, dt); }
}
function indicate(o, front, dt) {   // indicator on for the last 40 m, then a wide right turn into the cross street
  const ind = o.mesh.userData.ind;
  if (!o.turning) {
    ind.visible = o.turnAt - front < INDICATE_AT && Math.floor(runT * 3) % 2 === 0;
    if (front > o.turnAt + 4) { o.turning = true; o.turnT = 0; o.lane = 99; }
    return;
  }
  ind.visible = Math.floor(runT * 3) % 2 === 0;
  o.turnT += dt;
  if (o.turnT > TURN_TIME) { o.turned = true; }
}
function driveOncoming(o, dt) {   // an oncoming car: follows the one ahead of it, stops at its signal, a bus at its stop
  let gap = null, dv = 0;
  for (const f of scenery) {
    if (f !== o && f.s < o.s && o.s - (f.s + f.len) < IDM_LOOK) {
      const g = o.s - (f.s + f.len);
      if (gap === null || g < gap) { gap = g; dv = o.v - f.v; }
    }
  }
  const line = stopLineOncoming(o.s);
  if (line && signalRed(line.k)) {
    const g = o.s - line.at - 0.5, canStop = o.v * o.v / (2 * IDM_B) < g + 1;
    if (canStop && (gap === null || g < gap)) { gap = Math.max(0.01, g); dv = o.v; }
  }
  if (o.stopAt !== undefined && o.dwell < BUS_DWELL) {
    const g = o.s - o.stopAt + IDM_S0;   // so it comes to rest at the stop itself
    if (g < IDM_S0 + 1 && o.v < 0.3) { o.dwell += dt; setBrake(o.mesh, true); }
    if (gap === null || g < gap) { gap = Math.max(0.01, g); dv = o.v; }
  }
  o.v = Math.max(0, o.v + idmAccel(o.v, o.v0, gap, dv, IDM_A) * dt);
}
function spawnOncoming() {   // a platoon of 2-5 cars a couple of seconds apart, then a gap
  const n = ONCOMING_PLATOON[0] + Math.floor(rand() * (ONCOMING_PLATOON[1] - ONCOMING_PLATOON[0] + 1));
  const v0 = ONCOMING_V[0] + rand() * (ONCOMING_V[1] - ONCOMING_V[0]);
  let s = P.s + 170, t = 0;
  for (let k = 0; k < n; k++) {
    const bus = rand() < 0.08, mesh = makeVehicle(bus ? "bus" : pick(CAR_KINDS), pick(CAR_COLOURS)), len = bus ? 12 : 4.5;
    mesh.rotation.y = Math.PI; mesh.userData.oncoming = true; scene.add(mesh);
    const o = { s, v: v0, v0, mesh, len };
    if (bus) { o.stopAt = P.s + BUS_STOP_AHEAD[0] + rand() * (BUS_STOP_AHEAD[1] - BUS_STOP_AHEAD[0]); o.dwell = 0; }
    scenery.push(o);
    const h = ONCOMING_HEADWAY[0] + rand() * (ONCOMING_HEADWAY[1] - ONCOMING_HEADWAY[0]);
    s += len + v0 * h; t += h;
  }
  return t + ONCOMING_GAP[0] + rand() * (ONCOMING_GAP[1] - ONCOMING_GAP[0]);
}
function holdBack(c, dt) {   // a car closing in from behind reads the street: passes, tailgates, waits or squeezes past
  const gap = P.s - 1.2 - c.s;
  if (gap > HOLD_GAP + 4) { c.hold = 0; c.pressure = 0; }   // dropped back: it catches up again first
  if (c.passing || gap < 0 || gap > HOLD_GAP + 4 || practiceName) { return; }
  const cls = roomAhead(P.s);
  if (c.redHold > HELD_MIN && cls !== 2) { heldLane(c); }
  if (cls === 0) { c.passing = true; c.wide = P.lane === 2; c.hold = 0; return; }
  if (P.lane === -1 || (cls === 1 && P.lane === 0)) {   // a legal pass, with you in the door zone
    c.passing = true; c.zonePass = c.hold > 0; c.hold = 0;
    if (cls === 1) { P.hotBlock = blockAt(P.s) ? blockAt(P.s).k : -1; }
    return;
  }
  if (gap > HOLD_GAP + 0.5) { return; }
  c.hold = (c.hold || 0) + dt; c.v = Math.min(c.v, P.v);
  if (cls === 2 && P.lane === 2) { c.redHold = (c.redHold || 0) + dt; c.pressure = Math.min(1, c.redHold / 6); return; }   // it waits
  const limit = cls === 2 ? PRESSURE_RED : PRESSURE_AMBER;
  c.pressure = Math.min(1, c.hold / limit);
  if (!c.honked && c.pressure > 0.5) { c.honked = true; sfx("honk"); }
  if (c.pressure >= 1) { c.passing = true; c.close = true; c.hold = 0; c.pressure = 0; }   // goes anyway
}
function roomAhead(s) {   // a driver judges the whole stretch the overtake needs: the tightest class in the next PASS_LOOK metres
  let worst = 0;
  for (let d = 0; d <= PASS_LOOK; d += 2) {
    const h = passAt(s + d);
    if (h && h.cls > worst) { worst = h.cls; }
  }
  return worst;
}
function heldLane(c) {   // it waited behind you on red and the street has widened: the lane was yours
  const pts = (HELD_BASE + Math.round(c.redHold)) * P.sense;
  P.coins += pts; popText(`HELD YOUR LANE  +${pts}`, 1400); senseUp(); markEvent("held");
  c.redHold = 0;
}
function senseUp() { P.sense = Math.min(SENSE_MAX, P.sense + 1); }
function closePass(c) {   // overtaken with no room: it sweeps past beside you; on the centre line it clips you
  c.closeDone = true; markEvent("close");
  const gap = passGap(c);
  shake = Math.max(shake, 0.25); sfx("honk"); P.sense = 1;
  if (P.lane === 2 && !P.air && P.onCar === null && P.hurtT <= 0 && !P.dead) { crash({ kind: "squeeze", lane: 2, s: c.s - 4.5, len: 4.5 }); return; }
  popText(`CLOSE PASS  ${Math.max(0, gap).toFixed(1)} m`, 1400);
}
function passerX(c) {   // over the centre line a little; close passes hug you, wide ones swing into the other lane
  const lane = laneX(2, c.s) + SURF_X;
  if (c.close && !c.closeDone && P.lane !== 2 && Math.abs(c.s - P.s) < 12) { return Math.min(lane, P.x - CLOSE_PASS_X); }
  if (c.close && !c.closeDone) { return lane; }
  if (c.wide && !P.air && P.onCar === null) { return lane - WIDE_PASS_X; }   // jump and it comes straight on: you can still surf it
  return lane;
}
function zoneDoors(dt) {   // ride the door zone and doors open ahead of you: more on narrow streets, after a car pushed you in, the longer you stay
  if (P.lane !== 0 || P.air || practiceName || tutorialQuiet()) { P.zoneT = 0; return; }
  P.zoneT += dt; P.doorCheck = (P.doorCheck || 0) + dt;
  if (P.doorCheck < DOOR_ZONE_CHECK) { return; }
  P.doorCheck = 0;
  const here = passAt(P.s), b = blockAt(P.s);
  if (!here) { return; }
  const hot = b && b.k === P.hotBlock ? DOOR_HOT : 1, chance = DOOR_ZONE_RATE[here.cls] * Math.min(3, 1 + P.zoneT / 2) * hot;
  if (rand() > chance) { return; }
  const near = Math.max(DOOR_AHEAD[0] + P.v * 0.5, P.v * DOOR_CRACK), far = near + DOOR_AHEAD[1] - DOOR_AHEAD[0];   // far enough that it cracks open before it swings
  if (objs.some((o) => o.kind === "door" && o.s > P.s && o.s < P.s + far + 10)) { return; }
  const h = segs.flatMap((q) => q.hinges).find((x) => !x.used && x.s > P.s + near && x.s < P.s + far && Math.abs(x.x - 0.85 - laneX(0, x.s)) < 1.2);
  if (h) { place("door", 0, h.s, h); }
}
function trackPasses(dt) {   // after a safe pass with you in the door zone: back out quickly for a bonus
  for (const c of passers) {
    if (c.zonePass && c.s > P.s + 3) { c.zonePass = false; P.inOutT = IN_AND_OUT_TIME; }
    if (c.close && !c.closeDone && c.s > P.s - 1.2 && c.s - 4.5 < P.s + 0.5) { closePass(c); }
  }
  if (P.inOutT > 0) {
    if (P.lane >= 1) { P.inOutT = 0; const pts = IN_AND_OUT_BONUS * P.sense; P.coins += pts; popText(`IN AND OUT  +${pts}`, 1200); senseUp(); playLog.event("in-out"); }
    else { P.inOutT = Math.max(0, P.inOutT - dt); }
  }
}

function updateDoor(o, dt) {   // a door cracks open first (the amber edge blinks), then swings wide; sometimes someone steps out
  const ahead = o.s - P.s;
  if (!o.cracked && ahead < P.v * DOOR_CRACK) { o.cracked = true; }
  if (!o.open && ahead < P.v * DOOR_SWING) { o.open = true; sfx("door"); }
  const want = o.open ? 1.15 : o.cracked ? 0.2 : 0;
  o.angle = Math.min(want, o.angle + dt * 4.5);
  o.mesh.rotation.y = o.side * o.angle;
  o.mesh.userData.edge.visible = o.open || !o.cracked || Math.floor(runT * 6) % 2 === 0;
  if (o.rider === "waiting" && o.open && o.angle > 0.9) {
    o.rider = "out";
    const s = o.s + 0.35, x = o.x + o.side * 0.45;
    if (o.side > 0) { addPerson({ s, x, tx: sidewalkX(s), wait: 0.2 }); }   // passenger: out into the door zone and across to the sidewalk
    else if (o.lane === 2) { addPerson({ s, x, tx: x - 0.3, vs: 1.0, wait: 0.2 }); }   // driver of a double-parked car: out and along to the front
    else { addPerson({ s, x, tx: x - 0.3, wait: 0.2 }); }   // driver of a parked car: steps out beside the door
  }
}
