// core: shared helpers (seeded random, storage), the renderer, scene and camera, game-wide constants and state, reset
"use strict";

const $ = (id) => document.getElementById(id);
const MENU_HTML = $("card").innerHTML;   // the start card, put back by showMenu
let rand = Math.random;   // seeded for levels, the daily street and practice, so a retry gets the same street
function seedRandom(seed) {   // mulberry32: small, fast, and the same numbers in every browser
  let a = seed >>> 0;
  rand = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 16777619); }
  return h >>> 0;
}
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
                set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };

// ---------------------------------------------------------------- scene
// quality: Auto starts low on phones and steps down by itself if the frame rate stays under 50; High and Low are fixed.
// Low: one pixel per CSS pixel, no antialiasing, every 2nd or 3rd dot (about 250k a block), only the block you're on and the next keep dots,
// smaller largest dots, fewer people on the sidewalks
const QUALITIES = [["auto", "Auto"], ["high", "High"], ["low", "Low"]];
const LOW_DOTS = 250000, LOW_MAX_PX = 6, LOW_DOT_GROW = 1.3, LOW_WALKERS = 1.8, HIGH_PIXEL_RATIO = 1.5;
const SLOW_FPS = 50, SLOW_WINDOW = 3;   // Auto steps down when a ride stays under this many frames a second for this many seconds
const PHONE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820);
let quality = QUALITIES.some((q) => q[0] === store.get("dash-quality", "")) ? store.get("dash-quality", "") : "auto";
let low = quality === "low" || (quality === "auto" && PHONE);
const renderer = new THREE.WebGLRenderer({ canvas: document.createElement("canvas"), antialias: !low });
document.body.prepend(renderer.domElement);
renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio || 1, HIGH_PIXEL_RATIO));
const scene = new THREE.Scene();
const SKY = new THREE.Color(0xcfe6ff);
scene.background = SKY; scene.fog = new THREE.Fog(SKY, 70, 190);
const camera = new THREE.PerspectiveCamera(70, 1, 0.3, 400);
scene.add(new THREE.HemisphereLight(0xcfe6ff, 0xb8a88a, 0.85));
const sun = new THREE.DirectionalLight(0xfff4e0, 0.9); sun.position.set(-6, 10, 3); scene.add(sun);

