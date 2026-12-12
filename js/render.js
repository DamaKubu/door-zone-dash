// render: lidar dots (shader, looks, quality, streaming), the street guide, the camera and first-person view, the crash replay
"use strict";

// ---------------------------------------------------------------- lidar dots: every layer is in the vertex data, a shader picks the colouring
const LOOKS = [   // [key, name, what you see]; V and the settings cycle through them in this order
  ["auto", "Auto", "a new layer every block"],
  ["colour", "Colour", "the Rev8 sensor's own colour; every lidar layer in one on the OS1-128 streets"],
  ["refl", "Reflectivity", "paint and plates glow"],
  ["nir", "Near-IR photo", "sunlight, as the sensor saw it"],
  ["height", "Height", "colour by metres up"],
  ["street", "Drawn street", "the low-poly model"],
];
const LAYERS_SHOWN = ["colour", "refl", "nir", "height"];   // the coloured layers, in the shader's numbering; Auto goes round these
const BLEND_TIME = 1.0, MENU_CYCLE = 6, NOTE_MS = 1800;   // seconds of crossfade between layers; on the start card, Auto moves on every this many seconds
const DOT_SIZE = 0.1, DOT_SIZE_RGB = 0.14, DOT_MIN_PX = 2, DOT_MAX_PX = 8;   // world size of a dot in metres (the colour scan is sparser); on screen never smaller or larger than this
const DOT_LIGHT = new THREE.Vector3(-0.45, 0.82, -0.35).normalize();   // mostly from above, as in the preview stills
const DOT_SHARED = { uLayer: { value: 0 }, uLayerB: { value: 0 }, uBlend: { value: 0 }, uScale: { value: 500 }, uMinPx: { value: DOT_MIN_PX }, uMaxPx: { value: DOT_MAX_PX }, uLight: { value: DOT_LIGHT }, uClear: { value: 0 }, uSize: { value: DOT_SIZE } };
const DOT_VERTEX = `
#define COLOUR_GAMMA 0.85
#define COLOUR_GAIN 1.2
#define COLOUR_SAT 1.2
uniform float uLayer, uLayerB, uBlend, uSize, uSizeK, uScale, uMinPx, uMaxPx, uRGB, uClear;
uniform vec3 uLight, uWB;
attribute vec4 aL;   // reflectivity, near-IR, see-through, packed normal
attribute vec4 aF;   // flags (kind, moving, behind), then r, g, b on the colour scan
varying vec3 vCol;
#include <fog_pars_vertex>
vec3 inferno(float t) {
  const vec3 c0 = vec3(0.0002189403691192265, 0.001651004631001012, -0.01948089843709184);
  const vec3 c1 = vec3(0.1065134194856116, 0.5639564367884091, 3.932712388889277);
  const vec3 c2 = vec3(11.60249308247187, -3.972853965665698, -15.9423941062914);
  const vec3 c3 = vec3(-41.70399613139459, 17.43639888205313, 44.35414519872813);
  const vec3 c4 = vec3(77.162935699427, -33.40235894210092, -81.80730925738993);
  const vec3 c5 = vec3(-71.31942824499214, 32.62606426397723, 73.20951985803202);
  const vec3 c6 = vec3(25.13112622477341, -12.24266895238567, -23.07032500287172);
  return c0 + t * (c1 + t * (c2 + t * (c3 + t * (c4 + t * (c5 + t * c6)))));
}
vec3 turbo(float x) {
  const vec4 kr = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
  const vec4 kg = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
  const vec4 kb = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  const vec2 kr2 = vec2(-152.94239396, 59.28637943);
  const vec2 kg2 = vec2(4.27729857, 2.82956604);
  const vec2 kb2 = vec2(-89.90310912, 27.34824973);
  vec4 v4 = vec4(1.0, x, x * x, x * x * x);
  vec2 v2 = v4.zw * v4.z;
  return vec3(dot(v4, kr) + dot(v2, kr2), dot(v4, kg) + dot(v2, kg2), dot(v4, kb) + dot(v2, kb2));
}
vec3 unpackNormal(float b) {   // octahedral, 4 + 4 bits, in the street frame (s, d, z); returned in game axes
  float u = floor(b / 16.0) / 7.5 - 1.0;
  float v = mod(b, 16.0) / 7.5 - 1.0;
  float w = 1.0 - abs(u) - abs(v);
  if (w < 0.0) {
    float u2 = (1.0 - abs(v)) * sign(u);
    v = (1.0 - abs(u)) * sign(v);
    u = u2;
  }
  vec3 n = normalize(vec3(u, v, w));
  return vec3(-n.y, n.z, -n.x);
}
vec3 kindTint(float kind) {
  if (kind < 0.5) { return vec3(0.62, 0.66, 0.72); }
  if (kind < 1.5) { return vec3(0.80, 0.78, 0.74); }
  if (kind < 2.5) { return vec3(0.86, 0.80, 0.70); }
  return vec3(0.55, 0.68, 0.86);
}
float refl, nir, through, kind, moving, h, lit, diffuse, retro;
vec3 normalDir;
vec3 layerColour(float layer) {
  vec3 col;
  if (layer < 0.5 && uRGB > 0.5) {   // the scan's own colour, white-balanced and a little brighter (dots on black read darker than a photo), lightly shaded
    col = pow(clamp(aF.yzw / 255.0 * uWB, 0.0, 1.0), vec3(COLOUR_GAMMA));
    col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, COLOUR_SAT);
    col = col * COLOUR_GAIN / (1.0 + (COLOUR_GAIN - 1.0) * col);   // brighter mid-tones, sunlit concrete doesn't burn out
    col *= 0.82 + 0.18 * clamp(dot(normalDir, uLight) + 0.5, 0.0, 1.0);
    col = mix(col, vec3(1.0, 0.95, 0.8), 0.6 * retro);
  } else if (layer < 0.5) {   // no colour in the scan: near-IR and reflectivity, shaded and tinted by what each point is
    float base = 0.5 * pow(nir, 0.8) + 0.5 * diffuse;
    float shade = clamp(0.35 + 0.65 * dot(normalDir, uLight), 0.15, 1.0);
    vec3 tint = kindTint(kind) * (1.0 - 0.25 * h) + vec3(0.0, 0.03, 0.08) * h;
    col = tint * (0.25 + 1.1 * base) * (0.6 + 0.4 * shade);
    col = mix(col, vec3(1.0, 0.95, 0.75), retro);
    col = mix(col, vec3(0.35, 0.75, 1.0) * (0.4 + base), 0.5 * through * step(1.5, kind) * step(kind, 2.5));
    col = min(col * 1.15, vec3(1.0));
  } else if (layer < 1.5) {
    col = refl > 100.0 ? mix(vec3(1.0, 0.85, 0.45), vec3(1.0), retro) : inferno(diffuse);
  } else if (layer < 2.5) {
    col = vec3(pow(nir, 0.8) * 1.25);
  } else {
    col = turbo(0.08 + 0.9 * h) * (0.7 + 0.3 * lit);
  }
  return col;
}
void main() {
  refl = aL.x;
  nir = aL.y / 255.0;
  through = aL.z / 255.0;
  kind = mod(aF.x, 4.0);
  moving = mod(floor(aF.x / 4.0), 2.0);
  h = clamp(position.y / 9.0, 0.0, 1.0);
  normalDir = unpackNormal(aL.w);
  lit = max(0.0, dot(normalDir, uLight));
  diffuse = pow(clamp(refl / 100.0, 0.0, 1.0), 0.6);
  retro = clamp((refl - 100.0) / 80.0, 0.0, 1.0);
  vCol = layerColour(uLayer);
  if (uBlend > 0.0) { vCol = mix(vCol, layerColour(uLayerB), uBlend); }   // crossfading to the next layer
  float shown = uBlend > 0.5 ? uLayerB : uLayer;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float glow = shown > 0.5 && shown < 1.5 ? 1.0 + 0.8 * retro : 1.0;   // in Reflectivity, retroreflectors glow a little bigger
  gl_PointSize = clamp(uSize * uSizeK * uScale / max(0.1, -mvPosition.z), uMinPx, uMaxPx) * glow;
  if (position.y > 0.4) { gl_PointSize *= smoothstep(uClear - 2.0, uClear, -mvPosition.z); }   // trees, cars and walls between the camera and the rider fade out
  if (moving > 0.5) {   // cars and people that passed during the scan are left out
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  }
  #include <fog_vertex>
}`;
const DOT_FRAGMENT = `
varying vec3 vCol;
#include <fog_pars_fragment>
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r2 = dot(c, c) * 4.0;
  if (r2 > 1.0) { discard; }
  gl_FragColor = vec4(vCol, 1.0);
  #include <fog_fragment>
}`;
function makeDotMaterial(hasRGB, whiteBalance) {   // one per colour block (its own white balance); the rest share one
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
  for (const key of Object.keys(DOT_SHARED)) { uniforms[key] = DOT_SHARED[key]; }
  uniforms.uRGB = { value: hasRGB ? 1 : 0 };
  uniforms.uSizeK = { value: hasRGB ? DOT_SIZE_RGB / DOT_SIZE : 1 };
  uniforms.uWB = { value: new THREE.Vector3(...(whiteBalance || [1, 1, 1])) };
  return new THREE.ShaderMaterial({ uniforms, vertexShader: DOT_VERTEX, fragmentShader: DOT_FRAGMENT, fog: true });
}
const dotMat = makeDotMaterial(false);
function updateDotScale() {   // pixels per metre at one metre away, so a dot keeps its world size
  DOT_SHARED.uScale.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));
  DOT_SHARED.uMinPx.value = DOT_MIN_PX * renderer.getPixelRatio(); DOT_SHARED.uMaxPx.value = (low ? LOW_MAX_PX : DOT_MAX_PX) * renderer.getPixelRatio();
}
function applyQuality() {
  renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio || 1, HIGH_PIXEL_RATIO));
  DOT_SHARED.uSize.value = DOT_SIZE * (low ? LOW_DOT_GROW : 1);
  resize(); updateDotScale();
}
function setQuality(v) {
  quality = v; store.set("dash-quality", v);
  low = v === "low" || (v === "auto" && PHONE);
  applyQuality(); paintSettings();
}
let slowT = 0, slowFrames = 0;
function watchFrameRate(realDt) {   // Auto: a ride that stays under 50 fps for 3 s drops to low quality for good
  if (quality !== "auto" || low || mode !== "ride") { slowT = 0; slowFrames = 0; return; }
  slowT += realDt; slowFrames++;
  if (slowT < SLOW_WINDOW) { return; }
  if (slowFrames / slowT < SLOW_FPS) { low = true; applyQuality(); }
  slowT = 0; slowFrames = 0;
}
async function loadDots(li) {
  // each block's points are packed losslessly, 3 bytes per pixel, into a PNG: int16 s, d, z in cm, then one byte per layer
  const m = LAYERS.levels[String(li)], n = m.points, planes = m.planes;
  const res = await fetch(m.file);
  if (!res.ok) { throw new Error(m.file + ": HTTP " + res.status); }
  const img = await createImageBitmap(await res.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height;
  const cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(img, 0, 0);
  const px = cx.getImageData(0, 0, img.width, img.height).data, bytes = new Uint8Array((6 + planes.length) * n);
  img.close();
  await breather();
  for (let k = 0, j = 0; j < bytes.length; k += 4) {
    bytes[j++] = px[k];
    if (j < bytes.length) { bytes[j++] = px[k + 1]; }
    if (j < bytes.length) { bytes[j++] = px[k + 2]; }
    if (k % DECODE_SLICE === 0 && k > 0) { await breather(); }
  }
  const cm = new Int16Array(bytes.buffer, 0, 3 * n);
  const plane = (name) => (planes.includes(name) ? new Uint8Array(bytes.buffer, (6 + planes.indexOf(name)) * n, n) : null);
  const refl = plane("refl"), nir = plane("nir"), through = plane("through"), flags = plane("flags"), normal = plane("normal"), r = plane("r"), g = plane("g"), b = plane("b");
  const step = low ? Math.max(1, Math.round(n / LOW_DOTS)) : 1, kept = Math.ceil(n / step);   // low quality keeps every 2nd or 3rd dot
  const pos = new Float32Array(3 * kept), aL = new Uint8Array(4 * kept), aF = new Uint8Array(4 * kept);
  for (let j = 0; j < kept; j++) {
    const k = j * step;
    if (j % DECODE_SLICE === 0 && j > 0) { await breather(); }
    pos[3 * j] = -cm[n + k] / 100; pos[3 * j + 1] = cm[2 * n + k] / 100; pos[3 * j + 2] = -cm[k] / 100;
    aL[4 * j] = refl[k]; aL[4 * j + 1] = nir[k]; aL[4 * j + 2] = through[k]; aL[4 * j + 3] = normal[k];
    aF[4 * j] = flags[k];
    if (r) { aF[4 * j + 1] = r[k]; aF[4 * j + 2] = g[k]; aF[4 * j + 3] = b[k]; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aL", new THREE.BufferAttribute(aL, 4)); geo.setAttribute("aF", new THREE.BufferAttribute(aF, 4));
  for (const name of ["position", "aL", "aF"]) { geo.attributes[name].onUpload(freeArray); }   // once on the GPU, the copy in memory can go
  const pts = new THREE.Points(geo, r ? makeDotMaterial(true, m.white_balance) : dotMat); pts.frustumCulled = false;
  const blk = prepare(li); blk.dots = pts;
  for (const q of segs) {
    if (q.d === blk) { pts.position.z = -q.S; scene.add(pts); }
  }
  applyLook();
}
function freeArray() { this.array = null; }
function dropMesh(m) {   // off the street for good: free its GPU buffers too (they come back by themselves if it's ever drawn again)
  scene.remove(m);
  m.traverse((x) => {
    if (x.geometry) { x.geometry.dispose(); }
  });
}
function breather() { return new Promise((r) => setTimeout(r, 0)); }
let dotsBusy = false, dotsLoading = -1, dotsTickT = 0, dotsRate = 4e6;   // bytes a second the last block came in at (download and unpack)
function dotsWanted() {   // the block you're on, the ones ahead of it on the street, then the next ones after those
  if (finale) { return finaleBlocks(); }
  const want = [], here = P ? blockAt(P.s) : null;
  if (here && (here.d.dots || P.s < here.S + here.len / 2)) { want.push(here.d.li); }   // past halfway without dots: better to get the next one ready
  const pin = pinnedLevel();
  if (pin >= 0 && !want.includes(pin)) { want.push(pin); }
  for (const q of segs) {
    if (!want.includes(q.d.li) && (!here || q.S > here.S)) { want.push(q.d.li); }
  }
  const lastK = segs.length ? segs[segs.length - 1].k : 0;
  for (let k = 1; k <= DOTS_AHEAD; k++) {
    const li = ORDER[(lastK + k) % ORDER.length];
    if (!want.includes(li)) { want.push(li); }
  }
  if (low) { return want.slice(0, 2); }   // the block you're on and the next
  return want;
}
function pinnedLevel() {   // the level you're on, or the one the menu's Ride button starts: its dots stay for a quick retry
  if (run && run.kind === "level") { return ORDER[0]; }
  if (mode === "menu" && META && META.levels.length > rev8Base) { return levelList("rev8")[Math.max(0, nextLevel("rev8"))]; }
  return -1;
}
async function tendDots() {   // one block at a time: fetch what's coming, let go of what's well behind
  if (!META) { return; }
  const want = dotsWanted();   // blocks behind you that still have their dots keep them (the replay uses them) but aren't fetched again
  for (const key of Object.keys(built)) {
    const d = built[key];
    if (!want.includes(d.li) && !segs.some((q) => q.d === d) && d.li !== dotsLoading) {
      if (d.dots) { scene.remove(d.dots); d.dots.geometry.dispose(); }
      dropMesh(d.group);
      delete built[key];   // built again if the ride comes round to it
    }
    else if (low && d.dots && !want.includes(d.li) && d.li !== dotsLoading) {   // low quality: the street stays, its dots go
      scene.remove(d.dots); d.dots.geometry.dispose(); d.dots = null;
    }
  }
  if (dotsBusy) { return; }
  dotsBusy = true;
  const missing = want.filter((li) => !prepare(li).dots && !prepare(li).failed);
  const here = P ? blockAt(P.s) : null;
  let next = missing.find((li) => secondsTo(li) > LAYERS.levels[String(li)].bytes / dotsRate);   // on a slow line, skip a block that can't arrive in time
  if (here && missing.includes(here.d.li)) { next = here.d.li; }   // except the one you're on (a level starts on it): it's what you see, so it comes first
  if (next === undefined) { next = missing[missing.length - 1]; }
  if (next !== undefined) {
    const t0 = performance.now();
    dotsLoading = next;
    try { await loadDots(next); } catch (e) { prepare(next).failed = true; console.error("dots for block " + next + " didn't load", e); }
    dotsRate = LAYERS.levels[String(next)].bytes / Math.max(0.05, (performance.now() - t0) / 1000);
    playLog.dotsLoaded(next, performance.now() - t0, !prepare(next).failed, LAYERS.levels[String(next)].bytes);
  }
  dotsBusy = false; dotsLoading = -1;
}
function secondsTo(li) {   // riding time until a block starts (0 if you're on it)
  if (!P || mode !== "ride") { return 999; }
  let S = null;
  for (const q of segs) {
    if (q.d.li === li) { S = q.S; }
  }
  if (S === null) {
    const lastQ = segs[segs.length - 1];
    S = lastQ.S + lastQ.len + GAP;
    for (let k = lastQ.k + 1; ORDER[k % ORDER.length] !== li && k < lastQ.k + 1 + DOTS_AHEAD; k++) { S += META.levels[ORDER[k % ORDER.length]].length + GAP; }
  }
  return Math.max(0, S - P.s) / Math.max(1, P.v);
}
const NIGHT = new THREE.Color(0x07090d);
function applyLook() {
  const dots = look !== "street" && segs.some((q) => q.d.dots);   // until the dots arrive, show the street in daylight
  for (const q of segs) {
    q.group.visible = !dots || !q.d.dots;
    if (q.d.dots) { q.d.dots.visible = dots; }
    if (q.cross) { q.cross.visible = dots; }
  }
  if (look !== "auto") { autoLayer = look === "street" ? "colour" : look; DOT_SHARED.uLayer.value = LAYERS_SHOWN.indexOf(autoLayer); DOT_SHARED.uBlend.value = 0; blend = null; }
  scene.background = dots ? NIGHT : SKY; scene.fog.color.copy(scene.background);
  groundPlane.visible = !dots;
  document.body.style.background = dots ? "#07090d" : "";
}
const CROSS_WIDTH = 60, CROSS_DENSITY = 22;   // the crossing between two scans, drawn as dots: metres across, dots per square metre
let crossGeo = null;
function crossingDots() {   // made-up asphalt with a zebra crossing at each side, so the lidar look runs on from block to block
  if (!crossGeo) {
    const n = Math.round(GAP * CROSS_WIDTH * CROSS_DENSITY), pos = new Float32Array(3 * n), aL = new Uint8Array(4 * n), aF = new Uint8Array(4 * n);
    for (let k = 0; k < n; k++) {
      const x = (rand() - 0.5) * CROSS_WIDTH, z = rand() * GAP;
      const zebra = Math.abs(x) < 6 && (z < 3 || z > GAP - 3) && Math.floor((x + 6) / 0.6) % 2 === 0;
      pos[3 * k] = x; pos[3 * k + 1] = 0.02; pos[3 * k + 2] = -z;
      aL[4 * k] = zebra ? 45 + rand() * 30 : 4 + rand() * 8;
      aL[4 * k + 1] = zebra ? 170 + rand() * 40 : 95 + rand() * 35;
      aL[4 * k + 3] = 0x77;   // facing up
    }
    crossGeo = new THREE.BufferGeometry();
    crossGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    crossGeo.setAttribute("aL", new THREE.BufferAttribute(aL, 4)); crossGeo.setAttribute("aF", new THREE.BufferAttribute(aF, 4));
  }
  const pts = new THREE.Points(crossGeo, dotMat); pts.frustumCulled = false;
  return pts;
}
const groundPlane = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ color: 0xb3ad9f }));
groundPlane.rotation.x = -Math.PI / 2; groundPlane.position.y = -0.06; scene.add(groundPlane);
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 82 : 68; camera.updateProjectionMatrix(); }
addEventListener("resize", resize); applyQuality();

