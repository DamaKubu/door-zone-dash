#!/usr/bin/env python3
"""Print a readable report from a Door Zone Dash play log (Settings -> Play log -> Copy log).

Usage: python3 tools/read_log.py log.txt     or     pbpaste | python3 tools/read_log.py
"""
import json
import sys
from collections import Counter


def load(text):
    start = text.find("{")
    if start < 0:
        sys.exit("no play log found (expected a line starting with '{')")
    summary = text[:start].strip()
    return summary, json.loads(text[start:])


def rows(run, name, keys):
    return [dict(zip(keys[name], r)) for r in run.get(name, [])]


def report_run(n, run, keys):
    dev, end = run["dev"], run.get("end") or {}
    where = run["kind"] + (f" {run['set']} level {run['level'] + 1}" if run["kind"] == "level" else "")
    print(f"\n== run {n}: {where}{' (retry)' if run.get('retry') else ''} · {run['at']}")
    print(f"   device: {dev['screen']} dpr {dev['dpr']} · quality {dev['quality']}{' (low)' if dev['low'] else ''} · camera {dev['camera']} · look {dev['look']}")
    print(f"   gpu: {dev.get('gpu') or '?'}")
    print(f"   ua: {dev['ua']}")
    if end:
        print(f"   end: {end['how']} after {end['ms'] / 1000:.1f} s · {end['dist']} m · {end['coins']} coins · injuries {end['hurts']}")
    else:
        print("   end: still riding when copied")
    fps = rows(run, "fps", keys)
    if fps:
        frames = sum(f["frames"] for f in fps)
        ms = sum(f["frames"] * f["avg_ms"] for f in fps)
        long_frames = sum(f["long"] for f in fps)
        worst = max(fps, key=lambda f: f["max_ms"])
        slow = [f["s"] for f in fps if f["frames"] < 50]
        print(f"   frames: avg {1000 * frames / ms:.0f} fps · p95 {run.get('p95_ms', '?')} ms · {long_frames} long (>33 ms) · worst {worst['max_ms']} ms at {worst['s']} s")
        if slow:
            print(f"   seconds under 50 fps: {len(slow)} (at {', '.join(str(s) for s in slow[:20])}{' ...' if len(slow) > 20 else ''})")
    if run.get("no_dots_s"):
        print(f"   riding without lidar dots: {run['no_dots_s']} s")
    inputs = rows(run, "in", keys)
    if inputs:
        by = Counter((i["src"], i["action"]) for i in inputs)
        outs = Counter(i["outcome"] for i in inputs)
        print("   inputs: " + ", ".join(f"{src} {act} {c}" for (src, act), c in by.most_common()))
        print("   outcomes: " + ", ".join(f"{o} {c}" for o, c in outs.most_common()))
    lanes = rows(run, "lanes", keys)
    jumps = rows(run, "jumps", keys)
    own = [j for j in jumps if j["kind"] == "jump"]
    roofs = Counter(j["on"] for j in jumps if j["on"] not in ("street", "kerb"))
    print(f"   lane changes {len(lanes)} · jumps {len(own)} (other air {len(jumps) - len(own)})"
          + (f" · landed on: {', '.join(f'{k} {c}' for k, c in roofs.most_common())}" if roofs else ""))
    events = Counter(e["kind"] for e in rows(run, "ev", keys) if e["kind"] != "block")
    if events:
        print("   events: " + ", ".join(f"{k} {c}" for k, c in events.most_common()))
    for h in run.get("hits", []):
        what = "CRASH" if h["ends"] else "hit"
        seen = "no mesh" if h["shown"] is None else f"shown {h['shown']}, in view {h['in_view']}, {h['cam_m']} m from camera"
        print(f"   {what} {h['kind']} at {h['ms'] / 1000:.1f} s · {h['kmh']} km/h · lane {h['lane']} (it {h['obj_lane']}) · ds {h['ds']} dx {h['dx']} · y {h['y']} vs h {h['h']}{' in air' if h['air'] else ''} · {seen} · dots {h['dots']} · cam {h['cam']}")
    for d in rows(run, "dots", keys):
        print(f"   dots block {d['block']}: {d['load_ms']} ms, {d['kb']} KB{'' if d['ok'] else ' FAILED'}")
    for e in rows(run, "err", keys):
        print(f"   ERROR at {e['ms'] / 1000:.1f} s: {e['message']} · {e['where'][:200]}")
    if run.get("cut"):
        print(f"   ({run['cut']} records dropped: list caps)")


def main():
    text = open(sys.argv[1]).read() if len(sys.argv) > 1 else sys.stdin.read()
    summary, log = load(text)
    keys = log["keys"]
    print(summary or "Door Zone Dash play log")
    print(f"copied {log['made']} · {len(log['runs'])} runs")
    idle = log.get("idle", {})
    for d in idle.get("dots", []):
        print(f"before a run: dots block {d[1]}: {d[2]} ms, {d[4]} KB{'' if d[3] else ' FAILED'}")
    for e in idle.get("err", []):
        print(f"before a run: ERROR {e[1]} · {e[2][:200]}")
    for n, run in enumerate(log["runs"], 1):
        report_run(n, run, keys)


if __name__ == "__main__":
    main()
