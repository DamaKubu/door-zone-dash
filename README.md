# Door Zone Dash

A fast three-lane bike game played on 24 real San Francisco blocks, scanned by lidar
(Ouster public sample data): 23 in Pacific Heights (California, Sacramento, Fillmore, Laguna, Webster, Jackson, Gough,
Buchanan and Washington St) and one-way Jackson St in Chinatown. The ride starts on the familiar opening blocks, mixes
in the others (easier ones first, never the same street twice in a row), reaches Chinatown about a kilometre in, and
goes round again after the last one. A small label names each block as you ride into it. Kerbs, parked cars, trees, poles and building fronts are where the scan
found them. Traffic, opening doors and obstacles are made up.

## What the game shows

The streets come from the study *Room to pass a cyclist* ([paper/room_to_pass.pdf](paper/room_to_pass.pdf)). Under
California's 3-foot law a driver passing a cyclist needs 4.55 m of free width: car 1.85 m + 0.91 m gap + rider 0.79 m +
1 m door zone. On the scanned Pacific Heights blocks the median free width is 3.83 m. A legal pass outside the door
zone fits on 46.2% of the street length, a legal pass only with the rider in the door zone on 41.6%, and none at all
on 12.2%.

The game uses the scanned free width every half metre of the side you ride, so its per-block figures differ from the
paper's whole-street ones. The meter at the bottom left shows the width where you are against the 4.55 m mark: green
(room to pass), amber (a pass only if you ride in the door zone), red (no room to pass). The road ahead shows the same
thing: the 1 m door zone is hatched beside the parked cars, and the lanes a few metres ahead are tinted by class, so you
see a squeeze coming.

Cars from behind read the next 25 m of street (the room the overtake needs), and they come more often where it is
narrow:

- **Green:** they pass with 3 ft whatever you do (round you if you sit on the centre line; jump and you can still
  surf them). Doors are calm.
- **Amber:** hold the lane and the car tailgates (the bar under "▲ car waiting behind you" fills, it honks), then
  overtakes anyway: a CLOSE PASS beside the middle lane, and on the centre line it clips you. Drop into the door zone
  and it passes safely, but doors there open more the longer you stay, and more on that block after a car pushed you
  in. Back out quickly after it has gone: IN AND OUT.
- **Red:** any overtake is a close pass. Hold the centre line and the car waits behind you; when the street widens,
  HELD YOUR LANE pays for every second it waited.

Reading the street right raises the street-sense multiplier (×2 to ×4 on coins and these bonuses); a close pass resets
it. The block label gives the share of the block, on your side, with a legal pass outside the door zone, and the end
card says how much of your ride had room for a legal pass. Practice runs skip all of this.

Traffic keeps a safe gap with a car-following model (it accelerates smoothly and brakes for the car ahead). Each
crossing has a signal: middle-lane cars and oncoming cars stop at the block end and pull away together; oncoming cars
come in platoons with gaps; a few middle-lane cars indicate and turn right at the next crossing; oncoming buses stop at
a stop.

## Play

