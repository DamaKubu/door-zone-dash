// finale: after the last Rev8 level (or from the menu), a skippable fly-over of the five streets with their room to pass, then a calm card
"use strict";

const FINALE_LIFT = 2, FINALE_FLY = 10.5, FINALE_RISE = 3.5, FINALE_CAPTIONS = [3.5, 4.5, 4];   // seconds: lift off the rider, fly back over the streets, rise to see them all; then each closing caption
const FINALE_FLY_H = 40, FINALE_FLY_BACK = 28, FINALE_FLY_END = 50;   // fly-over: camera height and how far behind what it looks at; where it stops (metres into the first block)
const FINALE_TOP_H = 170, FINALE_TOP_BACK = 90, FINALE_TOP_LOOK = 0.45, FINALE_DRIFT = 1.5, FINALE_DRIFT_MAX = 60;   // the view of all five on a tall screen: height, set back from the start, looking at this share of the strip; slow drift
const FINALE_MAP_MARGIN = 30, FINALE_MAP_TILT = 0.25;   // on a wide screen, straight down with the strip left to right: metres spare each end; leaning this much to see the fronts
const FINALE_FAR = 2000, FINALE_FOG = [900, 1900], FINALE_REVEAL = 25, FINALE_REVEAL_SOFT = 15;   // see the whole strip; the band lights up this far behind the spot looked at
const FINALE_BAND_IN = 0.9, FINALE_BAND_OUT = 0.85, FINALE_BAND_SOFT = 1.0, FINALE_BAND_Y = 0.12, FINALE_BAND_GLOW = 0.45;   // the band: past the centre lane, past the door-zone lane to the parked cars; soft edges; height; strength
const FINALE_LINE_W = 0.7, FINALE_LINE_Y = 0.16, FINALE_LINE_GLOW = 0.9;
const FINALE_CLASS = [new THREE.Color(0x3fae4f), new THREE.Color(0xe0a030), new THREE.Color(0xd8342c)];
const FINALE_LAW = "A legal pass needs 4.55 m: car 1.85 + 3 ft 0.91 + rider 0.79 + door zone 1.0";
const FINALE_WIDE = { blocks: 24, share: [46, 42, 12] };   // from our street measurements of the Pacific Heights blocks
const FINALE_CAPTION_FADE = 300;
const FINALE_VERTEX = `
attribute vec3 aCol;
attribute float aAlpha, aS;
uniform float uReveal, uSoft;
varying vec3 vCol;
varying float vAlpha;
void main() {
  vCol = aCol;
  vAlpha = aAlpha * smoothstep(uReveal, uReveal + uSoft, aS);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FINALE_FRAGMENT = `