// the street guide on the road: metres back and ahead, where the lane tint starts and ends, most dots
const GUIDE_BACK = 3, GUIDE_AHEAD = 45, GUIDE_TINT = [2, 40], GUIDE_MAX = 1400, GUIDE_Y = 0.1, GUIDE_STEP = 0.25, GUIDE_LINE = [-0.12, 0.12];
const GUIDE_COLOURS = [new THREE.Color(0x3fae4f), new THREE.Color(0xe0a030), new THREE.Color(0xd8342c)], GUIDE_HATCH = new THREE.Color(0xe0a030);
function guideDot() {   // a round dot for the street guide
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.beginPath(); g.arc(16, 16, 14, 0, Math.PI * 2); g.fill();
  return new THREE.CanvasTexture(c);
}
const guideGeo = new THREE.BufferGeometry(), guidePos = new Float32Array(GUIDE_MAX * 3), guideCol = new Float32Array(GUIDE_MAX * 3);
guideGeo.setAttribute("position", new THREE.BufferAttribute(guidePos, 3)); guideGeo.setAttribute("color", new THREE.BufferAttribute(guideCol, 3));
const guide = new THREE.Points(guideGeo, new THREE.PointsMaterial({ size: 0.2, vertexColors: true, map: guideDot(), alphaTest: 0.5 }));
guide.frustumCulled = false; scene.add(guide);
function updateGuide() {   // on the road ahead: the door zone hatched 1 m out from the parked cars, and the line cars pass on, coloured by how much room there is
  let n = 0;
  const put = (x, s, colour, k) => {
    if (n >= GUIDE_MAX) { return; }
    guidePos[n * 3] = x; guidePos[n * 3 + 1] = GUIDE_Y; guidePos[n * 3 + 2] = -s;
    guideCol[n * 3] = colour.r * k; guideCol[n * 3 + 1] = colour.g * k; guideCol[n * 3 + 2] = colour.b * k; n++;
  };
  const from = Math.ceil((P.s - GUIDE_BACK) * 2) / 2;
  for (let s = from; s < P.s + GUIDE_AHEAD; s += 0.5) {
    if (parkedCarAt(s - 0.25, s + 0.25)) {
      const edge = hardLine(s);
      for (let j = 0; j < 3; j++) { put(edge - ((s * 2 + j * 3) % 9) / 9, s, GUIDE_HATCH, 0.85); }   // diagonal hatching across the 1 m door zone
    }
  }
  const lineFrom = Math.ceil((P.s + GUIDE_TINT[0]) / GUIDE_STEP) * GUIDE_STEP;
  for (let s = lineFrom; s < P.s + GUIDE_TINT[1]; s += GUIDE_STEP) {
    const room = passAt(s);
    if (!room) { continue; }
    const x = laneX(2, s) + SURF_X, fade = 1 - 0.4 * (s - P.s) / GUIDE_TINT[1];
    for (const dx of GUIDE_LINE) { put(x + dx, s, GUIDE_COLOURS[room.cls], fade); }
  }
  guideGeo.setDrawRange(0, n);
  guideGeo.attributes.position.needsUpdate = true; guideGeo.attributes.color.needsUpdate = true;
}