| | Keyboard | Phone |
|---|---|---|
| Start / ride again | any key, or click | tap |
| Switch lane | ← → (or A D) | swipe left / right |
| Jump | ↑, W or Space | swipe up or tap |
| Drop fast | ↓ or S | swipe down |
| Look: next lidar layer (see below) | V | ⚙ settings |
| Camera: Behind (default, straight behind the bike), Chase (a little to the side, swinging with you), POV (the rider's eyes) | C | ⚙ settings |
| Music on / off (plays from your first tap or key: calm on the menu, the full groove while riding) | M | ⚙ settings |
| Settings (pauses) | Esc | ⚙ settings |
| Quality: Auto (low on phones, steps down if a ride stays under 50 fps), High, Low | | ⚙ settings |
| Steering: Lanes (default, one tap per lane) or Free (hold ← → / A D to drift anywhere from the parked cars to the centre line) | | ⚙ settings; in Free drag sideways or hold a side of the screen |

POV has its own bars, gloves and front wheel, a wide view that opens up with speed, head bob with the pedals, a
look into the lane you move to, a look up in jumps and a dip on landing. A small mirror on the bar shows the car
behind (amber ring: one is coming, red: it is pressing you). With a slung arm one hand is off the bar.

In Free steering the lane is wherever you are: within 1 m of the parked cars is the door zone, next to the line is
the centre. Drivers keep 3 ft (0.91 m) from where you actually ride when the street lets them; a pass under 1.2 m
shows its gap ("0.8 m"), a close pass shows how close it was, and it clips you only if it really overlaps you. The
meter adds how far you are from the doors when parked cars are beside you. Lanes stays the default: in bot rides
Free gives the same decisions per block but more crashes, because getting out of the way of a van takes longer.

A bump says what hit you ("OUCH · lost an arm · hit: a car door"), and so does the crash replay.

The three lanes are all on your side of the road:

- **Door zone:** beside the parked cars, where doors fly open. Jump them.
- **Middle:** traffic that brakes, creeps and pulls away; double-parked cars (angled, hazards on) and delivery
  vans with their back doors open.
- **Centre line:** cars from behind overtake here, and how depends on the street (see above). Watch for "▲ car behind". Now and then a car overtaking the other way
  comes straight at you: dodge it, or jump just before it meets you and its roof bounces you up and on (HEAD-ON HOP,
  more coins for each one you chain). Too late and it's a head-on crash.
- **Sidewalk** (→ from the door zone): a kerb hop out of trouble. Beside a parked car you go up at the next gap by
  yourself ("→ kerb in 8 m"); with no gap near, you bunny-hop over the car. A small "→ kerb" shows when a gap is right there. Riding on the
  sidewalk is illegal in San Francisco (Transportation Code 7.2.12), so after 3 s it costs a coin every half second,
  and people on foot are in the way: jump them, or hope they step aside. Your line weaves round the scan's trees, poles,
  hydrants and bins by itself where there's room. Press ← to drop back down; behind a parked car you drop at the next gap.

**Pedestrians** walk both sidewalks, both ways; some walk a dog, push a pram or stop at a shop front (Chinatown is
busier).

**Doors and people:** a door cracks open and its edge blinks before it swings. Parked cars open the driver's door into
the door zone; double-parked cars open the passenger door into the door zone or the driver's door into the centre lane.
People step out and walk to the sidewalk; delivery drivers carry a parcel. Jump them or steer round; passing close
gives a CLOSE CALL bonus.

**Obstacles:**
- **Cones and boxes:** smash through them (BOOM) for a few coins and a little speed.
- **Bins, barriers, cars and vans:** see Crashes below.
- **Car roofs:** ride on them. You can land on any normal-height car, jumping straight on or switching lanes in mid-air.
- **Cars from behind:** jump as one comes up behind you and you land on its roof and surf it for 3.5 s: +5 coins, then one
  every half second. The bar at the bottom shows how long the ride lasts; then you hop off and the driver speeds away.
- **Traffic jams:** sometimes the middle lane jams and you can hop from roof to roof. Every new roof you land on without
  touching the street adds to the combo (ROOF ×2, ×3 …) for bonus coins.
- **Trucks:** too tall to jump from the street; from a car roof, any jump that reaches the truck gets you onto its roof.

Traffic comes as sedans, hatchbacks, SUVs, pickups, taxis, delivery vans, box trucks and the odd Muni-style bus going
the other way; wheels turn, and the slow cars' brake lights come on when they brake.

On the one-way Chinatown block there is no oncoming traffic: cars from behind pass down the middle lane, and the
obstacles move to the left lane.

Clip a car or van side-on while switching lanes and you bounce back into your lane instead of crashing.

**Crashes and hearts:** a run has 3 hearts (♥ top left). A light crash (a bump at low speed, a door, a person, a
tree or bin on the sidewalk) doesn't cost one. OUCH: you lose an arm (sling: slower lane changes), then a leg (cast: pedal one-legged, a bit slower and a
lower jump), then bonk your head (bandage: the view wobbles). You blink for 1.5 s and ghost through things. The next
crash after three injuries, a head-on into a van, truck or overtaking car, or a car, bin or barrier at 58 km/h or
more costs a heart.

Each lost heart gets an instant replay of the last few seconds in slow motion from the side (any key or tap skips it),
then three judges score the crash style (height, airtime, flips, bounces, slide, lost arm, injuries you rode on with)
and the style points go on your score. Any key or tap and you ride on a little further up, healed, blinking for 2 s.
The last heart ends the run: the card shows the score, coins, distance and the best crash of the run. Practice runs
have one heart. Your best score and best crash are kept in the browser.

Low quality draws one pixel per screen pixel without antialiasing, keeps every 2nd or 3rd dot (about 250k a block),
keeps dots only for the block you're on and the next, caps the dot size and puts fewer people on the sidewalks.
Vehicles, people and street furniture are merged into a few meshes each, and all coins draw in one call.

