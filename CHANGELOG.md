# Changelog

Play the latest at https://damakubu.github.io/door-zone-dash/ and the original at https://damakubu.github.io/door-zone-dash/releases/v0.1.0/

## v0.17.0
- Level 1 is a tutorial you ride: a car door cracks open (leave the door zone), cones (switch lane), boxes (jump), a slow car (jump onto its roof), with coins showing the line and a 2–4 word hint (keys on a keyboard, swipes on a phone) until you've done it; miss one and the street winds back for a second go, in slow motion where timing matters. Level 2 explains the panel the first time a car comes up behind, level 4 the choice on the first narrow stretch. Hints show once; Settings → Replay tutorial.
- Finale: clearing level 5 (or Finale on the start card once all five are cleared) plays a skippable fly-over of the five Rev8 streets, their riding side lit green, amber or red every half metre and your best line drawn over it, with what these streets allow and the wider Pacific Heights measurement, then a card with your stars and street sense.

## v0.16.0
- Play log for phone testing (Settings → Play log, on by default): frame times per second, every swipe, tap and key with what it did, lane changes, jumps and landings, close passes, doors, surfs, kerb hops, crashes (what, how fast, where, whether it was in view), dot loads and errors. It stays in the browser (the last few runs, 200 KB at most); Copy log puts a one-line summary and the log on the clipboard, and `tools/read_log.py` turns it into a report.

## v0.15.0
- Game code split into modules under `js/` (no behaviour change; seeded runs identical).
- This repo is now only the game: the paper and its links are removed.

## v0.14.0
- Fixed level 1 showing a black street (its dots were placed 400 m ahead); the block you're on loads first, and a failed dot file falls back to the drawn street with a note.
- New crash ragdoll: jointed body with natural limits, soft joints that relax into a natural pose, sliding and settling on the street and on vehicles.

## v0.13.0
- Levels instead of hearts: each Rev8 block is a level with one life, a quick Retry on the same seeded street, stars, and the next level unlocked; the Pacific Heights blocks are a second set, and Endless opens once all five Rev8 levels are cleared.
- A short debrief after every attempt: a top-down map of the street coloured by room to pass with your line and the close passes, doors and held lanes on it, one plain sentence, and a quiet street-sense score with your best.
- Daily street: the same seeded ride for everyone that day, a copyable share line, your best and your streak kept as a record.
- Ghost of your best go on levels, the daily street and practice (Settings → Ghost).

## v0.12.0
- The main ride is now Ouster OS1 Max (Rev8) data in the sensor's own colour: The Embarcadero, Gough St and Jackson St in Chinatown, from calm to the door-zone squeeze, round and round.
- The Auto look opens on native colour (white-balanced and brightened for the game camera), then reflectivity, near-IR and height.
- One-way streets now play like the rest: cars pass on the centre line, tailgate and close-pass where it is narrow; there is just no traffic the other way.
- The 23 OS1-128 Pacific Heights blocks are the Extended ride on the start card; practice runs use the Rev8 blocks.

## v0.11.0
- Calmer screen: one top bar, one status panel at the bottom (room to pass in words and colour, the width, the car behind), one message at a time; the menu, settings and end card trimmed down.
- The rider is never hidden behind lidar dots, dots are smaller, and the road shows room to pass as one coloured line beside the door-zone hatch.
- Quicker back on the bike: any key skips the tumble and replay; respawn clears the traffic around you; doors always crack open before they swing.
- Camera lifts over car and truck roofs and hides a vehicle right at the lens; darker first-person gloves.
- Removed free steering, the See-through and What it is looks, and the Head-on and Crash test practice runs; fixed the Auto look crossfade.

## v0.10.0
- Unfair crashes fixed (mid-air rear-ends, roof to roof, sidewalk colliders, leaving a ghost inside a vehicle); crashes say what hit you.
- Optional free steering (Settings → Steering).

## v0.9.0
- Street width drives play: door-zone hatch, road tint ahead, cars tailgate and close-pass on narrow stretches, street-sense multiplier.
- More realistic traffic; first-person POV with a mirror.

## v0.8.0
- Room-to-pass meter and end-of-run share; phone quality modes; merged models; rebuilt truck, people and props.

## v0.7.0
- Reliable kerb hop; new car, van and bus models; head-on hops; Behind / Chase / POV cameras.

## v0.6.1
- Rebuilt bike and rider; colours match the preview renders.

## v0.6.0
- 24 blocks (18 new Pacific Heights streets), dots load as you ride.

## v0.5.0
- 3 lives, music on the menu, pedestrians, sidewalk riding line, Auto layers per block.

## v0.4.0
- Lidar layers (V), car-to-truck fix, moving traffic, doors on both sides, people getting out, sidewalk, injuries.

## v0.3.0
- 60 fps fixed-step physics, practice menu, block labels, Chinatown block.

## v0.2.0
- Audible sound, crash replay, car surfing polish, longer runs.

## v0.1.0
- First version: a simple three-lane ride on six scanned blocks.