const _c = new THREE.Vector3(), _w = new THREE.Vector3();
function updateCamera(dt) {
  if (rag) {
    const pts = rag.list; _c.set(0, 0, 0); for (const p of pts) _c.add(_w.set(p.x, p.y, p.z)); _c.multiplyScalar(1 / pts.length);
    let spread = 0; for (const p of pts) spread = Math.max(spread, Math.hypot(p.x - _c.x, p.z - _c.z));
    const d = 4.2 + spread * 1.1;
    DOT_SHARED.uClear.value = d - 1.5;
    _w.set(_c.x - d * 0.45, 1.6 + d * 0.35, _c.z + d * 0.85);
    camera.position.lerp(_w, Math.min(1, dt * 3));
    if (shake > 0) { camera.position.x += (rand() - 0.5) * shake; camera.position.y += (rand() - 0.5) * shake; shake = Math.max(0, shake - dt * 2); }
    camera.lookAt(_c.x, Math.max(0.4, _c.y * 0.6), _c.z);
    camera.fov += (58 - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix();
    groundPlane.position.z = -(P ? P.s : 0);
    return;
  }
  // distance behind is fixed (no lag that grows with speed); sideways and height ease, height more slowly so roof landings don't bob
  const s = P ? P.s : 0, x = P ? P.x : 0, y = P ? P.y : 0;
  showBody(camMode !== "pov" || !P || mode !== "ride");
  if (camMode === "pov" && P && mode === "ride") { DOT_SHARED.uClear.value = 0; povCamera(dt, s, x, y); return; }
  DOT_SHARED.uClear.value = CAM_CLEAR;
  fp.visible = false;
  if (camera.near !== FAR_NEAR) { camera.near = FAR_NEAR; camera.updateProjectionMatrix(); }
  if (P && !P.air && mode === "ride") { cam.roof += (y - cam.roof) * smooth(dt, 3); }   // riding a roof: up and back, so the roof sits low in the picture and the road shows ahead
  if (camMode === "behind") {   // straight behind the bike, looking down the road; a little higher when something tall is just ahead
    cam.x += (x - cam.x) * smooth(dt, 10);
    cam.y += (3.5 + y * 0.6 + cam.roof * ROOF_LIFT + (tallAhead() ? 0.9 : 0) - cam.y) * smooth(dt, 4);
    cam.lx = cam.x;
  }
  else {
    cam.x += (x * 0.85 + laneX(1, s) * 0.15 - cam.x) * smooth(dt, 7);
    cam.y += (3.4 + y * 0.6 + cam.roof * ROOF_LIFT - cam.y) * smooth(dt, 4);
    cam.lx += (x * 0.9 - cam.lx) * smooth(dt, 8);
  }
  cam.ly += (0.9 + y * 0.5 - cam.ly) * smooth(dt, 4);
  camera.position.set(cam.x, cam.y, -(s - CAM_BACK - cam.roof * ROOF_BACK));
  if (shake > 0) { camera.position.x += (rand() - 0.5) * shake; camera.position.y += (rand() - 0.5) * shake; shake = Math.max(0, shake - dt * 2); }
  camera.lookAt(cam.lx, cam.ly, -(s + 14));
  if (P && hurt("head")) { camera.rotateZ(Math.sin(runT * 1.7) * 0.025); }   // seeing a few stars
  const fov = (camera.aspect < 1 ? 82 : 68) + (P ? (P.v - 9) * 0.6 : 0);
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 2); camera.updateProjectionMatrix();
  groundPlane.position.z = -s;
}