// ---------------------------------------------------------------- state
// jump: quick rise, a little hang at the top, faster fall. ~0.93 s in the air, peak ~2.15 m:
// clears cones, bins and doors, reaches car roofs, but not a truck roof (3.4 m, needs 2.4 m) from the street
const JUMP = 9.3, G_UP = 21, G_DOWN = 34, HANG_V = 2.2, HANG_G = 0.55, DROP_V = -15;
const JUMP_BUFFER = 0.14, COYOTE = 0.1;   // a jump pressed a little early still happens; so does one a little late off a roof edge
const LANE_TIME = 0.16, BUMP_GRACE = 0.3, STEP = 1 / 120;
const CRASH_SKIP = 900, CARD_LOCK = 300;   // milliseconds after a crash before a key skips the tumble and replay; after a card shows before a key leaves it
const NOT_ANY_KEY = ["KeyM", "KeyV", "KeyC", "Escape", "Tab", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight"];
const POP_MIN = 650;   // milliseconds a message stays before the next one may replace it
let crashAt = 0;
const SIDEWALK = -1, SIDE_OFF = 1.0, SIDEWALK_GRACE = 3, SIDEWALK_FINE_EVERY = 0.5;
const KERB_LOOK = 25, KERB_OVER = 0.9;   // how far ahead a kerb hop you asked for waits for a gap; in the air this high you clear a parked car's bonnet
const WALK_OFFS = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.0];   // where the sidewalk line may run, in from the kerb
const WALKER_GAP = [0.5, 1.3], WALKER_GAP_BUSY = 0.6, LEFT_WALK_IN = 1.6, DODGE_CHANCE = 0.5;   // seconds between pedestrians (Chinatown: half that); the far sidewalk's line; how many step aside for you   // the sidewalk: how far in from the kerb you ride, free seconds, then a coin every half second
const WALK = 1.4, CLOSE_CALL = 1.3;
const PASSER_CATCH = 0.3, ROOF_TO_ROOF = 0.6;
const BIKE_HALF = 0.3, CAR_HALF = 0.9;   // half widths, for the gap a close pass shows
const HIT_NAMES = { door: "a car door", passer: "a car from behind", squeeze: "a close pass", oncoming: "an oncoming car", slow: "a slow car", car: "a parked car", van: "a van", truck: "a truck", person: "a person", tree: "a tree", pole: "a pole", bin: "a bin", hydrant: "a hydrant", cones: "cones", boxes: "boxes", barrier: "a barrier" };
const CRASH_LOG = location.hash.startsWith("#bot") || location.hash === "#dev";   // dev only: every crash and bump with its cause in the console
const INJURIES = [["arm", "lost an arm", "a sling"], ["leg", "broke a leg", "a cast"], ["head", "bonked your head", "a bandage"]];   // light crashes, in this order (each resets the street-sense multiplier); one more after these ends the attempt
const HARD_ALWAYS = new Set(["van", "truck", "passer", "oncoming"]), HARD_SPEED = 16, HURT_TIME = 1.5;   // these always end the run; so do cars, bins and barriers at 58 km/h and up; seconds of ghosting after a light crash
const HEAD_ON_COINS = 6, HEAD_ON_REACH = 0.8;   // coins for a hop off an oncoming roof (times the chain); coming down this close above its roof counts as touching it
const TRUCK_REACH = 1.4;   // jumped or dropped from a car roof and still this high: a truck's back is a ledge you pull yourself onto, not a wall   // people walk at 1.4 m/s; pass one closer than this for a bonus
const SURF_TIME = 3.5, SURF_COIN_EVERY = 0.5, SURF_X = -0.6;   // riding a car from behind: how long, a coin every half second
const BEHIND_KEEP = 130;   // keep the street and obstacles this far behind you so the crash replay has them
// traffic: every car keeps a safe gap with the intelligent driver model (accelerates smoothly, brakes for the car ahead).
// SF's limit is 25 mph (11 m/s). Middle-lane traffic is held up (35-60% of your speed, never over the limit); oncoming cars come
// in platoons with gaps; each crossing has a signal that stops cars at the block end and lets the queue pull away together;
// a few middle-lane cars indicate and turn right at the next crossing; oncoming buses stop at a stop.
const PASS_EXTRA = 7;   // a car from behind wants to be this much faster than you
const SPEED_LIMIT = 11.2, IDM_A = 1.6, IDM_B = 2.5, IDM_T = 1.2, IDM_S0 = 2.5, IDM_LOOK = 60;
const SIGNAL_CYCLE = 16, SIGNAL_RED = 6, SIGNAL_OFFSET = 4.1, SIGNAL_LOOK = 45;   // seconds; red part of it; shift per crossing; metres before the line a car starts to stop
const SLOW_SHARE = [0.35, 0.6], TURN_SHARE = 0.3, TURN_TIME = 2.2, TURN_WIDE = 9, INDICATE_AT = 40;
const ONCOMING_PLATOON = [2, 5], ONCOMING_HEADWAY = [1.2, 2.0], ONCOMING_GAP = [1.5, 3.5], ONCOMING_V = [9.5, 12];
const BUS_STOP_AHEAD = [40, 80], BUS_DWELL = 6, TRAFFIC = new Set(["slow", "car", "van", "truck"]);
// room to pass (from our street measurements): a legal pass needs 4.55 m of free width (car 1.85 + 0.91 gap + rider 0.79 + 1 m door zone).
// Every half metre of each block carries the scanned free width and a class: 0 a legal pass outside the door zone, 1 only if you ride in it, 2 none.
// Cars from behind keep to it: they wait behind you where there is no legal pass for where you ride, and a few squeeze past anyway.
const PASS_NEED = 4.55, ROOM_BAR_MAX = 7, ROOM_WORDS = ["room to pass", "pass only in the door zone", "no room to pass"], ROOM_CLASS = ["", "amber", "red"];
// The squeeze: on amber a car tailgates while you hold the lane, then overtakes anyway (a CLOSE PASS beside the middle lane; on the
// centre line it clips you). Move into the door zone and it passes safely, but that block's doors get busier. On red any overtake is a
// close pass: hold the centre line and it waits, then HELD YOUR LANE when the street widens. On green cars pass with 3 ft whatever you do.
const HOLD_GAP = 6, TAIL_GAP = 2.2, PRESSURE_AMBER = 2.6, PASS_LOOK = 25, PRESSURE_RED = 1.4, HELD_BASE = 2, HELD_MIN = 1.5;   // metres behind you; seconds until it goes anyway; red: seconds before a squeeze if you're not on the centre line
const CLOSE_PASS_X = 1.65, WIDE_PASS_X = 1.6, IN_AND_OUT_TIME = 2.5, IN_AND_OUT_BONUS = 2, SENSE_MAX = 4;   // how close a close pass comes; how far a green pass swings out; back out of the door zone this soon
const PASSER_EVERY = [1.3, 0.42, 0.38];   // cars from behind come more often where the street is narrow (multiplier on the gap between them)
const DOOR_CRACK = 2.4, DOOR_SWING = 1.25;   // seconds before you reach it that a door cracks open (its edge blinks), then swings wide
const DOOR_ZONE_CHECK = 0.5, DOOR_ZONE_RATE = [0.12, 0.28, 0.28], DOOR_HOT = 1.8, DOOR_AHEAD = [18, 40];   // doors popping up while you ride the door zone: chance per check by class, more the longer you stay
let passers = [], scenery = [], nextPasser = 0, nextOncoming = 0, nextWalker = 0;
let run = null;   // this attempt: what kind, its seed, and what the debrief needs (see start)
let ghostOn = store.get("dash-ghost-on", true);   // Settings: a faint rider for your best go on the same seed
let mode = "menu", P = null, objs = [], coins = [], nextPat = 0, runT = 0, fx = [], slow = 0, shake = 0;
const cam = { x: 0, y: 3.4, lx: 0, ly: 0.9, roof: 0 };
function reset() {
  for (const o of objs) scene.remove(o.mesh); objs = []; coins = [];
  for (const o of passers.concat(scenery)) scene.remove(o.mesh); passers = []; scenery = [];
  for (const q of segs) { scene.remove(q.group); if (q.d.dots) { scene.remove(q.d.dots); } if (q.cross) { scene.remove(q.cross); } } segs = []; laneCache.clear(); rawCache.clear(); clipCache.clear(); walkCache.clear();
  while (segs.length < 3) addSeg();
  P = { s: 6, room: [0, 0, 0], lookX: 0, sense: 1, zoneT: 0, hotBlock: -1, inOutT: 0, lane: 0, prevLane: 0, t: 1, ox: 0, x: 0, y: 0, vy: 0, air: false, v: 9, coins: 0, dist: 0, dead: false,
    jumpBuf: 0, coyote: 0, bumpT: 0, surfX: 0, yOff: 0, lean: 0, pitch: 0, sqA: 0, sqT: 1, hitBy: "", chain: 0, lastRoof: null, headOn: 0, onCar: null, walkT: 0, walkFine: 0, takeoffY: 0, hurts: [], hurtT: 0, wantDown: false, wantUp: false, kerbT: 0, kerbGap: null, kerbText: "", warn: 0 };
  P.x = laneX(0, P.s);
  cam.x = P.x; cam.y = 3.4; cam.lx = P.x; cam.ly = 0.9; cam.roof = 0;
  nextPat = 40; runT = 0; nextPasser = 2; nextOncoming = 1; nextWalker = 0.5;
  rider.visible = true; rider.rotation.set(0, 0, 0); rider.scale.setScalar(0.85);
  for (const [key] of INJURIES) { rider.userData[key].visible = false; }
  $("event").hidden = true;
  rec.frames = []; rec.t = 0; rec.crashT = -1;
}
const ramp = (tau) => 1 - Math.exp(-runT / tau);   // 0 at the start, creeping towards 1: the run gets harder slowly, then more slowly
