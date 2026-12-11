/* street.js - turns measured lidar street data into a clean low-poly daytime street.
 * three.js r128 (global THREE).  Public API (globals):
 *   buildStreet(level)                          -> THREE.Group
 *   makeCarModel(colourHex, length, width, height) -> THREE.Group (1 draw call)
 *   makePersonModel(colourHex)                  -> THREE.Group (1 draw call)
 * World: x = metres right of drive line, y = up (road 0, sidewalk 0.15), z = -s.
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ utils */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function interp(arr, f) {
    var n = arr.length; if (!n) return 0;
    f = clamp(f, 0, n - 1); var i = Math.floor(f); if (i >= n - 1) return arr[n - 1];
    var t = f - i; return arr[i] * (1 - t) + arr[i + 1] * t;
  }
  function col(hex) { var c = new THREE.Color(hex); return [c.r, c.g, c.b]; }
  function mul(c, f) { return [clamp(c[0] * f, 0, 1), clamp(c[1] * f, 0, 1), clamp(c[2] * f, 0, 1)]; }

  /* ------------------------------------------------------- mesh accumulator */
  function MB() { this.p = []; this.n = []; this.c = []; this.u = []; }
  MB.prototype.tri = function (a, b, c, color, hint, ta, tb, tc) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, t;
    if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
      t = b; b = c; c = t; t = tb; tb = tc; tc = t; nx = -nx; ny = -ny; nz = -nz;
    }
    var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
    var V = [a, b, c], T = [ta, tb, tc];
    for (var i = 0; i < 3; i++) {
      this.p.push(V[i][0], V[i][1], V[i][2]);
      this.n.push(nx, ny, nz);
      this.c.push(color[0], color[1], color[2]);
      if (T[i]) this.u.push(T[i][0], T[i][1]); else this.u.push(0, 0);
    }
  };
  MB.prototype.quad = function (a, b, c, d, color, hint, uvs) {
    uvs = uvs || [null, null, null, null];
    this.tri(a, b, c, color, hint, uvs[0], uvs[1], uvs[2]);
    this.tri(a, c, d, color, hint, uvs[0], uvs[2], uvs[3]);
  };
  /* axis aligned box (no bottom face) */
  MB.prototype.box = function (xa, xb, y0, y1, za, zb, color) {
    var x0 = Math.min(xa, xb), x1 = Math.max(xa, xb), z0 = Math.min(za, zb), z1 = Math.max(za, zb);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], color, [1, 0, 0]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, [-1, 0, 0]);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], color, [0, 1, 0]);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, [0, 0, 1]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], color, [0, 0, -1]);
  };
  /* tapered hull: bottom rect (zb0..zb1, +-hwb at y0) -> top rect (zt0..zt1, +-hwt at y1), centred on x=cx */
  MB.prototype.hull = function (cx, y0, y1, zb0, zb1, hwb, zt0, zt1, hwt, color) {
    var b0 = [cx - hwb, y0, zb0], b1 = [cx + hwb, y0, zb0], b2 = [cx + hwb, y0, zb1], b3 = [cx - hwb, y0, zb1];
    var t0 = [cx - hwt, y1, zt0], t1 = [cx + hwt, y1, zt0], t2 = [cx + hwt, y1, zt1], t3 = [cx - hwt, y1, zt1];
    var cen = [cx, (y0 + y1) / 2, (zb0 + zb1 + zt0 + zt1) / 4];
    function h(f) {
      var m = [(f[0][0] + f[1][0] + f[2][0] + f[3][0]) / 4 - cen[0], (f[0][1] + f[1][1] + f[2][1] + f[3][1]) / 4 - cen[1], (f[0][2] + f[1][2] + f[2][2] + f[3][2]) / 4 - cen[2]];
      return m;
    }
    var faces = [[b0, b1, t1, t0], [b2, b3, t3, t2], [b3, b0, t0, t3], [b1, b2, t2, t1], [t0, t1, t2, t3]];
    for (var i = 0; i < faces.length; i++) this.quad(faces[i][0], faces[i][1], faces[i][2], faces[i][3], color, h(faces[i]));
  };
  var _v = new THREE.Vector3(), _n = new THREE.Vector3();
  MB.prototype.geo = function (g, m4, color) {
    if (g.index) g = g.toNonIndexed();
    var pos = g.attributes.position, nor = g.attributes.normal, nm = new THREE.Matrix3().getNormalMatrix(m4);
    for (var i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(m4);
      _n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      this.p.push(_v.x, _v.y, _v.z); this.n.push(_n.x, _n.y, _n.z);
      this.c.push(color[0], color[1], color[2]); this.u.push(0, 0);
    }
  };
  MB.prototype.empty = function () { return this.p.length === 0; };
  MB.prototype.toGeometry = function () {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  };

  var _q = new THREE.Quaternion(), _e = new THREE.Euler(), _P = new THREE.Vector3(), _S = new THREE.Vector3(), _M = new THREE.Matrix4();
  function mat(px, py, pz, sx, sy, sz, rx, ry, rz) {
    _e.set(rx || 0, ry || 0, rz || 0); _q.setFromEuler(_e);
    return new THREE.Matrix4().compose(_P.set(px, py, pz), _q, _S.set(sx, sy, sz));
  }

  /* unit template geometries (never rendered themselves) */
  var G = null;
  function tpl() {
    if (G) return G;
    G = {
      cyl8: new THREE.CylinderGeometry(1, 1, 1, 8, 1, false),
      cyl12: new THREE.CylinderGeometry(1, 1, 1, 12, 1, false),
      ico0: new THREE.IcosahedronGeometry(1, 0),
      ico1: new THREE.IcosahedronGeometry(1, 1)
    };
    return G;
  }
  /* vertical cylinder from base y0 with height h */
  function cylV(b, x, y0, z, r, h, color, seg) { b.geo(seg === 12 ? tpl().cyl12 : tpl().cyl8, mat(x, y0 + h / 2, z, r, h, r), color); }

  /* ------------------------------------------------------- shared materials */
  var MATS = null;
  function maxAniso() { return 4; }
  function makeWindowTexture() {
    var c = document.createElement('canvas'); c.width = 256; c.height = 256;
    var x = c.getContext('2d');
    x.fillStyle = '#f1f1f1'; x.fillRect(0, 0, 256, 256);
    x.fillStyle = 'rgba(0,0,0,0.05)';
    for (var y = 3; y < 256; y += 11) x.fillRect(0, y, 256, 1);        // faint siding lines
    x.fillStyle = 'rgba(0,0,0,0.09)'; x.fillRect(0, 252, 256, 4);      // floor belt shadow
    var wx = 67, ww = 122, wy = 46, wh = 133;
    x.fillStyle = 'rgba(0,0,0,0.20)'; x.fillRect(wx - 11, wy - 15, ww + 22, wh + 36); // soft outline
    x.fillStyle = '#ffffff'; x.fillRect(wx - 9, wy - 13, ww + 18, wh + 24);          // surround
    x.fillStyle = '#ffffff'; x.fillRect(wx - 13, wy - 19, ww + 26, 7);               // lintel
    x.fillStyle = '#ffffff'; x.fillRect(wx - 14, wy + wh + 11, ww + 28, 7);          // sill
    x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(wx - 14, wy + wh + 18, ww + 28, 3);
    var g = x.createLinearGradient(0, wy, 0, wy + wh);
    g.addColorStop(0, '#6f8fa8'); g.addColorStop(0.55, '#3f566b'); g.addColorStop(1, '#2b3a4a');
    x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
    x.fillStyle = 'rgba(255,255,255,0.20)';                                           // reflection
    x.beginPath(); x.moveTo(wx, wy + wh * 0.55); x.lineTo(wx + ww * 0.55, wy); x.lineTo(wx + ww * 0.85, wy); x.lineTo(wx, wy + wh * 0.85); x.fill();
    x.fillStyle = '#ffffff';                                                           // sashes
    x.fillRect(wx + ww / 2 - 3, wy, 6, wh); x.fillRect(wx, wy + wh * 0.46, ww, 6);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso();
    return t;
  }
  function makeWalkTexture() {
    var c = document.createElement('canvas'); c.width = 128; c.height = 128;
    var x = c.getContext('2d'), r = mulberry32(7);
    x.fillStyle = '#d3cdc1'; x.fillRect(0, 0, 128, 128);
    for (var i = 0; i < 260; i++) { x.fillStyle = 'rgba(' + (r() < 0.5 ? '0,0,0' : '255,255,255') + ',' + (0.03 + r() * 0.04) + ')'; x.fillRect(r() * 128, r() * 128, 2 + r() * 3, 2 + r() * 3); }
    x.fillStyle = '#a8a195'; x.fillRect(0, 0, 128, 3); x.fillRect(0, 0, 3, 128);
    x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(0, 3, 128, 1); x.fillRect(3, 0, 1, 128);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso();
    return t;
  }
  function mats() {
    if (MATS) return MATS;
    MATS = {
      plain: new THREE.MeshLambertMaterial({ vertexColors: true }),
      win: new THREE.MeshLambertMaterial({ vertexColors: true, map: makeWindowTexture() }),
      walk: new THREE.MeshLambertMaterial({ color: 0xffffff, map: makeWalkTexture() }),
      mark: new THREE.MeshLambertMaterial({ color: 0xe8b923, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      ground: new THREE.MeshLambertMaterial({ color: 0xb3ad9f, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 6 }),
      car: new THREE.MeshLambertMaterial({ vertexColors: true }),
      person: new THREE.MeshLambertMaterial({ vertexColors: true })
    };
    return MATS;
  }

  /* ================================================================== CARS */
  function makeCarModel(colourHex, length, width, height) {
    var L = length || 4.5, W = width || 1.8, H = height || 1.5;
    var body = col(colourHex === undefined ? 0xc0c0c0 : colourHex);
    var glass = col(0x1c2833), dark = col(0x23262b), tyre = col(0x17181a), hub = col(0x9aa0a6);
    var headC = col(0xfff3c4), tailC = col(0xc4161c), roofC = mul(body, 1.06);
    var b = new MB(), hw = W / 2, truck = L > 6.5;
    var wr = truck ? 0.46 : Math.min(0.36, H * 0.26);
    var y0 = wr * 0.72;

    // soft ground shadow (opaque, slightly darker than asphalt)
    b.quad([-hw - 0.12, 0.02, -L / 2 - 0.12], [hw + 0.12, 0.02, -L / 2 - 0.12], [hw + 0.12, 0.02, L / 2 + 0.12], [-hw - 0.12, 0.02, L / 2 + 0.12], col(0x2a2d33), [0, 1, 0]);

    var frontZ, backZ; // z of front/back face at light height, filled below
    if (!truck) {
      var yb = clamp(H * 0.56, y0 + 0.45, 1.05);
      b.hull(0, y0, yb, -L / 2, L / 2, hw * 0.99, -L / 2 + 0.30, L / 2 - 0.16, hw * 0.92, body);
      var suv = H > 1.75;
      var cb0 = -L * 0.20, cb1 = L * (suv ? 0.44 : 0.34), ct0 = -L * 0.06, ct1 = L * (suv ? 0.40 : 0.24);
      var ytop = H - 0.07;
      b.hull(0, yb, ytop, cb0, cb1, hw * 0.88, ct0, ct1, hw * 0.80, glass);
      b.hull(0, ytop - 0.01, H, ct0 - 0.04, ct1 + 0.04, hw * 0.82, ct0 - 0.02, ct1 + 0.02, hw * 0.76, roofC);
      // bumpers
      b.box(-hw * 0.97, hw * 0.97, y0, y0 + 0.26, -L / 2 - 0.05, -L / 2 + 0.22, dark);
      b.box(-hw * 0.97, hw * 0.97, y0, y0 + 0.26, L / 2 - 0.22, L / 2 + 0.05, dark);
      var fz = function (y) { return -L / 2 + 0.30 * (y - y0) / (yb - y0); };
      var bz = function (y) { return L / 2 - 0.16 * (y - y0) / (yb - y0); };
      var ly = yb - 0.20;
      b.box(-hw * 0.82, -hw * 0.42, ly, ly + 0.11, fz(ly) - 0.05, fz(ly) + 0.1, headC);
      b.box(hw * 0.42, hw * 0.82, ly, ly + 0.11, fz(ly) - 0.05, fz(ly) + 0.1, headC);
      b.box(-hw * 0.36, hw * 0.36, ly - 0.02, ly + 0.09, fz(ly) - 0.04, fz(ly) + 0.1, dark);
      b.box(-hw * 0.86, -hw * 0.46, ly, ly + 0.12, bz(ly) - 0.1, bz(ly) + 0.05, tailC);
      b.box(hw * 0.46, hw * 0.86, ly, ly + 0.12, bz(ly) - 0.1, bz(ly) + 0.05, tailC);
      var axles = [-L * 0.31, L * 0.30];
    } else {
      var cabL = 2.1, cabTop = Math.min(H, 2.3) * 0.86;
      var cs = col(colourHex === undefined ? 0xffffff : colourHex);
      b.box(-hw * 0.96, hw * 0.96, y0 * 0.7, y0 + 0.28, -L / 2 + 0.05, L / 2 - 0.05, dark);            // chassis
      b.hull(0, y0, cabTop, -L / 2, -L / 2 + cabL, hw * 0.97, -L / 2 + 0.45, -L / 2 + cabL, hw * 0.94, mul(cs, 0.97));
      var f = function (y) { return (y - y0) / (cabTop - y0); };
      var wy0 = cabTop * 0.56, wy1 = cabTop - 0.12;
      var zf0 = -L / 2 + 0.45 * f(wy0) - 0.03, zf1 = -L / 2 + 0.45 * f(wy1) - 0.03;
      b.hull(0, wy0, wy1, zf0, zf0 + 0.5, hw * 0.80, zf1, zf1 + 0.5, hw * 0.80, glass);               // windscreen
      b.box(hw * 0.94, hw * 0.99, wy0, wy1, -L / 2 + 0.75, -L / 2 + 1.7, glass);                       // side windows
      b.box(-hw * 0.99, -hw * 0.94, wy0, wy1, -L / 2 + 0.75, -L / 2 + 1.7, glass);
      b.box(-hw * 0.97, hw * 0.97, y0, y0 + 0.28, -L / 2 - 0.06, -L / 2 + 0.2, dark);                  // bumper
      var hy = y0 + 0.42;
      b.box(-hw * 0.85, -hw * 0.5, hy, hy + 0.14, -L / 2 - 0.04, -L / 2 + 0.1, headC);
      b.box(hw * 0.5, hw * 0.85, hy, hy + 0.14, -L / 2 - 0.04, -L / 2 + 0.1, headC);
      b.box(-hw, hw, y0 + 0.2, H, -L / 2 + cabL + 0.08, L / 2, cs);                                      // cargo box
      b.box(-hw * 1.005, hw * 1.005, H - 0.14, H - 0.04, -L / 2 + cabL + 0.08, L / 2, mul(cs, 0.88));   // roof edge band
      b.box(-hw * 0.9, -hw * 0.5, y0 + 0.3, y0 + 0.44, L / 2 - 0.02, L / 2 + 0.05, tailC);
      b.box(hw * 0.5, hw * 0.9, y0 + 0.3, y0 + 0.44, L / 2 - 0.02, L / 2 + 0.05, tailC);
      var axles = [-L / 2 + 1.15, L / 2 - 1.2];
      if (L > 9) axles.push(L / 2 - 2.5);
    }
    // wheels
    for (var a = 0; a < axles.length; a++) for (var s = -1; s <= 1; s += 2) {
      var wx = s * (hw - 0.11);
      b.geo(tpl().cyl12, mat(wx, wr, axles[a], wr, 0.24, wr, 0, 0, Math.PI / 2), tyre);
      b.geo(tpl().cyl8, mat(wx + s * 0.02, wr, axles[a], wr * 0.5, 0.25, wr * 0.5, 0, 0, Math.PI / 2), hub);
    }
    var mesh = new THREE.Mesh(b.toGeometry(), mats().car);
    mesh.name = 'car';
    var g = new THREE.Group(); g.name = 'carModel'; g.add(mesh);
    return g;
  }

  /* ============================================================== PEDESTRIAN */
  function makePersonModel(colourHex) {
    var shirt = col(colourHex === undefined ? 0xd9534f : colourHex);
    var h = hashStr(String(colourHex));
    var skins = [0xf1c8a5, 0xd9a47c, 0xa8744f, 0x7a4e32], hairs = [0x2a2018, 0x4a3020, 0xb88a4a, 0x151515, 0x777777];
    var pants = [0x35405a, 0x4a4a50, 0x6b5a45, 0x2d3b2f];
    var skin = col(skins[h % 4]), hair = col(hairs[(h >> 3) % 5]), trou = col(pants[(h >> 6) % 4]), shoe = col(0x1b1b1d);
    var b = new MB();
    b.box(-0.17, -0.02, 0.07, 0.86, -0.09, 0.08, trou);
    b.box(0.02, 0.17, 0.07, 0.86, -0.09, 0.08, trou);
    b.box(-0.18, -0.02, 0, 0.07, -0.16, 0.09, shoe);
    b.box(0.02, 0.18, 0, 0.07, -0.16, 0.09, shoe);
    b.box(-0.21, 0.21, 0.84, 1.43, -0.12, 0.11, shirt);
    b.box(-0.30, -0.21, 1.12, 1.41, -0.06, 0.07, shirt);   // sleeves
    b.box(0.21, 0.30, 1.12, 1.41, -0.06, 0.07, shirt);
    b.box(-0.30, -0.21, 0.82, 1.12, -0.05, 0.06, skin);    // forearms
    b.box(0.21, 0.30, 0.82, 1.12, -0.05, 0.06, skin);
    b.box(-0.05, 0.05, 1.43, 1.5, -0.04, 0.05, skin);
    b.geo(tpl().ico1, mat(0, 1.59, 0, 0.115, 0.125, 0.115), skin);
    b.geo(tpl().ico1, mat(0, 1.625, 0.025, 0.125, 0.10, 0.125), hair);
    var m = new THREE.Mesh(b.toGeometry(), mats().person);
    var g = new THREE.Group(); g.name = 'person'; g.add(m);
    return g;
  }

  /* ========================================================== STREET BUILDER */
  var WALLS = [0xf0e2bf, 0xb9cba9, 0xa3b9cd, 0xe9a995, 0xf1dd8c, 0xc7b8d8, 0xf3cba2, 0xb0d8c6];
  var CAR_COLS = [0xf2f2f0, 0x1c1e22, 0xb9bec4, 0x4b4f55, 0xb3262c, 0x1f2f55, 0x214a38, 0xc9b99a, 0xf2f2f0, 0xb9bec4, 0x1c1e22, 0x7d8791];
  var VAN_COLS = [0xf4f4f2, 0xf4f4f2, 0xdcd3bd, 0xb9bec4, 0x2f4a6a];
  var DOORS = [0x7a2f2f, 0x2f4a6a, 0x2f5a45, 0x4a3426, 0x1f2124, 0x8a5a2a];
  var LEAF = [0x5f9d4a, 0x4f8a3f, 0x78b05a, 0x679f52];
  var CH = 40, EXT = 40, DS = 0.5;

  function buildStreet(level, opts) {
    opts = opts || {};
    var EXT = opts.ext != null ? opts.ext : 40;   // road beyond each end (shadows the module default)
    var M = mats();
    var step = level.kerb_step || 0.25, KL = level.kerb_left, KR = level.kerb_right, len = level.length;
    var rng = mulberry32(hashStr(level.name || 'x') ^ (len * 100 | 0));
    var scene = level.scene || {}, buildings = scene.buildings || [], trees = scene.trees || [], poles = scene.poles || [], boxes = scene.boxes || [];
    var warn = { treesMovedOffBuilding: 0, objectsSkippedInsideBuilding: 0, objectsClamped: 0, narrowSidewalk: 0, gapRuns: 0 };

    function kerb(side, s) { return interp(side === 'left' ? KL : KR, s / step); }
    function sgn(side) { return side === 'left' ? -1 : 1; }

    var chunks = {};
    function B(kind, s) {
      var k = Math.floor((s + EXT) / CH);
      var c = chunks[k] || (chunks[k] = { plain: new MB(), win: new MB(), walk: new MB(), mark: new MB() });
      return c[kind];
    }

    /* ---- frontage (building faces) ---- */
    var front = { left: [], right: [] };
    buildings.forEach(function (bd, i) {
      var n = Math.max(2, Math.round((bd.s1 - bd.s0) / step)), sum = 0;
      for (var k = 0; k <= n; k++) sum += kerb(bd.side, bd.s0 + (bd.s1 - bd.s0) * k / n);
      var kc = sum / (n + 1), xf = kc + bd.off;
      var h = bd.h, r = mulberry32(i * 7919 + 13)();
      if (h >= 8.5) h = 10 + r * 4;
      front[bd.side].push({ b: bd, xf: xf, h: h, idx: i });
    });
    function frontAt(side, s) {
      var best = null, a = front[side];
      for (var i = 0; i < a.length; i++) if (s >= a[i].b.s0 - 1e-6 && s < a[i].b.s1 - 1e-6) { if (!best || a[i].xf < best.xf) best = a[i]; }
      return best;
    }
    function faceDist(side, s) { var f = frontAt(side, s); return f ? f.xf : kerb(side, s) + 3.0; }

    /* ---- road, kerb, sidewalk ---- */
    var roadC = col(0x3d4148), kFace = col(0xc4beb1), kTop = col(0xece7dc), UP = [0, 1, 0];
    var s0g = -EXT, s1g = len + EXT, nS = Math.ceil((s1g - s0g) / DS);
    var gapRuns = { left: [], right: [] }, runOpen = { left: null, right: null };
    for (var k = 0; k < nS; k++) {
      var sa = s0g + k * DS, sb = Math.min(sa + DS, s1g), sm = (sa + sb) / 2;
      var pb = B('plain', sm);
      var la = -kerb('left', sa), lb = -kerb('left', sb), ra = kerb('right', sa), rb = kerb('right', sb);
      for (var c = 0; c < 3; c++) {
        var fa = c / 3, fb = (c + 1) / 3;
        var jit = 1 + (rng() - 0.5) * 0.035 + (c === 1 ? 0.01 : 0);
        pb.quad([la + (ra - la) * fa, 0, -sa], [la + (ra - la) * fb, 0, -sa], [lb + (rb - lb) * fb, 0, -sb], [lb + (rb - lb) * fa, 0, -sb], mul(roadC, jit), UP);
      }
      ['left', 'right'].forEach(function (side) {
        var sg = sgn(side), ka = kerb(side, sa), kb = kerb(side, sb);
        // kerb face + top
        pb.quad([sg * ka, 0, -sa], [sg * kb, 0, -sb], [sg * kb, 0.15, -sb], [sg * ka, 0.15, -sa], kFace, [-sg, 0, 0]);
        pb.quad([sg * ka, 0.15, -sa], [sg * kb, 0.15, -sb], [sg * (kb + 0.2), 0.15, -sb], [sg * (ka + 0.2), 0.15, -sa], kTop, UP);
        // sidewalk
        var f = frontAt(side, sm), o0, o1;
        if (f) { o0 = o1 = f.xf; runOpen[side] = null; }
        else {
          o0 = ka + 3.0; o1 = kb + 3.0;
          var ro = runOpen[side];
          if (!ro) { ro = { sa: sa, sb: sb }; runOpen[side] = ro; gapRuns[side].push(ro); } else ro.sb = sb;
        }
        var i0 = ka + 0.2, i1 = kb + 0.2;
        if (o0 < i0 + 0.1) { o0 = i0 + 0.1; warn.narrowSidewalk++; }
        if (o1 < i1 + 0.1) o1 = i1 + 0.1;
        B('walk', sm).quad([sg * i0, 0.15, -sa], [sg * o0, 0.15, -sa], [sg * o1, 0.15, -sb], [sg * i1, 0.15, -sb], [1, 1, 1], UP,
          [[sa / 1.5, i0 / 1.5], [sa / 1.5, o0 / 1.5], [sb / 1.5, o1 / 1.5], [sb / 1.5, i1 / 1.5]]);
      });
    }

    /* ---- gaps between buildings: garage wall / low wall ---- */
    ['left', 'right'].forEach(function (side) {
      var sg = sgn(side);
      gapRuns[side].forEach(function (run) {
        warn.gapRuns++;
        var inLen = Math.min(run.sb, len) - Math.max(run.sa, 0);
        var big = inLen > 14, wh = big ? 1.1 : 2.7;
        var wallC = big ? col(0xa9a396) : col(0x9a8d80), capC = col(0xe2ddd1), seamC = col(0x6f665d);
        var n = Math.max(1, Math.round((run.sb - run.sa) / DS));
        for (var k = 0; k < n; k++) {
          var sa = run.sa + (run.sb - run.sa) * k / n, sb = run.sa + (run.sb - run.sa) * (k + 1) / n, sm = (sa + sb) / 2;
          var d0 = kerb(side, sa) + 3.0, d1 = kerb(side, sb) + 3.0, b = B('plain', sm);
          b.quad([sg * d0, 0, -sa], [sg * d1, 0, -sb], [sg * d1, wh, -sb], [sg * d0, wh, -sa], wallC, [-sg, 0, 0]);
          b.quad([sg * d0, wh + 0.03, -sa], [sg * d1, wh + 0.03, -sb], [sg * (d1 + 0.3), wh + 0.03, -sb], [sg * (d0 + 0.3), wh + 0.03, -sa], capC, UP);
          b.quad([sg * (d0 + 0.3), 0, -sa], [sg * (d1 + 0.3), 0, -sb], [sg * (d1 + 0.3), wh + 0.03, -sb], [sg * (d0 + 0.3), wh + 0.03, -sa], wallC, [sg, 0, 0]);
        }
        if (!big) for (var s = run.sa + 1.2; s < run.sb - 0.4; s += 2.4) { // garage-door seams
          var d = kerb(side, s) + 3.0, bb = B('plain', s);
          bb.box(sg * (d - 0.02), sg * d, 0, wh, -(s - 0.03), -(s + 0.03), seamC);
        }
      });
    });

    /* ---- buildings ---- */
    var lastWall = -1;
    var seqCol = { left: -1, right: -1 };
    ['left', 'right'].forEach(function (side) {
      front[side].sort(function (a, b) { return a.b.s0 - b.b.s0; });
      var sg = sgn(side);
      front[side].forEach(function (f, ii) {
        var bd = f.b, r = mulberry32(f.idx * 104729 + 5), xf = f.xf, h = f.h, depth = 8, xo = xf + depth;
        var ci; do { ci = Math.floor(r() * WALLS.length); } while (ci === seqCol[side]); seqCol[side] = ci;
        var wall = col(WALLS[ci]), wallSide = mul(wall, 0.9), white = col(0xf6f3ec);
        var sm = (bd.s0 + bd.s1) / 2, pb = B('plain', sm), wb = B('win', sm), len2 = bd.s1 - bd.s0;
        var nb = Math.max(1, Math.round(len2 / 2.5)), nf = Math.max(1, Math.round(h / 3.0));
        var hintF = [-sg, 0, 0];
        wb.quad([sg * xf, 0, -bd.s0], [sg * xf, 0, -bd.s1], [sg * xf, h, -bd.s1], [sg * xf, h, -bd.s0], wall, hintF,
          [[0, 0], [nb, 0], [nb, nf], [0, nf]]);
        // sides + roof
        pb.quad([sg * xf, 0, -bd.s0], [sg * xo, 0, -bd.s0], [sg * xo, h, -bd.s0], [sg * xf, h, -bd.s0], wallSide, [0, 0, 1]);
        pb.quad([sg * xf, 0, -bd.s1], [sg * xo, 0, -bd.s1], [sg * xo, h, -bd.s1], [sg * xf, h, -bd.s1], wallSide, [0, 0, -1]);
        pb.quad([sg * xf, h, -bd.s0], [sg * xo, h, -bd.s0], [sg * xo, h, -bd.s1], [sg * xf, h, -bd.s1], col(0x8a8782), UP);
        // cornice + plinth + floor bands
        pb.box(sg * (xf - 0.32), sg * (xf + 0.05), h - 0.12, h + 0.3, -(bd.s0 - 0.04), -(bd.s1 + 0.04), white);
        pb.box(sg * (xf - 0.06), sg * (xf + 0.02), 0.15, 0.6, -bd.s0, -bd.s1, mul(wall, 0.78));
        for (var fl = 1; fl < nf; fl++) pb.box(sg * (xf - 0.05), sg * (xf + 0.02), fl * h / nf - 0.07, fl * h / nf + 0.07, -bd.s0, -bd.s1, white);
        // door + steps
        if (nb >= 2 && r() < 0.65) {
          var kk = 1 + Math.floor(r() * (nb - 1)), zc = -(bd.s0 + kk * len2 / nb);
          var swW = xf - (kerb(side, sm) + 0.2), steps = swW >= 1.8, base = steps ? 0.45 : 0.15, dc = col(DOORS[Math.floor(r() * DOORS.length)]);
          pb.box(sg * (xf - 0.045), sg * xf, base, base + 2.25, zc - 0.55, zc + 0.55, white);
          pb.box(sg * (xf - 0.085), sg * (xf - 0.045), base, base + 2.12, zc - 0.45, zc + 0.45, dc);
          pb.box(sg * (xf - 0.1), sg * (xf - 0.085), base + 1.0, base + 1.07, zc + 0.3, zc + 0.36, col(0xd9b650)); // handle
          if (steps) {
            var sc = col(0xd2cdc1);
            pb.box(sg * (xf - 0.38), sg * xf, 0.15, 0.45, zc - 0.8, zc + 0.8, sc);
            pb.box(sg * (xf - 0.76), sg * (xf - 0.38), 0.15, 0.30, zc - 0.75, zc + 0.75, mul(sc, 1.04));
          }
        }
      });
    });

    /* ---- trees ---- */
    trees.forEach(function (t, i) {
      var sg = sgn(t.side), r = mulberry32(i * 31337 + 11), kc = kerb(t.side, t.s), dist = kc + t.off;
      var b = B('plain', t.s), fd = faceDist(t.side, t.s), base = dist > kc ? 0.15 : 0;
      var td = Math.min(dist, Math.max(fd - 0.5, kc + 0.3));
      if (td < dist - 0.01) warn.treesMovedOffBuilding++;
      t.shownOff = td - kc; // where the trunk is drawn, for the game's sidewalk collisions
      var vr = Math.max((t.hi - t.lo) / 2, 0.6 * t.r), cy = t.lo + vr, trunkH = Math.max(cy - base, 0.5);
      cylV(b, sg * td, base, -t.s, 0.13, trunkH, col(0x6b4a30));
      b.geo(tpl().cyl8, mat(sg * td, base + 0.1, -t.s, 0.2, 0.2, 0.2), col(0x6b4a30)); // root flare
      var cx = sg * dist, cz = -t.s;
      b.geo(tpl().ico1, mat(cx, cy, cz, t.r, vr, t.r, 0, r() * 6, 0), col(LEAF[Math.floor(r() * 4)]));
      for (var j = 0; j < 2; j++) {
        var an = r() * 6.28 + j * 3.1, ox = Math.cos(an) * t.r * 0.5, oz = Math.sin(an) * t.r * 0.5;
        b.geo(tpl().ico1, mat(cx + ox, cy + (j ? 0.25 : -0.2) * vr, cz + oz, t.r * 0.7, vr * 0.78, t.r * 0.7, 0, r() * 6, 0), col(LEAF[Math.floor(r() * 4)]));
      }
    });

    /* ---- poles ---- */
    var poleC = col(0x3b3f45), armC = col(0x4a4f55), lampC = col(0xf3edc8);
    poles.forEach(function (p) {
      var sg = sgn(p.side), kc = kerb(p.side, p.s), dist = kc + p.off, fd = faceDist(p.side, p.s);
      if (dist > fd - 0.12) { warn.objectsSkippedInsideBuilding++; p.shownOff = null; return; }
      p.shownOff = p.off;
      var b = B('plain', p.s), base = dist > kc ? 0.15 : 0, x = sg * dist, z = -p.s, top = Math.max(p.h, 0.6);
      cylV(b, x, base, z, 0.05, top, poleC);
      if (p.h > 4) {
        var ex = x - sg * 1.4;
        b.box(x, ex, base + top - 0.16, base + top - 0.08, z - 0.035, z + 0.035, armC);
        b.box(ex - sg * 0.05, ex + sg * 0.32, base + top - 0.2, base + top - 0.1, z - 0.13, z + 0.13, lampC);
      } else if (p.h > 2) {
        b.box(x - sg * 0.07, x - sg * 0.1, base + top - 0.5, base + top, z - 0.24, z + 0.24, col(0x2e7d4f));
      } else if (p.h < 2) {
        b.box(x - 0.08, x + 0.08, base + top - 0.02, base + top + 0.16, z - 0.07, z + 0.07, armC);
      }
    });

    /* ---- small boxes: hydrants and bins ---- */
    var binCols = [col(0x35523f), col(0x4b5058), col(0x2e4a3a), col(0x5a6068)], hydC = col(0xc8312b), hydTop = col(0xe5504a);
    boxes.forEach(function (bx, i) {
      var sg = sgn(bx.side), kc = kerb(bx.side, bx.s), dist = kc + bx.off, fd = faceDist(bx.side, bx.s);
      if (dist - bx.lo / 2 > fd - 0.05) { warn.objectsSkippedInsideBuilding++; bx.shownOff = null; return; }
      if (dist + bx.lo / 2 > fd - 0.05) { dist = fd - 0.05 - bx.lo / 2; warn.objectsClamped++; }
      bx.shownOff = dist - kc;
      var b = B('plain', bx.s), base = dist > kc ? 0.15 : 0, x = sg * dist, z = -bx.s;
      if (bx.h >= 2.1) bx = { ls: bx.ls, lo: bx.lo, h: 1.2 }; // 2.2 m is the scan crop ceiling, not a real height
      if (bx.h < 1.1) {
        var hh = Math.max(bx.h, 0.5);
        cylV(b, x, base, z, 0.15, hh * 0.78, hydC);
        cylV(b, x, base + hh * 0.78, z, 0.12, hh * 0.1, hydTop);
        b.geo(tpl().ico0, mat(x, base + hh * 0.9, z, 0.13, 0.11, 0.13), hydTop);
        b.box(x - 0.2, x + 0.2, base + hh * 0.5, base + hh * 0.62, z - 0.06, z + 0.06, hydC);
        b.box(x - 0.07, x + 0.07, base + hh * 0.42, base + hh * 0.56, z + 0.1, z + 0.2, hydC);
      } else {
        var bc = binCols[i % 4], ls = Math.max(bx.ls, 0.3), lo = Math.max(bx.lo, 0.3);
        b.box(x - lo / 2, x + lo / 2, base, base + bx.h, z - ls / 2, z + ls / 2, bc);
        b.box(x - lo / 2 - 0.03, x + lo / 2 + 0.03, base + bx.h - 0.06, base + bx.h + 0.04, z - ls / 2 - 0.03, z + ls / 2 + 0.03, mul(bc, 1.45));
      }
    });

    /* ---- lane markings (two-way only) ---- */
    if (!level.one_way) {
      var yc = col(0xffffff); // material carries the yellow
      for (var s = 0; s < len; s += 6) {
        var e = Math.min(s + 3, len), nSeg = Math.max(1, Math.round((e - s) / 1));
        for (var q = 0; q < nSeg; q++) {
          var qa = s + (e - s) * q / nSeg, qb = s + (e - s) * (q + 1) / nSeg;
          var xa = (kerb('right', qa) - kerb('left', qa)) / 2, xb = (kerb('right', qb) - kerb('left', qb)) / 2;
          B('mark', qa).quad([xa - 0.06, 0.012, -qa], [xa + 0.06, 0.012, -qa], [xb + 0.06, 0.012, -qb], [xb - 0.06, 0.012, -qb], yc, UP);
        }
      }
    }

    /* ---- assemble group ---- */
    var group = new THREE.Group(); group.name = 'street';
    Object.keys(chunks).forEach(function (k) {
      var c = chunks[k];
      ['plain', 'win', 'walk', 'mark'].forEach(function (kind) {
        if (c[kind].empty()) return;
        var m = new THREE.Mesh(c[kind].toGeometry(), M[kind]); m.name = kind + '_' + k; group.add(m);
      });
    });
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), M.ground);
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.04, -len / 2); ground.name = 'ground'; if (opts.ground !== false) group.add(ground);

    /* ---- parked cars ---- */
    (level.cars || []).forEach(function (c, i) {
      var r = mulberry32(i * 2654435 + 99), sg = sgn(c.side);
      var L = Math.max(c.s1 - c.s0, 3.0), W = clamp(c.outer - c.inner, 1.6, 2.2), H = clamp(c.h, 1.3, 2.4);
      if (L < 4) W = Math.min(W, 1.8);
      var sm = (c.s0 + c.s1) / 2, kc = kerb(c.side, sm);
      var raw = c.outer - c.inner, cen = raw > W ? c.outer - W / 2 : (c.inner + c.outer) / 2;
      cen = Math.min(cen, kc - 0.04 - W / 2);
      var palette = L > 6.5 ? VAN_COLS : CAR_COLS;
      var car = makeCarModel(palette[Math.floor(r() * palette.length)], L, W, H);
      car.position.set(sg * cen, 0, -sm);
      if (c.side === 'left') car.rotation.y = Math.PI;
      car.userData.parked = true; car.userData.side = c.side; car.userData.s0 = c.s0; car.userData.s1 = c.s1;
      group.add(car);
    });

    group.userData.warnings = warn;
    group.userData.length = len;
    return group;
  }

  global.buildStreet = buildStreet;
  global.makeCarModel = makeCarModel;
  global.makePersonModel = makePersonModel;
})(typeof window !== 'undefined' ? window : this);
