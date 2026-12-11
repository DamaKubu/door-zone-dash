# Door Zone Dash

A fast three-lane bike game played on six real San Francisco blocks, scanned by lidar
(Ouster public sample data): five in Pacific Heights, then one-way Jackson St in Chinatown. A small label names each
block as you ride into it. Kerbs, parked cars, trees, poles and building fronts are where the scan
found them. Traffic, opening doors and obstacles are made up.

## Play

| | Keyboard | Phone |
|---|---|---|
| Start / ride again | any key, or click | tap |
| Switch lane | ← → (or A D) | swipe left / right |
| Jump | ↑, W or Space | swipe up or tap |
| Drop fast | ↓ or S | swipe down |
| Look: lidar dots (default) / drawn street | V | ⚙ settings |
| Music on / off | M | ⚙ settings |
| Settings (pauses) | Esc | ⚙ settings |

The three lanes are all on your side of the road:

- **Door zone:** beside the parked cars, where doors fly open. Jump them.
- **Middle:** stopped and slow cars, vans and delivery trucks.
- **Centre line:** cars from behind overtake here. Watch for "▲ car behind".

**Obstacles:**
- **Cones and boxes:** smash through them (BOOM) for a few coins and a little speed.
- **Bins, barriers and vans:** these end the run.
- **Car roofs:** ride on them. You can land on any normal-height car, jumping straight on or switching lanes in mid-air.
- **Cars from behind:** jump as one comes up behind you and you land on its roof and surf it for 3.5 s: +5 coins, then one
  every half second. The bar at the bottom shows how long the ride lasts; then you hop off and the driver speeds away.
- **Traffic jams:** sometimes the middle lane jams and you can hop from roof to roof. Every new roof you land on without
  touching the street adds to the combo (ROOF ×2, ×3 …) for bonus coins.
- **Trucks:** too tall to jump from the street; you can only reach a truck roof from a car roof.

On the one-way Chinatown block there is no oncoming traffic: cars from behind pass down the middle lane, and the
obstacles move to the left lane.

Clip a car or van side-on while switching lanes and you bounce back into your lane instead of crashing.

When you crash, an instant replay shows the last few seconds in slow motion from the side (any key or tap skips it).
Then three judges score the crash style (height, airtime, flips, bounces, slide, lost arm). The style points
are added to your score. Your best score and best crash are kept in the browser.

## Practice

The start card has a **Practice** row. Each one drops you straight into one situation, then the ride goes on as usual.
Practice scores don't count towards your best.

| | |
|---|---|
| Car surf | three cars come up behind you: jump as one reaches you |
| Roof hops | vans shut both outer lanes: jump onto a jam and hop car, truck, car |
| Doors | doors swing open along the parked cars |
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
| `levels.json` | per block: length, kerb lines, parked cars, scene features |
| `level0.png` to `level5.png` | each block's 300,000 scan points, packed losslessly into a PNG (int16 position in cm, then colour) |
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