function povCamera(dt, s, x, y) {   // the rider's eyes: bob with the pedals, lean and look into lane changes, look up in a jump, dip on landing
  const crank = P.s / (BIKE.r * 0.85) * 0.45, sq = P.sqA * Math.exp(-P.sqT * 8);
  const bob = P.air ? 0 : Math.sin(crank * 2) * POV_BOB, sway = P.air ? 0 : Math.sin(crank) * POV_SWAY;
  const eyeY = y + P.yOff + POV_HEIGHT + bob - Math.max(0, sq) * POV_DIP;
  cam.x = x; cam.lx = x;
  camera.position.set(x + sway, eyeY, -(s - POV_BACK));
  if (shake > 0) { camera.position.x += (rand() - 0.5) * shake; camera.position.y += (rand() - 0.5) * shake; shake = Math.max(0, shake - dt * 2); }
  let toward = 0;
  if (P.t < 1) { toward = (laneX(P.lane, s + 12) - x) * POV_LOOK_LANE; }
  const up = P.air ? Math.max(-1, Math.min(1.5, P.vy * POV_LOOK_UP)) : 0;
  P.lookX += (toward - P.lookX) * smooth(dt, 8);
  camera.lookAt(x + P.lookX, y + POV_HEIGHT - 2.2 + up, -(s + 12));
  camera.rotateZ(P.lean * POV_ROLL);
  if (hurt("head")) { camera.rotateZ(Math.sin(runT * 1.7) * 0.025); }
  const fov = POV_FOV[camera.aspect < 1 ? 0 : 1] + (P.v - 9) * POV_FOV_KICK;
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 2); camera.near = POV_NEAR; camera.updateProjectionMatrix();
  groundPlane.position.z = -s;
  rider.visible = false;
  poseFirstPerson(x, y, s);
}
function poseFirstPerson(x, y, s) {   // the first-person bike follows the body (not the bobbing head); the slung arm comes off the bar
  const u = fp.userData;
  fp.visible = true;
  fp.position.set(x, y + P.yOff + POV_HEIGHT, -(s - POV_BACK)); fp.rotation.set(P.pitch, 0, P.lean);
  u.wheel.rotation.x = -P.s / (BIKE.r * 0.85);
  u.hands[1].visible = !hurt("arm");
  let near = null, pressure = 0;
  for (const c of passers) {
    const back = P.s - c.s;
    if (back > 0 && back < MIRROR_RANGE && (!near || back < P.s - near.s)) { near = c; }
    pressure = Math.max(pressure, c.pressure || 0);
  }
  let frame = MIRROR_FRAME[0];
  if (near) { frame = MIRROR_FRAME[1]; }
  if (pressure > 0.5) { frame = MIRROR_FRAME[2]; }
  u.frame.material.color.setHex(frame);
  u.mirrorOn = near !== null;
}
function renderMirror() {   // what's behind you, small, only when a car is there
  const u = fp.userData;
  if (!fp.visible || !u.mirrorOn) { return; }
  u.frame.getWorldPosition(u.mirrorCam.position);
  u.mirrorCam.position.y += 0.1;
  u.mirrorCam.lookAt(u.mirrorCam.position.x - 0.4, u.mirrorCam.position.y - 0.6, u.mirrorCam.position.z + 20);
  renderer.setRenderTarget(u.mirrorRT); renderer.render(scene, u.mirrorCam); renderer.setRenderTarget(null);
}
function hideNearCamera() {   // vehicles at the camera (a car passing right under it, the back of a truck) are left out of this frame; not the one you ride, and in POV only one the eye is inside
  const hidden = [], c = camera.position, pov = camMode === "pov" && mode === "ride";
  const check = (mesh, centreS, len, h, half) => {
    if (!mesh.visible || !mesh.parent) { return; }
    const dz = Math.max(0, Math.abs(-c.z - centreS) - len / 2), dx = Math.max(0, Math.abs(c.x - mesh.position.x) - half), dy = Math.max(0, c.y - h);
    const under = P && P.y >= h - 0.3 && Math.abs(P.s - centreS) < len / 2 + 0.5 && Math.abs(P.x - mesh.position.x) < half + 0.3;   // you're on its roof
    if (under) { return; }
    const d = Math.hypot(dx, dy, dz);
    if (d === 0 || (!pov && d < NEAR_HIDE)) { mesh.visible = false; hidden.push(mesh); }
  };
  for (const o of objs) {
    if (TRAFFIC.has(o.kind) || o.kind === "oncoming") { check(o.mesh, o.s + o.len / 2, o.len, o.h, o.kind === "truck" || o.kind === "van" ? 1.25 : 1.0); }
  }
  for (const p of passers) { check(p.mesh, p.s - 2.25, 4.5, 1.5, 1.0); }
  for (const o of scenery) { check(o.mesh, o.s + o.len / 2, o.len, o.len > 6 ? 3.2 : 1.6, o.len > 6 ? 1.3 : 1.0); }
  return hidden;
}
function tallAhead() {   // a van or truck in your lane, close ahead
  for (const o of objs) {
    if (o.h > 2 && o.lane === P.lane && o.s - P.s > 0 && o.s - P.s < 25) { return true; }
  }
  return false;
}
let bodyShown = true;
function showBody(on) {   // in POV the rider's own head and body would fill the screen
  if (on === bodyShown) { return; }
  bodyShown = on;
  for (const m of rider.userData.body) { m.visible = on; }
  rider.userData.head.visible = on && hurt("head");
}
const CAM_BACK = 6.8, ROOF_LIFT = 1.0, ROOF_BACK = 1.6;   // the camera's distance behind the bike; per metre of roof under you, how much higher and further back it goes
const NEAR_HIDE = 1.5;   // a vehicle this close to the camera (or around it) isn't drawn, so it never fills the screen
const CAM_CLEAR = 5.3;   // behind the bike: raised dots nearer the camera than this fade, so nothing hides the rider
const CAMS = [["behind", "Behind", "straight behind the bike"], ["chase", "Chase", "a little to the side, swinging with you"], ["pov", "POV", "through the rider's eyes"]];
const POV_HEIGHT = 1.42, POV_BACK = 1.05;   // eye height; set back over the saddle so the bars and hands show at the bottom
const POV_FOV = [90, 80], POV_FOV_KICK = 0.8, POV_NEAR = 0.05, FAR_NEAR = 0.3;   // portrait / landscape field of view, more with speed; near plane in POV (the bars are close)
const POV_LOOK_LANE = 1.4, POV_LOOK_UP = 0.09, POV_DIP = 0.25, POV_BOB = 0.022, POV_SWAY = 0.012, POV_ROLL = 0.8;
const MIRROR_RES = [192, 120], MIRROR_RANGE = 45, MIRROR_FRAME = [0x15171a, 0xe0a030, 0xd8342c];   // the bar-end mirror: render size, and how far back a car has to be to show in it
// the first-person bike, in the rider's frame with the eyes at the origin: bars, stem, grips, forearms and gloves, fork and front wheel, a mirror
function makeFirstPerson() {
  const g = new THREE.Group(), steel = mat(0x30343a), grip = mat(0x15171a), sleeve = mat(0x2f5674), cuff = mat(0x1b1e22), glove = mat(0x26292e), tyre = mat(0x101113);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.6, 10), steel); bar.rotation.z = Math.PI / 2; bar.position.set(0, -0.43, -0.56); g.add(bar);
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.14), steel); stem.position.set(0, -0.45, -0.62); stem.rotation.x = 0.35; g.add(stem);
  const steerer = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 10), steel); steerer.position.set(0, -0.55, -0.68); steerer.rotation.x = -0.3; g.add(steerer);
  const hands = [];
  for (const side of [-1, 1]) {
    const gp = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 10), grip); gp.rotation.z = Math.PI / 2; gp.position.set(side * 0.25, -0.43, -0.56); g.add(gp);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.01, 0.02), steel); lever.position.set(side * 0.2, -0.43, -0.6); lever.rotation.y = side * 0.25; g.add(lever);
    const arm = new THREE.Group(); g.add(arm);
    const hand = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.1, 8), glove); hand.rotation.z = Math.PI / 2; hand.position.set(side * 0.25, -0.425, -0.56); arm.add(hand);   // a gloved fist round the grip
    const from = new THREE.Vector3(side * 0.3, -0.72, -0.12), wrist = new THREE.Vector3(side * 0.255, -0.45, -0.49), to = new THREE.Vector3(side * 0.25, -0.43, -0.53);
    arm.add(tube(from, wrist, 0.036, sleeve), tube(wrist, to, 0.03, cuff));
    hands.push(arm);
  }
  const fork = new THREE.Group(); fork.position.set(0, -0.6, -1.02); g.add(fork);
  for (const side of [-1, 1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.55, 0.022), steel); leg.position.set(side * 0.05, -0.27, -0.08); leg.rotation.x = 0.28; fork.add(leg); }
  const wheel = new THREE.Group(); wheel.position.set(0, -1.08, -1.22); g.add(wheel);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.038, 6, 26), tyre); rim.rotation.y = Math.PI / 2; wheel.add(rim);
  const spokes = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.56, 0.02), mat(0xb8bec7)); wheel.add(spokes);
  const spokes2 = spokes.clone(); spokes2.rotation.x = Math.PI / 2; wheel.add(spokes2);
  const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.12), steel); stalk.position.set(-0.37, -0.38, -0.56); stalk.rotation.x = 0.9; g.add(stalk);
  const mirrorRT = new THREE.WebGLRenderTarget(MIRROR_RES[0], MIRROR_RES[1]);
  const frame = new THREE.Mesh(new THREE.CircleGeometry(0.062, 20), new THREE.MeshBasicMaterial({ color: 0x15171a })); frame.position.set(-0.38, -0.32, -0.6); frame.rotation.y = 0.2; g.add(frame);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.055, 20), new THREE.MeshBasicMaterial({ map: mirrorRT.texture })); glass.position.set(0, 0, 0.002); glass.scale.x = -1; frame.add(glass);
  g.visible = false; scene.add(g);
  g.userData = { hands, wheel, frame, glass, mirrorRT, mirrorCam: new THREE.PerspectiveCamera(42, MIRROR_RES[0] / MIRROR_RES[1], 0.5, 120) };
  return g;
}
const fp = makeFirstPerson();
let camMode = CAMS.some((c) => c[0] === store.get("dash-cam", "")) ? store.get("dash-cam", "") : "behind";
function setCam(v) {
  camMode = v; store.set("dash-cam", v); paintSettings();
  const entry = CAMS.find((c) => c[0] === v);
  showNote("Camera · " + entry[1], entry[2]);
}
function nextCam() { const i = CAMS.findIndex((c) => c[0] === camMode); setCam(CAMS[(i + 1) % CAMS.length][0]); }

