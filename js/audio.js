// audio: sound effects and the 8-bit music loop
"use strict";

// ---------------------------------------------------------------- sound: effects and an original funky 8-bit loop
// Browsers only let sound start from a click, tap or key press. The context is made (or woken up again) inside every such
// gesture, and a one-sample silent buffer is played there too, which older iOS needs to unlock. On iPhone, Web Audio is
// silenced by the ring/silent switch unless the page asks for "playback" audio.
let AC = null, master = null;
function audio() {
  if (!AC) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try { AC = new Ctx(); } catch (e) { AC = null; return null; }
    if (navigator.audioSession) {
      try { navigator.audioSession.type = "playback"; } catch (e) {}
    }
    const limiter = AC.createDynamicsCompressor();   // everything is louder now: the limiter stops the loud bits clipping
    limiter.threshold.value = -12; limiter.knee.value = 6; limiter.ratio.value = 8; limiter.attack.value = 0.003; limiter.release.value = 0.15;
    limiter.connect(AC.destination);
    master = AC.createGain(); master.gain.value = 1.3; master.connect(limiter);
  }
  if (AC.state !== "running") {
    const p = AC.resume();
    if (p && p.catch) p.catch(() => {});
    const src = AC.createBufferSource();
    src.buffer = AC.createBuffer(1, 1, 22050); src.connect(AC.destination); src.start(0);
  }
  return AC;
}
for (const type of ["pointerdown", "pointerup", "touchend", "keydown", "click"]) addEventListener(type, audio, { capture: true, passive: true });
document.addEventListener("visibilitychange", () => { if (!document.hidden && AC) { audio(); } });
function blip(type, f0, f1, dur, vol, when) {
  if (!AC) return; const t = when || AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
}
let noiseBuf = null;
function hiss(dur, vol, freq, when, type) {
  if (!AC) return; const t = when || AC.currentTime;
  if (!noiseBuf) { noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rand() * 2 - 1; }
  const n = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  n.buffer = noiseBuf; f.type = type || "highpass"; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  n.connect(f).connect(g).connect(master); n.start(t); n.stop(t + dur + 0.02);
}
function sfx(k) {
  if (!AC) return;
  if (k === "coin") { blip("square", 988, 988, 0.06, 0.14); blip("square", 1319, 1319, 0.12, 0.14, AC.currentTime + 0.06); }
  if (k === "jump") blip("square", 300, 760, 0.16, 0.16);
  if (k === "land") { hiss(0.07, 0.6, 900, 0, "lowpass"); blip("triangle", 260, 120, 0.08, 0.25); }
  if (k === "swish") hiss(0.1, 0.35, 2500);
  if (k === "bonk") { blip("square", 240, 110, 0.12, 0.2); hiss(0.06, 0.4, 1200); }
  if (k === "door") { hiss(0.08, 0.7, 1500); blip("triangle", 200, 110, 0.15, 0.3); }
  if (k === "snap") { blip("square", 900, 300, 0.06, 0.25); hiss(0.08, 0.6, 2500); }
  if (k === "boom") { hiss(0.35, 1.0, 500); blip("square", 160, 40, 0.35, 0.3); blip("triangle", 90, 30, 0.4, 0.3); }
  if (k === "honk") { blip("square", 415, 400, 0.3, 0.13); blip("square", 520, 505, 0.3, 0.11); }
  if (k === "crash") { hiss(0.5, 1.0, 900, 0, "lowpass"); blip("sawtooth", 180, 50, 0.5, 0.3); blip("sine", 220, 880, 0.3, 0.2, AC.currentTime + 0.25); }
}
const N = (m) => 440 * Math.pow(2, (m - 69) / 12);
const CALM_TEMPO = 96;
const music = {
  on: store.get("dash-music", true), tempo: 118, step: 0, next: 0, timer: null,
  // E minor funk, 4 bars of 16th notes: Em7 | Em7 | A7 | Bm7-D. Bass: syncopated octave slaps; lead: a short hook every 2 bars.
  bass: [40, 0, 52, 40, 0, 40, 50, 0, 40, 52, 0, 43, 0, 45, 47, 0,  40, 0, 52, 40, 0, 40, 50, 0, 40, 52, 0, 43, 45, 0, 43, 0,
         45, 0, 57, 45, 0, 45, 55, 0, 45, 57, 0, 48, 0, 50, 52, 0,  47, 0, 59, 47, 0, 50, 0, 62, 50, 0, 47, 0, 45, 0, 43, 42],
  lead: [76, 0, 79, 0, 81, 79, 0, 76, 0, 74, 0, 76, 0, 0, 0, 0,  0, 0, 0, 0, 0, 0, 0, 0, 79, 0, 83, 81, 79, 0, 76, 0,
         76, 0, 79, 0, 81, 79, 0, 76, 0, 74, 0, 73, 0, 0, 0, 0,  71, 0, 74, 0, 78, 0, 81, 0, 79, 78, 0, 76, 74, 0, 71, 0],
  chord: [[64, 67, 71, 74], [64, 67, 71, 74], [69, 73, 76, 79], [71, 74, 78, 81]],
  start() {
    if (!this.on || !audio() || this.timer) return;
    this.step = 0; this.next = AC.currentTime + 0.05;
    this.timer = setInterval(() => this.schedule(), 25);
  },
  stop() { clearInterval(this.timer); this.timer = null; },
  schedule() {   // riding: the full groove; menu, crash card and settings: a calmer version of the same tune
    const calm = mode !== "ride", sixteenth = 60 / (calm ? CALM_TEMPO : this.tempo) / 4;
    if (this.next < AC.currentTime) this.next = AC.currentTime + 0.02;   // after a background tab or a hiccup: skip, don't play the backlog at once
    while (this.next < AC.currentTime + 0.12) {
      const i = this.step % 64, beat = i % 16, swing = beat % 2 ? sixteenth * 0.18 : 0, t = this.next + swing;
      if (calm) {
        this.calmStep(i, beat, sixteenth, t);
      } else {
        if (beat % 4 === 0 && !(beat === 12 && i % 32 === 28)) { blip("sine", 150, 45, 0.14, 0.32, t); blip("triangle", 900, 200, 0.025, 0.12, t); }   // kick, with a click you hear on a phone
        if (beat === 4 || beat === 12) { hiss(0.12, 0.5, 1800, t); blip("triangle", 220, 180, 0.08, 0.18, t); }      // snare
        if (beat % 2 === 0) hiss(beat % 4 === 2 ? 0.07 : 0.03, 0.2, 7000, t);                                        // hats, open on the off-beat
        if (this.bass[i]) { blip("triangle", N(this.bass[i]), N(this.bass[i]), sixteenth * 0.9, 0.3, t); blip("square", N(this.bass[i] + 12), N(this.bass[i] + 12), sixteenth * 0.7, 0.08, t); }
        if (this.lead[i]) blip("square", N(this.lead[i]), N(this.lead[i]), sixteenth * 1.6, 0.12, t);
        if (beat === 2 || beat === 10) for (const m of this.chord[(i / 16) | 0]) blip("square", N(m), N(m), sixteenth * 0.5, 0.035, t);   // funky chord stabs
      }
      this.next += sixteenth; this.step++;
    }
  },
  calmStep(i, beat, sixteenth, t) {   // soft kick and bass, a held chord, the hook on a mellow sine
    if (beat === 0 || beat === 8) { blip("sine", 120, 45, 0.14, 0.16, t); }
    if (beat % 4 === 2) { hiss(0.025, 0.12, 7000, t); }
    if (this.bass[i] && beat % 4 === 0) { blip("triangle", N(this.bass[i]), N(this.bass[i]), sixteenth * 3.5, 0.22, t); }
    if (beat === 0) {
      for (const m of this.chord[(i / 16) | 0]) { blip("sine", N(m), N(m), sixteenth * 15, 0.03, t); }
    }
    if (this.lead[i] && i % 32 < 16) { blip("sine", N(this.lead[i]), N(this.lead[i]), sixteenth * 2.5, 0.07, t); }
  },
};
addEventListener("pointerdown", startMusicOnce); addEventListener("keydown", startMusicOnce);   // browsers only allow sound after the first tap or key
function startMusicOnce() {
  removeEventListener("pointerdown", startMusicOnce); removeEventListener("keydown", startMusicOnce);
  if (music.on) { audio(); music.start(); }
}
function setMusic(on) { music.on = on; store.set("dash-music", on); if (on) { audio(); music.start(); } else music.stop(); paintSettings(); }
function toggleMusic() { setMusic(!music.on); }