## Looks

V (or ⚙ settings) steps through the lidar layers; a small label names each one. Your choice is kept.

**Auto** (the default) fades to the next coloured layer each time you ride into a new block (skipping See-through on
Chinatown), and slowly cycles them on the start card. Press V to pick one and stay on it.

| Look | What you see |
|---|---|
| Auto (default) | a new layer every block, crossfaded over a second |
| Combined | near-IR photo and reflectivity, shaded by surface direction, tinted by what each point is (tan pavement and buildings, cool trees, grey road); reflectors and paint glow, glass shimmers; passing cars and people left out. Chinatown is half its real colour scan |
| Reflectivity | how strongly each surface reflects the laser: paint, plates and signs glow |
| Near-IR photo | the sunlight the sensor saw, in grey |
| See-through | points with a second return behind them (glass, leaves, wires) light up; orange is only ever seen through something. Chinatown was scanned with single returns, so it has none |
| Height | colour by metres above the road |
| What it is | road, sidewalk, buildings and trees, parked cars; red ghosts are cars and people that passed during the scan |
| Drawn street | the low-poly model built from the scan |

All layers are in the dot data; a shader picks the colouring, so switching is instant.

## Practice

The start card has a **Practice** row. Each one drops you straight into one situation, then the ride goes on as usual.
Practice scores don't count towards your best.

| | |
|---|---|
| Car surf | three cars come up behind you: jump as one reaches you |
| Roof hops | vans shut both outer lanes: jump onto a jam and hop car, truck, car |
| Doors | doors swing open along the parked cars, then a double-parked car, a delivery van and a driver's door |
| Kerb hop | all three lanes shut: hop the kerb through a gap in the parked cars, ride a clear stretch past someone walking, and drop back down |
| Head-on | cars overtaking towards you down the centre line: jump just before one meets you and bounce off its roof |
| Crash test | all three lanes shut at full speed: pick your crash, watch the replay and the judges |

Test hooks for developers (add to the URL): `#bot` (the game plays itself and logs), `#lanes` (lane geometry stats),
`#surf`, `#roof`, `#side`, `#keys`, `#rag60card`.

`classic.html` is the earlier, slower game mode (characters and errands).

## Files

| File | What it is |
|---|---|
| `index.html` | the game (Door Zone Dash) |
| `classic.html` | classic mode |
| `street.js` | builds the low-poly street from the measured kerbs, cars, trees, poles and buildings |
| `levels.json` | blocks 0–5 (the first six): length, kerb lines, parked cars, scene features. Classic mode reads only this file |
| `levels_more.json` | the same for blocks 6–23, the other Pacific Heights blocks |
| `layers0.png` to `layers23.png` | the dots the game shows: 600,000 points a block (480,000 in Chinatown), 3.4–4.0 MB each, 90 MB in all. The game only fetches the block you're on and the next two, and lets go of blocks behind you, so a ride downloads as it goes (the first block shows in a few seconds). Packed losslessly into a PNG: int16 position in cm, then one byte per layer (reflectivity, near-IR, see-through, kind/moving/behind flags, surface normal; Chinatown also r, g, b) |
| `layers.json` | per block: file, point count and the order of the layer bytes |
| `level0.png` to `level5.png` | the earlier 300,000-point dots, used by classic mode (which keeps the first six blocks) |
| `paper/room_to_pass.pdf` | *Room to pass a cyclist* (6 pages), the paper on how the streets were measured |

## Host it

It's a static site with no build step. It needs internet access for three.js (cdnjs) and Google Fonts.

- **GitHub Pages:**
  1. Push this folder's contents to a repository.
  2. Go to Settings → Pages.
  3. Choose Deploy from a branch, then `main` / root.
- **Cloudflare Pages:**
  1. Go to Workers & Pages → Create → Pages → Upload assets.
  2. Drop this folder on it.
- **Locally:** run `python -m http.server 8000` in this folder and open http://localhost:8000. Opening the file
  directly (`file://`) won't work, because the browser blocks loading the level files that way.

## Credit

Streets: Ouster public sample data (Pacific Heights drive, Chinatown colour scan). The crossings between blocks
weren't scanned; in the lidar look they are filled with plain made-up road dots. The game code, models and the 8-bit
music are original. Nothing behind building fronts was captured or shown.

Level data (`levels.json`, `level*.png`, `layers*`) is derived from Ouster sample data, licensed CC BY-NC-SA: credit Ouster, non-commercial use, share alike. The game code is separate from that licence.