// ---------------------------------------------------------------- crash replay: the last few seconds again, slowly, from the side
const REC_KEEP = 5, REPLAY_BEFORE = 1.6, REPLAY_AFTER = 1.7, REC_STRIDE = 10;   // seconds of game time; floats per mesh per frame
const rec = { frames: [], t: 0, crashT: -1 };
let replay = null;
const _rv = new THREE.Vector3(), _rq = new THREE.Quaternion(), _rf = new THREE.Vector3(), _rw = new THREE.Vector3(), _rl = new THREE.Vector3();
function recordFrame(dt) {   // every moving thing's transform this frame; frames older than REC_KEEP fall off the front
  if (rec.crashT >= 0 && rec.t > rec.crashT + REPLAY_AFTER) return;
  rec.t += dt;
  const list = [];
  if (rider.visible) list.push(rider);
  for (const o of objs) {
    if (!o.dead && (o.speed || o.kind === "door" || o.kind === "person" || SMASH.has(o.kind))) list.push(o.mesh);
  }
  for (const c of passers) list.push(c.mesh);
  for (const o of scenery) list.push(o.mesh);
  for (const f of fx) list.push(f.m);
  if (rag) {
    for (const b of rag.bones) list.push(b.m);
    list.push(rag.torso, rag.head, rag.pack);
  }
  const data = new Float32Array(list.length * REC_STRIDE);
  for (let i = 0; i < list.length; i++) {
    const m = list[i], k = i * REC_STRIDE;
    m.position.toArray(data, k); m.quaternion.toArray(data, k + 3); m.scale.toArray(data, k + 7);
  }
  const focus = rag ? rag.pts.pelvis : rider.position;
  rec.frames.push({ t: rec.t, list, data, index: null, focus: [focus.x, focus.y, focus.z] });
  if (rec.crashT < 0) {
    while (rec.frames.length > 2 && rec.frames[0].t < rec.t - REC_KEEP) rec.frames.shift();
  }
}
function finishCrash() {
  if (P.noOver || mode !== "crash") return;
  if (rec.crashT < 0 || rec.frames.length < 10) { afterCrash(); return; }
  startReplay();
}
function skipCrash() {   // a key during the tumble: play the tumble out at once (the judges see all of it), no replay
  for (let k = 0; k < 600 && rag && !rag.over; k++) { stepRagdoll(rag, 1 / 60); }
  $("topbar").hidden = true; $("room").hidden = true; $("event").hidden = true; clearPop();
  afterCrash();
}
function afterCrash() {   // one life: the attempt is over
  endAttempt();
}
function startReplay() {
  const all = new Map();
  for (const f of rec.frames) {
    for (const m of f.list) {
      if (!all.has(m)) all.set(m, { inScene: !!m.parent, visible: m.visible, pos: m.position.clone(), quat: m.quaternion.clone(), scale: m.scale.clone() });
    }
  }
  for (const m of all.keys()) {
    if (!m.parent) scene.add(m);
  }
  const t0 = Math.max(rec.frames[0].t, rec.crashT - REPLAY_BEFORE), t1 = Math.min(rec.frames[rec.frames.length - 1].t, rec.crashT + REPLAY_AFTER);
  replay = { t: t0, t0, end: t1, i: 0, all, boomed: false, cam: null, look: null };
  mode = "replay";
  $("topbar").hidden = true; $("room").hidden = true; $("event").hidden = true; clearPop();
  $("replay").hidden = false; $("replayHit").textContent = hitName(P.hitBy);
  showReplayFrame(0);
}
function updateReplay(dt) {
  const R = replay, near = Math.min(1, Math.abs(R.t - rec.crashT) / 0.8);
  R.t += dt * (0.35 + 0.45 * near * near * (3 - 2 * near));   // slowest right at the moment of the crash
  if (!R.boomed && R.t >= rec.crashT) { R.boomed = true; sfx("crash"); }
  if (R.t >= R.end) { endReplay(); return; }
  showReplayFrame(dt);
}
function showReplayFrame(dt) {
  const R = replay, F = rec.frames;
  while (R.i < F.length - 2 && F[R.i + 1].t <= R.t) R.i++;
  const A = F[R.i], B = F[Math.min(F.length - 1, R.i + 1)];
  const f = B.t > A.t ? Math.max(0, Math.min(1, (R.t - A.t) / (B.t - A.t))) : 0;
  if (!B.index) {
    B.index = new Map();
    for (let i = 0; i < B.list.length; i++) B.index.set(B.list[i], i);
  }
  for (const m of R.all.keys()) m.visible = false;
  for (let i = 0; i < A.list.length; i++) {
    const m = A.list[i], a = i * REC_STRIDE, j = B.index.get(m);
    m.visible = true;
    m.position.fromArray(A.data, a); m.quaternion.fromArray(A.data, a + 3); m.scale.fromArray(A.data, a + 7);
    if (j === undefined) continue;
    const b = j * REC_STRIDE;
    m.position.lerp(_rv.fromArray(B.data, b), f);
    m.quaternion.slerp(_rq.fromArray(B.data, b + 3), f);
    m.scale.lerp(_rv.fromArray(B.data, b + 7), f);
  }
  _rf.fromArray(A.focus).lerp(_rv.fromArray(B.focus), f);
  // the camera swings round the left side from behind to side-on, above the roofs of the oncoming cars
  const a = -1.1 + 1.3 * (R.t - R.t0) / Math.max(0.1, R.end - R.t0), d = 6.5;
  const want = _rw.set(_rf.x - d * Math.cos(a), 3.0 + _rf.y * 0.5, _rf.z - d * Math.sin(a));
  const look = _rl.set(_rf.x, Math.max(0.5, _rf.y + 0.4), _rf.z);
  if (!R.cam) { R.cam = want.clone(); R.look = look.clone(); }
  R.cam.lerp(want, smooth(dt, 6)); R.look.lerp(look, smooth(dt, 8));
  camera.position.copy(R.cam); camera.lookAt(R.look);
  DOT_SHARED.uClear.value = R.cam.distanceTo(R.look) - 1.5;
  for (const m of A.list) {   // the replay camera sits over the oncoming lane: cars that would drive through it aren't shown
    if (m.userData.oncoming && Math.abs(m.position.z - R.cam.z) < 6) m.visible = false;
  }
  camera.fov += (52 - camera.fov) * smooth(dt, 3); camera.updateProjectionMatrix();
  groundPlane.position.z = _rf.z;
}
function endReplay() {
  if (mode !== "replay") return;
  for (const [m, st] of replay.all) {
    m.visible = st.visible; m.position.copy(st.pos); m.quaternion.copy(st.quat); m.scale.copy(st.scale);
    if (!st.inScene) scene.remove(m);
  }
  replay = null; rec.frames = [];
  $("replay").hidden = true;
  afterCrash();
}