uniform float uGlow;
varying vec3 vCol;
varying float vAlpha;
void main() {
  gl_FragColor = vec4(vCol, vAlpha * uGlow);
}`;
const FINALE_REVEAL_U = { value: -1e9 };

let finale = null;
function startFinale() {   // lay the five Rev8 blocks end to end in level order, the rider standing at the end of the last one, and lift off
  clearFinale();
  rand = Math.random; run = null; practiceName = null;
  ORDER = levelList("rev8"); clearFx(); reset();
  while (segs.length < ORDER.length) { addSeg(); }
  const lastSeg = segs[segs.length - 1], sR = lastSeg.S + lastSeg.len - 3;
  P.s = sR; P.v = 0; P.x = laneX(0, sR);
  rider.position.set(P.x, 0, -(sR - 0.75)); rider.rotation.set(0, 0, 0); rider.visible = true;
  const group = new THREE.Group();
  group.add(finaleBand(), finaleLine());
  scene.add(group);
  finale = { t: 0, group, sR, share: finaleShare(), shown: "", wait: 0, card: false, far: camera.far, fog: [scene.fog.near, scene.fog.far] };
  camera.far = FINALE_FAR; camera.updateProjectionMatrix();
  scene.fog.near = FINALE_FOG[0]; scene.fog.far = FINALE_FOG[1];
  guide.visible = false; blend = null;
  mode = "finale";
  clearPop(); hideBlock();
  $("menu").hidden = true; $("topbar").hidden = true; $("room").hidden = true; $("event").hidden = true; $("replay").hidden = true;
  $("finale").hidden = false;
  setCaption("");
  tendDots();
}
function skipFinale() { finale.t = finaleLength(); showFinaleCard(); }
function clearFinale() {   // back to the ride or the menu: the street as it was
  if (!finale) { return; }
  scene.remove(finale.group);
  finale.group.traverse((m) => {
    if (m.geometry) { m.geometry.dispose(); m.material.dispose(); }
  });
  camera.far = finale.far; camera.updateProjectionMatrix(); camera.up.set(0, 1, 0);
  scene.fog.near = finale.fog[0]; scene.fog.far = finale.fog[1];
  clearTimeout(finale.wait);
  finale = null;
  guide.visible = true;
  $("finale").hidden = true; $("card").classList.remove("finale-card");
  applyLook();
}
function finaleDue() { return run.kind === "level" && run.set === "rev8" && run.cleared && run.level === levelList("rev8").length - 1; }
function finaleBlocks() {   // dots to fetch: the block under the camera first, then the ones it flies on to
  const here = blockAt(finaleFocus()), want = [];
  for (let k = segs.length - 1; k >= 0; k--) {
    if (!here || segs[k].S <= here.S) { want.push(segs[k].d.li); }
  }
  for (const q of segs) {
    if (!want.includes(q.d.li)) { want.push(q.d.li); }
  }
  return want;
}

function updateFinale(dt) {
  finale.t += dt;
  const t = finale.t;
  for (const q of segs) {   // the native colour, whatever the look: the drawn street only where a block's dots haven't come yet; no made-up crossings
    q.group.visible = !q.d.dots;
    if (q.d.dots) { q.d.dots.visible = true; }
    if (q.cross) { q.cross.visible = false; }
  }
  const dots = segs.some((q) => q.d.dots);
  scene.background = dots ? NIGHT : SKY; scene.fog.color.copy(scene.background); groundPlane.visible = !dots;
  DOT_SHARED.uLayer.value = 0; DOT_SHARED.uBlend.value = 0; DOT_SHARED.uClear.value = 0;
  fp.visible = false; showBody(true);
  const pose = finalePose(t);
  camera.position.copy(pose.cam); camera.up.copy(pose.up); camera.lookAt(pose.look);
  const fov = camera.aspect < 1 ? 82 : 68;
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  const flying = t < FINALE_LIFT + FINALE_FLY;
  FINALE_REVEAL_U.value = flying ? finaleFocus() - FINALE_REVEAL : -1e9;
  for (const m of finale.group.children) { m.material.depthTest = flying; }   // close up the rider stands in front of the band; from high up it glows over the dots
  if (finale.card) { return; }
  setCaption(finaleCaption(t));
  if (t >= finaleLength()) { showFinaleCard(); }
}
function finaleLength() {
  let n = FINALE_LIFT + FINALE_FLY;
  for (const c of FINALE_CAPTIONS) { n += c; }
  return n;
}
function finaleFocus() {   // the spot on the street the camera looks at during the fly-over
  const u = Math.max(0, Math.min(1, (finale.t - FINALE_LIFT) / FINALE_FLY));
  const from = finale.sR - 10, to = FINALE_FLY_END;
  return from + (to - from) * finaleEase(u);
}
function finalePose(t) {
  const behind = { cam: new THREE.Vector3(P.x, 3.5, -(finale.sR - CAM_BACK)), look: new THREE.Vector3(P.x, 0.9, -(finale.sR + 14)), up: new THREE.Vector3(0, 1, 0) };
  const fly = flyPose(finaleFocus());
  if (t < FINALE_LIFT) { return blendPose(behind, fly, finaleEase(t / FINALE_LIFT)); }
  if (t < FINALE_LIFT + FINALE_FLY) { return fly; }
  const top = topPose(t - FINALE_LIFT - FINALE_FLY);
  return blendPose(fly, top, finaleEase(Math.min(1, (t - FINALE_LIFT - FINALE_FLY) / FINALE_RISE)));
}
function flyPose(f) {
  const x = laneX(1, f);
  return { cam: new THREE.Vector3(x, FINALE_FLY_H, -(f - FINALE_FLY_BACK)), look: new THREE.Vector3(x, 0, -f), up: new THREE.Vector3(0, 1, 0) };
}
function topPose(t) {   // all five blocks at once, drifting slowly forward
  const lastSeg = segs[segs.length - 1], end = lastSeg.S + lastSeg.len, drift = Math.min(t, FINALE_DRIFT_MAX) * FINALE_DRIFT;
  const x = (laneX(1, 0) + laneX(1, end)) / 2;
  if (camera.aspect < 1) {
    return { cam: new THREE.Vector3(x, FINALE_TOP_H, FINALE_TOP_BACK - drift), look: new THREE.Vector3(x, 0, -(end * FINALE_TOP_LOOK + drift)), up: new THREE.Vector3(0, 1, 0) };
  }
  const h = (end / 2 + FINALE_MAP_MARGIN) / (Math.tan(camera.fov * Math.PI / 360) * camera.aspect), mid = -(end / 2 + drift);
  return { cam: new THREE.Vector3(x + h * FINALE_MAP_TILT, h, mid), look: new THREE.Vector3(x, 0, mid), up: new THREE.Vector3(-1, 0, 0) };
}
function blendPose(a, b, u) { return { cam: a.cam.clone().lerp(b.cam, u), look: a.look.clone().lerp(b.look, u), up: a.up.clone().lerp(b.up, u).normalize() }; }
function finaleEase(u) { return u * u * (3 - 2 * u); }

function finaleCaption(t) {   // one at a time: the street under the camera, then the law, what these streets allow, and the wider measurement
  if (t < FINALE_LIFT * 0.6) { return ""; }
  if (t < FINALE_LIFT + FINALE_FLY) {
    const q = blockAt(finaleFocus());
    if (!q) { return ""; }
    const i = levelList("rev8").indexOf(q.d.li), level = q.d.level;
    return `<small>Level ${i + 1} · ${REV8_SHORT[REV8_ORDER[i]]}</small><b>${level.street}</b>
      <span>${Math.round(level.length)} m${level.one_way ? ", one-way" : ""} · legal pass outside the door zone on ${sideShare(level)}%</span>`;
  }
  let at = FINALE_LIFT + FINALE_FLY;
  if (t < at + FINALE_CAPTIONS[0]) { return `<b class="law">${FINALE_LAW}</b>`; }
  at += FINALE_CAPTIONS[0];
  const s = finale.share;
  if (t < at + FINALE_CAPTIONS[1]) {
    return `<b class="law">On these streets, a car could legally pass you outside the door zone on ${finalePct(s[0], 0)} of the way; only in the door zone on ${finalePct(s[1], 1)}; nowhere on ${finalePct(s[2], 2)}.</b>
      <span>five Rev8 blocks, ${s.metres} m, scanned every 0.5 m</span>`;
  }
  const w = FINALE_WIDE.share;
  return `<b class="law">Across ${FINALE_WIDE.blocks} measured Pacific Heights blocks: ${finalePct(w[0], 0)} / ${finalePct(w[1], 1)} / ${finalePct(w[2], 2)}</b>
    <span>from our street measurements: outside the door zone / only in the door zone / nowhere</span>`;
}
function finalePct(n, cls) { return `<em class="c${cls}">${n}%</em>`; }
function finaleShare() {   // the share of the riding side, every half metre of the five blocks, by pass class
  const count = [0, 0, 0];
  let all = 0;
  for (const li of levelList("rev8")) {
    for (const c of META.levels[li].stations.cls) { count[c]++; all++; }
  }
  const share = count.map((n) => Math.round(100 * n / all));
  share.metres = Math.round(all * 0.5);
  return share;
}
function setCaption(html) {   // a gentle fade from one caption to the next
  if (html === finale.shown) { return; }
  finale.shown = html;
  const el = $("finaleCaption");
  el.classList.remove("show");
  clearTimeout(finale.wait);
  if (html === "") { return; }
  finale.wait = setTimeout(() => { el.innerHTML = html; el.classList.add("show"); }, el.innerHTML === "" ? 0 : FINALE_CAPTION_FADE);
}

function showFinaleCard() {   // stars per level, the street sense of all five, and where to ride next
  finale.card = true;
  setCaption("");
  $("finale").hidden = true;
  const recs = store.get("dash-records", {}), n = levelList("rev8").length;
  let stars = 0, sense = 0;
  for (let i = 0; i < n; i++) {
    const rec = recs[levelKey("rev8", i)];
    if (rec) { stars += rec.stars; sense += rec.sense || 0; }
  }
  $("card").innerHTML = `<h2>Five streets ridden</h2>
    <div class="levels" id="finaleLevels"></div>
    <div class="big"><div><b>${stars} of ${n * 3}</b>stars</div><div><b>${sense} of ${n * 100}</b>street sense</div></div>
    <button class="go" id="again" type="button">Ride again</button>
    <div class="modes" id="after"></div>
    <div class="credit">Streets: Ouster OS1 Max (Rev8) public sample data, CC BY-NC-SA. Traffic, doors and obstacles are made up.</div>`;
  $("card").classList.add("finale-card");
  fillLevels($("finaleLevels"), "rev8");
  $("again").onclick = () => start("level", ["rev8", 0]);
  addLink($("after"), "Endless", () => start("endless"), false);
  addLink($("after"), `Daily · ${dayLabel()}`, () => start("daily"), false);
  addLink($("after"), "Menu", showMenu, false);
  $("after").insertAdjacentHTML("beforeend", `<span class="keys">any key: ride again</span>`);
  $("menu").hidden = false;
  mode = "over"; overAt = performance.now();
}

function finaleBand() {   // each block's riding side, coloured by pass class every half metre, soft at the edges
  const pos = [], col = [], alpha = [], at = [];
  for (const q of segs) {
    const cls = q.d.level.stations.cls;
    for (let i = 0; i < cls.length; i++) {
      const c = FINALE_CLASS[cls[i]];
      for (const s of [q.S + i * 0.5, q.S + Math.min(q.len, (i + 1) * 0.5)]) {
        const inner = laneX(2, s) - FINALE_BAND_IN, outer = laneX(0, s) + FINALE_BAND_OUT;
        for (const [x, a] of [[inner, 0], [inner + FINALE_BAND_SOFT, 1], [outer - FINALE_BAND_SOFT, 1], [outer, 0]]) {
          pos.push(x, FINALE_BAND_Y, -s); col.push(c.r, c.g, c.b); alpha.push(a); at.push(s);
        }
      }
    }
  }
  return finaleMesh(pos, col, alpha, at, 4, FINALE_BAND_GLOW, 6);
}
function finaleLine() {   // your best go on each level (the ghost), drawn as a white ribbon over the band
  const pos = [], col = [], alpha = [], at = [];
  for (let k = 0; k < segs.length; k++) {
    const q = segs[k], ghost = store.get("dash-ghost:" + seedKeyFor("level", ["rev8", k]), null);
    if (!ghost) { continue; }
    const pts = [];
    for (let j = 0; j + 2 < ghost.p.length; j += 3) {
      const s = 0.75 - ghost.p[j + 2];
      if (s >= 0 && s <= q.len) { pts.push([ghost.p[j], q.S + s]); }
    }
    for (let j = 0; j + 1 < pts.length; j++) {
      for (const [x, s] of [pts[j], pts[j + 1]]) {
        for (const [dx, a] of [[-FINALE_LINE_W / 2, 0], [0, 1], [FINALE_LINE_W / 2, 0]]) {
          pos.push(x + dx, FINALE_LINE_Y, -s); col.push(1, 1, 1); alpha.push(a); at.push(s);
        }
      }
    }
  }
  return finaleMesh(pos, col, alpha, at, 3, FINALE_LINE_GLOW, 7);
}
function finaleMesh(pos, col, alpha, at, across, glow, order) {   // strips of quads: each piece has a row of vertices across each end
  const geo = new THREE.BufferGeometry(), index = [];
  for (let v = 0; v + 2 * across - 1 < pos.length / 3; v += 2 * across) {
    for (let k = 0; k + 1 < across; k++) { index.push(v + k, v + k + 1, v + k + across, v + k + 1, v + k + 1 + across, v + k + across); }
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aCol", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aAlpha", new THREE.Float32BufferAttribute(alpha, 1));
  geo.setAttribute("aS", new THREE.Float32BufferAttribute(at, 1));
  geo.setIndex(index);
  const mat = new THREE.ShaderMaterial({ uniforms: { uReveal: FINALE_REVEAL_U, uSoft: { value: FINALE_REVEAL_SOFT }, uGlow: { value: glow } }, vertexShader: FINALE_VERTEX, fragmentShader: FINALE_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = order;
  return mesh;
}
