// models: low-poly meshes (materials and baking, bike, rider, cones and bins, coins, vehicles, doors, people)
"use strict";

const mat = (c, e) => new THREE.MeshLambertMaterial({ color: c, emissive: e || 0x000000 });
const BAKE_LIT = new THREE.MeshLambertMaterial({ vertexColors: true }), BAKE_GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
const _bm = new THREE.Matrix4(), _bc = new THREE.Color();
function bake(g, own) {   // merge a model's still parts into one lit mesh and one self-lit mesh: a couple of draw calls instead of dozens.
  // parts marked keep (wheels, limbs, blinking lights) stay as they are; parts in the material own (brake lights) become one mesh that keeps it
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), lit = [], glowing = [], mine = [], gone = [];
  collectParts(g, inv, { lit, glowing, mine, own }, gone);
  for (const m of gone) { m.parent.remove(m); }
  if (lit.length) { g.add(new THREE.Mesh(mergeParts(lit), BAKE_LIT)); }
  if (glowing.length) { g.add(new THREE.Mesh(mergeParts(glowing), BAKE_GLOW)); }
  if (mine.length) { g.add(new THREE.Mesh(mergeParts(mine), own)); }
  return g;
}
function collectParts(node, inv, into, gone) {
  for (const m of node.children) {
    if (m.userData.keep) { continue; }
    if (m.isMesh && m.material.isMeshLambertMaterial) {
      const e = m.material.emissive, self = e.r + e.g + e.b > 0.05;
      const colour = self ? m.material.color.clone().multiplyScalar(0.55).add(e) : m.material.color.clone();
      const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(_bm.multiplyMatrices(inv, m.matrixWorld));
      if (m.material === into.own) { into.mine.push({ geo, colour }); }
      else if (self) { into.glowing.push({ geo, colour }); }
      else { into.lit.push({ geo, colour }); }
      gone.push(m);
    }
    collectParts(m, inv, into, gone);
  }
}
function mergeParts(list) {
  let n = 0;
  for (const it of list) { n += it.geo.attributes.position.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let k = 0;
  for (const it of list) {
    const a = it.geo.attributes.position, b = it.geo.attributes.normal, c = _bc.copy(it.colour);
    c.r = Math.min(1, c.r); c.g = Math.min(1, c.g); c.b = Math.min(1, c.b);
    for (let i = 0; i < a.count; i++, k++) {
      pos[k * 3] = a.getX(i); pos[k * 3 + 1] = a.getY(i); pos[k * 3 + 2] = a.getZ(i);
      nor[k * 3] = b.getX(i); nor[k * 3 + 1] = b.getY(i); nor[k * 3 + 2] = b.getZ(i);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    it.geo.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}
const glow = (c, k) => mat(c, new THREE.Color(c).multiplyScalar(k || 0.45));   // obstacles light themselves a little: easy to spot

// ---------------------------------------------------------------- models
// the bike, side view in y (up) and z (forward is -z), in metres before the rider's 0.85 scale
const BIKE = { r: 0.34, front: -0.56, rear: 0.5, bb: [0.3, 0.06], seat: [0.98, 0.22], headTop: [0.95, -0.42], headBottom: [0.74, -0.47], bar: [1.06, -0.5], crank: 0.17 };
const LEG_UPPER = 0.47, LEG_LOWER = 0.47, HIP = [1.04, 0.2], SHOULDER = [1.45, -0.1], HAND = [1.07, -0.5];
const CAST_FOOT = [0.62, -0.44];   // a leg in a cast sticks out forward, off the pedal
const _ta = new THREE.Vector3(), _tb = new THREE.Vector3(), _tu = new THREE.Vector3(0, 1, 0);
function v3(x, yz) { return new THREE.Vector3(x, yz[0], yz[1]); }
function tube(a, b, radius, material) {   // a round rod from a to b
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 7), material);
  setTube(m, a, b);
  return m;
}
function setTube(m, a, b) {
  _ta.subVectors(b, a);
  const len = Math.max(0.001, _ta.length());
  m.position.copy(a).addScaledVector(_ta, 0.5);
  m.scale.set(1, len, 1);
  m.quaternion.setFromUnitVectors(_tu, _ta.multiplyScalar(1 / len));
}
function makeWheel(tyre, rim) {   // the outer group sits in the bike's plane; spin turns the inner one
  const g = new THREE.Group(), spin = new THREE.Group();
  const t = new THREE.Mesh(new THREE.TorusGeometry(BIKE.r, 0.035, 6, 22), tyre); t.rotation.y = Math.PI / 2; spin.add(t);
  for (let k = 0; k < 3; k++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.012, BIKE.r * 2 - 0.04, 0.012), rim); spoke.rotation.x = (k * Math.PI) / 3; spin.add(spoke);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 10), rim); hub.rotation.z = Math.PI / 2; spin.add(hub);
  g.add(spin);
  return { g, spin };
}
function makeBike(withWheels) {   // diamond frame, fork, bars, saddle, cranks; withWheels false for the crash, where the wheels fly off on their own
  const g = new THREE.Group(), frame = mat(0xff6a2b), dark = mat(0x22252b), steel = mat(0xb8bec7);
  const bb = v3(0, BIKE.bb), seat = v3(0, BIKE.seat), ht = v3(0, BIKE.headTop), hb = v3(0, BIKE.headBottom);
  const rearAxle = new THREE.Vector3(0, BIKE.r, BIKE.rear), frontAxle = new THREE.Vector3(0, BIKE.r, BIKE.front);
  g.add(tube(bb, seat, 0.025, frame), tube(seat, ht, 0.025, frame), tube(bb, hb, 0.03, frame), tube(hb, ht, 0.032, frame));
  for (const x of [-0.06, 0.06]) {
    g.add(tube(bb, new THREE.Vector3(x, BIKE.r, BIKE.rear), 0.016, frame), tube(seat, new THREE.Vector3(x, BIKE.r, BIKE.rear), 0.016, frame));
    g.add(tube(new THREE.Vector3(x * 0.6, hb.y, hb.z), new THREE.Vector3(x, BIKE.r, BIKE.front), 0.018, frame));   // fork
  }
  const barC = v3(0, BIKE.bar);
  g.add(tube(ht, barC, 0.02, dark), tube(new THREE.Vector3(-0.27, barC.y, barC.z), new THREE.Vector3(0.27, barC.y, barC.z), 0.018, dark));
  for (const x of [-0.25, 0.25]) { g.add(tube(new THREE.Vector3(x, barC.y, barC.z), new THREE.Vector3(x, barC.y, barC.z + 0.001), 0.03, dark)); }
  const grips = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.045, 0.045), dark); grips.position.copy(barC); g.add(grips);
  g.add(tube(seat, new THREE.Vector3(0, seat.y + 0.07, seat.z + 0.02), 0.016, steel));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.28), dark); saddle.position.set(0, seat.y + 0.09, seat.z - 0.02); g.add(saddle);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 14), steel); ring.rotation.z = Math.PI / 2; ring.position.copy(bb).setX(0.05); g.add(ring);
  const arms = [tube(bb, bb, 0.014, steel), tube(bb, bb, 0.014, steel)], pedals = [];
  for (let k = 0; k < 2; k++) { const pd = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.07), dark); g.add(arms[k], pd); pedals.push(pd); }
  const wheels = [];
  if (withWheels) {
    for (const axle of [frontAxle, rearAxle]) { const w = makeWheel(dark, steel); w.g.position.copy(axle); g.add(w.g); wheels.push(w.spin); }
  }
  const crank = { arms, pedals, feet: [new THREE.Vector3(), new THREE.Vector3()] };
  turnCranks(crank, 0);
  return { g, wheels, crank };
}
function turnCranks(c, angle) {   // pedals stay level as the cranks go round; feet[0] is the right pedal, feet[1] the left
  for (let k = 0; k < 2; k++) {
    const a = angle + k * Math.PI, side = k === 0 ? 0.13 : -0.13;
    const foot = c.feet[k].set(side, BIKE.bb[0] + Math.sin(a) * BIKE.crank, BIKE.bb[1] + Math.cos(a) * BIKE.crank);
    setTube(c.arms[k], _tb.set(side * 0.6, BIKE.bb[0], BIKE.bb[1]), foot);
    c.pedals[k].position.copy(foot);
  }
}
function makeRider() {
  const g = new THREE.Group(), skin = mat(0xd9a77f), jacket = mat(0x3fa9f5), pants = mat(0x1d2533), shoe = mat(0x2b2f36), white = mat(0xf4f4f4);
  const bike = makeBike(true); g.add(bike.g);
  const hipC = v3(0, HIP), shoulderC = v3(0, SHOULDER);
  const torso = tube(hipC, shoulderC, 1, jacket); torso.geometry = new THREE.BoxGeometry(0.38, 1, 0.24); g.add(torso);
  const lean = new THREE.Group(); lean.position.copy(hipC); lean.quaternion.copy(torso.quaternion); g.add(lean);
  const len = hipC.distanceTo(shoulderC);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.4, 0.18), mat(0xffd23f)); pack.position.set(0, len * 0.6, 0.2); lean.add(pack);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), skin); head.position.set(0, 1.66, -0.22); g.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), white); helmet.position.set(0, 1.69, -0.22); g.add(helmet);
  const armL = [tube(v3(-0.2, SHOULDER), v3(-0.25, HAND), 0.05, jacket)], armR = [tube(v3(0.2, SHOULDER), v3(0.25, HAND), 0.05, jacket)];
  for (const [arm, x] of [[armL, -0.25], [armR, 0.25]]) {
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skin); hand.position.copy(v3(x, HAND)); arm.push(hand);
    for (const m of arm) { g.add(m); }
  }
  const legs = [];
  for (const x of [0.11, -0.11]) {   // right, left
    const thigh = tube(hipC, hipC, 0.065, pants), shin = tube(hipC, hipC, 0.055, pants), foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.2), shoe);
    g.add(thigh, shin, foot);
    legs.push({ x, thigh, shin, foot, hip: new THREE.Vector3(x, HIP[0], HIP[1]), knee: new THREE.Vector3() });
  }
  const sling = new THREE.Group();
  sling.add(tube(v3(0.2, SHOULDER), new THREE.Vector3(0.16, 1.2, -0.2), 0.05, jacket), tube(new THREE.Vector3(0.16, 1.2, -0.2), new THREE.Vector3(-0.08, 1.28, -0.24), 0.045, skin));
  sling.add(tube(new THREE.Vector3(0.12, 1.5, -0.08), new THREE.Vector3(-0.02, 1.22, -0.28), 0.03, white), tube(new THREE.Vector3(-0.14, 1.5, -0.06), new THREE.Vector3(0.14, 1.18, -0.26), 0.03, white));
  g.add(sling);
  const cast = tube(hipC, hipC, 0.075, white); g.add(cast);
  const bandage = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.04, 6, 16), mat(0xff8fa3)); bandage.rotation.x = Math.PI / 2; bandage.position.set(0, 1.64, -0.22); g.add(bandage);
  sling.visible = false; cast.visible = false; bandage.visible = false;
  g.scale.setScalar(0.85);
  g.userData = { wheels: bike.wheels, crank: bike.crank, legs, armR, arm: sling, leg: cast, head: bandage, body: [torso, pack, head, helmet, armL[0]] };
  poseLegs(g.userData, 0, false);
  return g;
}
function poseLegs(u, angle, castLeg) {   // cranks round, feet on the pedals, knees found from the leg lengths (forward and up)
  turnCranks(u.crank, angle);
  for (let k = 0; k < 2; k++) {
    const L = u.legs[k], footAt = k === 0 && castLeg ? _tb.set(L.x, CAST_FOOT[0], CAST_FOOT[1]) : u.crank.feet[k];
    const dy = footAt.y - L.hip.y, dz = footAt.z - L.hip.z, d = Math.min(LEG_UPPER + LEG_LOWER - 0.002, Math.hypot(dy, dz));
    const half = d / 2, up = Math.sqrt(Math.max(0, LEG_UPPER * LEG_UPPER - half * half)), ny = dy / Math.max(d, 0.001), nz = dz / Math.max(d, 0.001);
    let py = nz, pz = -ny;
    if (pz > 0) { py = -py; pz = -pz; }   // knees bend forward
    const fy = L.hip.y + ny * d, fz = L.hip.z + nz * d;
    L.knee.set(L.x, L.hip.y + ny * half + py * up, L.hip.z + nz * half + pz * up);
    setTube(L.thigh, L.hip, L.knee);
    setTube(L.shin, L.knee, _ta.set(L.x, fy, fz).clone());
    L.foot.position.set(L.x, fy - 0.02, fz - 0.03);
    if (k === 0) { setTube(u.leg, L.knee, _ta.set(L.x, fy, fz).clone()); }
  }
}
const rider = makeRider(); scene.add(rider);
const CAR_COLOURS = [0xd8dde3, 0x2b2f36, 0x8b1d22, 0x2f4f7a, 0x6d7478, 0xeae4d6, 0x1f3a2f, 0xc94f2b];
const pick = (a) => a[(rand() * a.length) | 0];
function coneRow(w) {   // traffic cones with a reflective collar on a square foot
  const g = new THREE.Group(), n = Math.max(2, Math.round(w / 0.5)), orange = glow(0xff6a00, 0.55), white = glow(0xffffff, 0.5), base = glow(0xc24e00, 0.4);
  for (let k = 0; k < n; k++) {
    const x = -w / 2 + (k + 0.5) * (w / n);
    const cone = new THREE.Mesh(CONE_GEO, orange); cone.position.set(x, 0.35, 0); g.add(cone);
    const band = new THREE.Mesh(BAND_GEO, white); band.position.set(x, 0.4, 0); g.add(band);
    part(g, base, 0.4, 0.05, 0.4, x, 0.025, 0);
  }
  return bake(g);
}
function boxes(w) {   // a stack of cardboard boxes, taped
  const g = new THREE.Group(), card = glow(0xd99a52, 0.4), tape = glow(0xb07a3a, 0.35);
  for (let k = 0; k < 2; k++) {
    const b = new THREE.Group(); b.position.set(-w / 4 + k * w / 2, 0, 0); b.rotation.y = (k - 0.5) * 0.3; g.add(b);
    const h = 0.44 - k * 0.1;
    part(b, card, w * 0.46, h, 0.55, 0, h / 2, 0); part(b, tape, w * 0.46 + 0.01, 0.012, 0.1, 0, h + 0.002, 0);
    part(b, card, w * 0.3, 0.3, 0.4, 0.05, h + 0.15, 0);
  }
  return bake(g);
}
function bin() {   // a wheelie bin: body, lid, handle, wheels
  const g = new THREE.Group(), colour = pick([0x3fae4f, 0x3a6fd8, 0x7a8590]);
  part(g, glow(colour, 0.4), 0.66, 0.9, 0.7, 0, 0.5, 0);
  part(g, glow(colour, 0.25), 0.74, 0.08, 0.78, 0, 0.99, 0.02);
  part(g, glow(0xffd23f, 0.7), 0.68, 0.1, 0.72, 0, 0.75, 0);
  part(g, TRIM, 0.6, 0.05, 0.05, 0, 0.98, 0.4);
  for (const x of [-0.3, 0.3]) { const w = new THREE.Mesh(UNIT_CYL, TYRE); w.scale.set(0.09, 0.06, 0.09); w.rotation.z = Math.PI / 2; w.position.set(x, 0.09, 0.32); g.add(w); }
  return bake(g);
}
function barrier(w) {   // a road barrier: striped board on two A-frame legs, a warning lamp on top
  const g = new THREE.Group();
  part(g, glow(0xf2f2f2, 0.5), w, 0.3, 0.08, 0, 0.8, 0);
  for (let k = 0; k < 4; k++) { part(g, glow(0xff4a2b, 0.6), w / 8, 0.31, 0.09, -w / 2 + (k * 2 + 0.5) * w / 8, 0.8, 0.005); }
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) {
    for (const z of [-0.2, 0.2]) { const leg = part(g, mat(0x444444), 0.07, 0.95, 0.07, x, 0.45, z); leg.rotation.x = z > 0 ? -0.35 : 0.35; }
    part(g, glow(0xffb020, 1.0), 0.14, 0.14, 0.1, x, 1.03, 0);
  }
  return bake(g);
}
const CONE_GEO = new THREE.ConeGeometry(0.17, 0.62, 12), BAND_GEO = new THREE.CylinderGeometry(0.095, 0.115, 0.09, 12);
const coinGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.07, 18), coinMat = new THREE.MeshLambertMaterial({ color: 0xffc928, emissive: 0x7a4a00 });
const COIN_MAX = 400, coinDraw = new THREE.InstancedMesh(coinGeo, coinMat, COIN_MAX), _coinQ = new THREE.Quaternion(), _coinE = new THREE.Euler(), _coinP = new THREE.Vector3(), _coinS = new THREE.Vector3(1, 1, 1);
coinDraw.frustumCulled = false; coinDraw.count = 0; scene.add(coinDraw);
function drawCoins() {   // every coin in one draw call
  let n = 0;
  for (const c of coins) {
    if (c.got || n >= COIN_MAX) { continue; }
    _coinE.set(Math.PI / 2, 0, c.turn); _coinQ.setFromEuler(_coinE); _coinP.set(c.x, c.y, -c.s);
    coinDraw.setMatrixAt(n, _bm.compose(_coinP, _coinQ, _coinS)); n++;
  }
  coinDraw.count = n; coinDraw.instanceMatrix.needsUpdate = true;
}
const TRUCK_LIVERY = [[0xf2f2ee, 0xff6a2b], [0xe9e2c8, 0x2f4f7a], [0xd9dee4, 0x3fae4f], [0xf2f2ee, 0xc0392b]];
function truckMesh() {   // box truck: cab at the front (away from you), a tall box with a livery band and panel lines, roll-up door at the back
  const g = new THREE.Group(), [boxC, band] = pick(TRUCK_LIVERY), boxM = pmat(boxC), bandM = pmat(band), cabM = pmat(pick([0xc0392b, 0x2f4f7a, 0xf2f2ee, 0x1f3a2f]));
  const L = 9, W = 2.45, front = -L / 2, cabEnd = front + 2.3, floor = 1.0;
  part(g, TRIM, W - 0.3, 0.35, L - 0.4, 0, 0.75, 0);   // chassis
  part(g, cabM, W - 0.15, 1.35, 2.1, 0, 1.2, front + 1.05);   // cab
  part(g, cabM, W - 0.25, 0.6, 1.5, 0, 2.15, front + 1.3);
  part(g, GLASS, W - 0.45, 0.55, 0.05, 0, 2.15, front - 0.02);   // windscreen and side windows
  part(g, GLASS, W - 0.13, 0.45, 0.9, 0, 2.15, front + 0.75);
  part(g, TRIM, W - 0.1, 0.3, 0.15, 0, 0.55, front - 0.05);   // bumper and grille
  part(g, TRIM, W - 0.9, 0.4, 0.05, 0, 1.05, front - 0.02);
  part(g, boxM, W, 3.4 - floor, L - (cabEnd - front) - 0.05, 0, (3.4 + floor) / 2, (cabEnd + L / 2) / 2 + 0.02);   // the box
  part(g, bandM, W + 0.02, 0.45, L - (cabEnd - front) - 0.1, 0, 2.2, (cabEnd + L / 2) / 2 + 0.02);
  for (let z = cabEnd + 1.3; z < L / 2 - 0.5; z += 1.3) {
    for (const x of [-W / 2 - 0.006, W / 2 + 0.006]) { part(g, TRIM, 0.012, 2.2, 0.05, x, 2.2, z); }   // panel lines
  }
  part(g, pmat(0xcfd3d8), W - 0.2, 2.2, 0.05, 0, 2.2, L / 2 + 0.03);   // roll-up door at the back
  for (let y = 1.4; y < 3.2; y += 0.35) { part(g, TRIM, W - 0.22, 0.02, 0.055, 0, y, L / 2 + 0.04); }
  part(g, TRIM, W, 0.15, 0.2, 0, 0.95, L / 2 + 0.05);   // rear bumper
  for (const x of [-W / 2 + 0.25, W / 2 - 0.25]) {
    part(g, LAMP, 0.3, 0.15, 0.05, x, 1.0, front - 0.06);
    part(g, mat(0x8a0d10, 0x330000), 0.2, 0.3, 0.05, x, 1.2, L / 2 + 0.08);
  }
  const wheels = [];
  for (const z of [front + 1.2, L / 2 - 2.6, L / 2 - 1.5]) {
    for (const x of [-W / 2 + 0.18, W / 2 - 0.18]) { wheels.push(carWheel(g, 0.5, x, z)); }
  }
  const haz = [];
  for (const x of [-0.95, 0.95]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.15, 0.05), mat(0xffa000, 0xffa000)); l.position.set(x, 1.45, L / 2 + 0.09); l.userData.keep = true; g.add(l); haz.push(l); }   // flashers on the back of the box
  g.userData.haz = haz; g.userData.wheels = wheels; g.userData.wheelR = 0.5;
  return bake(g);
}
// vehicles: front towards -z (the way traffic goes), rear towards you; boxes for the body, dark glass cabin, roof in body colour,
// wheels that turn in their own plane, headlights, and tail lights that brighten when braking. Geometry is shared, scaled per part
const CAR_TYPES = {   // length, width, roof height, top of the lower body, cabin from / to (fraction of length from the front), wheel radius
  sedan: { L: 4.5, W: 1.85, H: 1.45, body: 0.92, c0: 0.3, c1: 0.76, r: 0.33 },
  hatch: { L: 4.0, W: 1.8, H: 1.5, body: 0.92, c0: 0.32, c1: 0.97, r: 0.32 },
  taxi: { L: 4.6, W: 1.85, H: 1.48, body: 0.92, c0: 0.3, c1: 0.76, r: 0.33 },
  suv: { L: 4.7, W: 1.95, H: 1.75, body: 1.05, c0: 0.28, c1: 0.97, r: 0.38 },
  pickup: { L: 5.3, W: 1.95, H: 1.8, body: 1.05, c0: 0.27, c1: 0.55, r: 0.39 },
  van: { L: 6.6, W: 2.1, H: 2.6, body: 1.0, c0: 0.16, c1: 1.0, r: 0.36 },
  bus: { L: 12, W: 2.6, H: 3.1, body: 1.0, c0: 0.02, c1: 1.0, r: 0.5 },
};
const CAR_KINDS = ["sedan", "sedan", "hatch", "hatch", "suv", "taxi", "pickup"], LOW_CAR_KINDS = ["sedan", "hatch", "taxi"];
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1), UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 14);
const INDICATOR = mat(0xffa000, 0xffa000), GLASS = mat(0x1b2633), TRIM = mat(0x23262b), TYRE = mat(0x141517), HUB = mat(0xb8bec7), LAMP = mat(0xfff1c8, 0xfff1c8), BUS_RED = mat(0xc0392b);
function part(g, material, w, h, l, x, y, z) {
  const m = new THREE.Mesh(UNIT_BOX, material); m.scale.set(w, h, l); m.position.set(x, y, z); g.add(m);
  return m;
}
function carWheel(g, r, x, z) {
  const at = new THREE.Group(), spin = new THREE.Group();
  const tyre = new THREE.Mesh(UNIT_CYL, TYRE); tyre.scale.set(r, 0.24, r); tyre.rotation.z = Math.PI / 2; spin.add(tyre);
  part(spin, HUB, 0.26, r * 1.1, 0.12, 0, 0, 0);   // a bright bar across the hub shows it turning
  at.position.set(x, r, z); at.add(spin); g.add(at); at.userData.keep = true;
  bake(spin);
  return spin;
}
function makeVehicle(type, colour) {
  const t = CAR_TYPES[type], g = new THREE.Group(), L = t.L, W = t.W, body = pmat(type === "taxi" ? 0xf2c12e : colour);
  const tail = new THREE.MeshLambertMaterial({ color: 0x8a0d10, emissive: 0x2a0000 });
  const front = -L / 2, z0 = front + t.c0 * L, z1 = front + t.c1 * L, bottom = t.r * 0.55;
  part(g, body, W - 0.1, t.body - bottom, L, 0, (t.body + bottom) / 2, 0);   // lower body, the wheels stand a little proud of it
  if (type === "bus") {
    part(g, body, W, t.H - t.body, L - 0.1, 0, (t.H + t.body) / 2, 0.05);
    part(g, GLASS, W + 0.02, 0.85, L - 1.2, 0, t.body + 0.75, 0.3);   // window strip
    part(g, GLASS, W - 0.3, 1.2, 0.05, 0, t.body + 0.8, front - 0.01);
    part(g, BUS_RED, W + 0.03, 0.35, L + 0.02, 0, t.body - 0.15, 0);
  }
  else if (type === "van") {
    part(g, body, W - 0.04, t.H - t.body, z1 - z0, 0, (t.H + t.body) / 2, (z0 + z1) / 2);
    part(g, GLASS, W - 0.2, 0.6, 0.05, 0, t.body + 0.55, z0 - 0.01);   // windscreen
    part(g, GLASS, W + 0.01, 0.5, 0.9, 0, t.body + 0.6, z0 + 0.5);    // cab side windows
  }
  else {
    const cabinH = t.H - t.body - 0.06;
    part(g, GLASS, W * 0.86, cabinH, z1 - z0, 0, t.body + cabinH / 2, (z0 + z1) / 2);
    part(g, body, W * 0.88, 0.07, (z1 - z0) * 0.92, 0, t.H - 0.035, (z0 + z1) / 2);   // roof
    if (type === "pickup") {   // an open bed behind the cab
      for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) { part(g, body, 0.1, 0.28, L / 2 - z1 - 0.05, x, t.body + 0.14, (z1 + L / 2) / 2); }
      part(g, body, W, 0.28, 0.1, 0, t.body + 0.14, L / 2 - 0.05);
    }
    if (type === "taxi") { part(g, mat(0xffffff, 0x777777), 0.55, 0.18, 0.22, 0, t.H + 0.09, (z0 + z1) / 2); }
  }
  part(g, TRIM, W + 0.02, 0.2, 0.12, 0, bottom + 0.12, front - 0.03);   // bumpers
  part(g, TRIM, W + 0.02, 0.2, 0.12, 0, bottom + 0.12, L / 2 + 0.03);
  for (const x of [-W / 2 + 0.25, W / 2 - 0.25]) {
    part(g, LAMP, 0.3, 0.12, 0.05, x, t.body - 0.17, front - 0.02);
    part(g, tail, 0.26, 0.16, 0.05, x, t.body - 0.15, L / 2 + 0.02);
  }
  const wheels = [], axle = type === "bus" ? L / 2 - 2.2 : L / 2 - Math.max(0.75, L * 0.17);
  for (const z of [-axle, axle]) {
    for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) { wheels.push(carWheel(g, t.r, x, z)); }
  }
  const ind = new THREE.Group(); ind.visible = false; ind.userData.keep = true; g.add(ind);   // right-hand indicators, front and back
  part(ind, INDICATOR, 0.08, 0.12, 0.2, W / 2 - 0.02, t.body - 0.15, front + 0.15); part(ind, INDICATOR, 0.2, 0.12, 0.06, W / 2 - 0.2, t.body - 0.15, L / 2 + 0.03);
  bake(ind);
  g.userData.wheels = wheels; g.userData.wheelR = t.r; g.userData.tail = tail; g.userData.braking = false; g.userData.ind = ind;
  return bake(g, tail);
}
function spinWheels(mesh, dist) {   // turn the wheels for so many metres travelled
  const u = mesh.userData;
  if (!u.wheels) { return; }
  for (const w of u.wheels) { w.rotation.x -= dist / u.wheelR; }
}
function setBrake(mesh, on) {
  const u = mesh.userData;
  if (!u.tail || u.braking === on) { return; }
  u.braking = on; u.tail.emissive.setHex(on ? 0xff1a1a : 0x2a0000);
}
function doorMesh(colour) {   // a car door on its hinge: panel, window in a frame, handle; the amber edge blinks before it swings
  const g = new THREE.Group(), body = pmat(colour || 0x9fb3c8);
  part(g, body, 0.08, 0.62, 1.1, 0, 0.55, 0.55);
  part(g, body, 0.08, 0.08, 1.0, 0, 1.24, 0.5);
  part(g, body, 0.08, 0.5, 0.07, 0, 1.0, 0.035);
  part(g, GLASS, 0.06, 0.42, 0.9, 0, 1.0, 0.52);
  part(g, TRIM, 0.11, 0.05, 0.16, 0, 0.78, 0.85);   // handle
  part(g, TRIM, 0.09, 0.06, 1.1, 0, 0.3, 0.55);   // rubbing strip
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.0, 0.07), mat(0xffb020, 0xffb020)); edge.position.set(0, 0.75, 1.1); edge.userData.keep = true; g.add(edge);
  g.userData.edge = edge;
  return bake(g);
}
function addHazards(mesh, len, y, width) {   // amber flashers on the back, blinking while it's stopped
  const haz = [];
  for (const x of [-width, width]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.05), mat(0xffa000, 0xffa000)); l.position.set(x, y, len / 2 + 0.02); mesh.add(l); haz.push(l);
  }
  mesh.userData.haz = haz;
}
// people: low-poly, legs and arms swing from the hip and shoulder while they walk
const PERSON_TOPS = [0xc0392b, 0x2f4f7a, 0x3fae4f, 0xe0a030, 0x6d4c8a, 0xeeeeee, 0x1f3a2f];
const PERSON_SKIN = [0xd9a77f, 0x8d5a3b, 0xf0c8a0, 0xb07850, 0x5c3a24];
const LEG_GEO = new THREE.BoxGeometry(0.15, 0.86, 0.17).translate(0, -0.43, 0), ARM_GEO = new THREE.BoxGeometry(0.11, 0.6, 0.12).translate(0, -0.3, 0);
const PERSON_HAIR = [0x1b1410, 0x3b2414, 0x6b4423, 0xc9a26b, 0x8a8a8a, 0xb5532b];
const PERSON_LEGS = [0x1d2533, 0x4a3b2a, 0x2b2f36, 0x3a5f8a, 0x6b6f76];
const BODY_GEO = new THREE.BoxGeometry(0.44, 0.62, 0.26), HEAD_GEO = new THREE.SphereGeometry(0.13, 10, 8), PARCEL_GEO = new THREE.BoxGeometry(0.42, 0.32, 0.34);
const personMats = new Map();
function pmat(c) {
  if (!personMats.has(c)) { personMats.set(c, mat(c)); }
  return personMats.get(c);
}
const DOG_GEO = new THREE.BoxGeometry(0.22, 0.24, 0.6), DOG_HEAD_GEO = new THREE.BoxGeometry(0.18, 0.18, 0.22), DOG_LEG_GEO = new THREE.BoxGeometry(0.06, 0.24, 0.06);
const PRAM_GEO = new THREE.BoxGeometry(0.5, 0.45, 0.8), PRAM_HOOD_GEO = new THREE.CylinderGeometry(0.25, 0.25, 0.5, 10, 1, false, 0, Math.PI), WHEEL_GEO = new THREE.CylinderGeometry(0.11, 0.11, 0.06, 10);
function addDog(g) {   // on a lead beside them
  const coat = pmat(pick([0x8b5a2b, 0x222222, 0xd8c39a, 0xf2f2f2])), dog = new THREE.Group();
  const body = new THREE.Mesh(DOG_GEO, coat); body.position.y = 0.42; dog.add(body);
  const head = new THREE.Mesh(DOG_HEAD_GEO, coat); head.position.set(0, 0.6, -0.36); dog.add(head);
  for (const [x, z] of [[0.08, 0.22], [-0.08, 0.22], [0.08, -0.22], [-0.08, -0.22]]) { const l = new THREE.Mesh(DOG_LEG_GEO, coat); l.position.set(x, 0.15, z); dog.add(l); }
  dog.position.set(0.55, 0, -0.5); g.add(dog);
  const lead = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.75), pmat(0xd63031)); lead.position.set(0.42, 0.85, -0.3); lead.rotation.set(0.6, 0.35, 0); g.add(lead);
  return dog;
}
function addPram(g, armL, armR) {   // pushed in front
  const body = pmat(pick([0x2f4f7a, 0x6d4c8a, 0x3fae4f, 0x333333])), pram = new THREE.Group();
  const box = new THREE.Mesh(PRAM_GEO, body); box.position.y = 0.55; pram.add(box);
  const hood = new THREE.Mesh(PRAM_HOOD_GEO, body); hood.rotation.z = Math.PI / 2; hood.position.set(0, 0.78, -0.22); pram.add(hood);
  for (const [x, z] of [[0.22, 0.3], [-0.22, 0.3], [0.22, -0.3], [-0.22, -0.3]]) { const w = new THREE.Mesh(WHEEL_GEO, pmat(0x111111)); w.rotation.z = Math.PI / 2; w.position.set(x, 0.11, z); pram.add(w); }
  pram.position.set(0, 0, -0.85); g.add(pram);
  armL.rotation.x = -1.0; armR.rotation.x = -1.0;
}
function personMesh(carrying, extra) {   // hips at 0.9 m, a jacket or a long coat, hair or a cap, shoes; arms and legs swing from shoulder and hip
  const g = new THREE.Group(), top = pmat(pick(PERSON_TOPS)), legsM = pmat(pick(PERSON_LEGS)), skin = pmat(pick(PERSON_SKIN)), shoe = pmat(0x1a1a1a);
  const coat = rand() < 0.3;
  part(g, top, 0.42, coat ? 0.9 : 0.6, 0.24, 0, coat ? 1.08 : 1.22, 0);   // torso (a coat reaches the knees)
  part(g, top, 0.46, 0.1, 0.26, 0, 1.5, 0);   // shoulders
  part(g, skin, 0.1, 0.1, 0.1, 0, 1.56, 0);   // neck
  const head = new THREE.Mesh(HEAD_GEO, skin); head.position.y = 1.69; g.add(head);
  if (rand() < 0.25) { part(g, pmat(pick(PERSON_TOPS)), 0.28, 0.1, 0.3, 0, 1.8, -0.03); }   // a cap
  else { const hair = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), pmat(pick(PERSON_HAIR))); hair.position.set(0, 1.71, 0.01); g.add(hair); }
  const limb = (geo, material, foot, x, y) => {   // a leg with its shoe, or an arm with its hand, as one swinging part
    const m = new THREE.Group(); m.position.set(x, y, 0); m.userData.keep = true; g.add(m);
    const piece = new THREE.Mesh(geo, material); m.add(piece);
    if (foot === "shoe") { part(m, shoe, 0.15, 0.08, 0.26, 0, -0.84, -0.05); }
    else { part(m, skin, 0.09, 0.1, 0.09, 0, -0.63, 0); }
    bake(m);
    return m;
  };
  const legL = limb(LEG_GEO, legsM, "shoe", 0.11, 0.9), legR = limb(LEG_GEO, legsM, "shoe", -0.11, 0.9);
  const armL = limb(ARM_GEO, top, "hand", 0.27, 1.48), armR = limb(ARM_GEO, top, "hand", -0.27, 1.48);
  if (carrying) {
    part(g, pmat(0xb98a52), 0.42, 0.32, 0.34, 0, 1.12, -0.3);
    armL.rotation.x = -1.1; armR.rotation.x = -1.1;
  }
  let dog = null;
  if (extra === "dog") { dog = addDog(g); dog.userData.keep = true; bake(dog); }
  if (extra === "pram") { addPram(g, armL, armR); }
  g.userData = { legL, legR, armL, armR, carrying: carrying || extra === "pram", dog };
  return bake(g);
}
