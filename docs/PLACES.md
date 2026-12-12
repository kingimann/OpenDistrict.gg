# Places players can visit (migration 029, 2026-12-12)

The owner: "add a legend to the map, i want npc locations like stores, banks, etc player can visit".

## What there is

| Kind | Spread | Buildings it takes | Hours (local) | What it does now |
|---|---|---|---|---|
| Food & drink | 3 per zoom-15 tile (about 1.2 km) | retail, restaurant | 7-23 | look round (buying comes with the inventory) |
| General store | 2 per zoom-15 tile | retail | 9-21 | look round (inventory) |
| Bank | 1 per zoom-15 tile | office, retail | 9-17 | balance, deposit, withdraw: money in the bank cannot be stolen on the street |
| Gas station | 1 per zoom-15 tile | retail, warehouse, vacant | open all day | look round (fuel comes with cars) |
| Garage & repairs | 1 per zoom-15 tile | warehouse, retail, factory | 8-18 | look round (repairs come with cars) |
| Hospital | 1 per zoom-13 tile (about 5 km) | complex, office, hotel | open all day | look round (treatment comes with health) |
| Police station | 1 per zoom-14 tile (about 2.4 km) | office, complex | open all day | pay off your wanted level: a fine per star (`places.police_fine_per_star`, $150) |
| Pawn shop | 1 per zoom-15 tile | retail | 10-19 | look round (selling comes with the inventory) |
| Job board | 1 per zoom-15 tile | office, retail | 8-20 | take an errand (as from a person; paid on arrival) |
| Phone shop | 1 per zoom-15 tile | retail | 10-20 | look round (phones are next) |
| Car dealer | 1 per zoom-14 tile | retail, warehouse | 9-19 | look round (cars come later) |
| Chop shop | 1 per zoom-14 tile, **hidden** | warehouse, factory | 20-4 | talk (for stolen cars, later) |
| Black market | 1 per zoom-14 tile, **hidden** | warehouse, nightclub, retail | 22-5 | talk (dirty money, later) |

* **Where:** on real buildings from the map, of a kind that fits (OpenStreetMap's building type, as imported), at least
  40 m², not anyone's yet, chosen by hash, so the same for everyone and every time. A rarer kind goes to one zoom-15
  tile of each zoom-13 or zoom-14 tile, also chosen by hash. Places are made the first time someone looks at an area
  (`places_make`), and made again (each kind topped up to its number) once more of the area's buildings have arrived:
  the map loads on demand, and before migration 036 an area looked at before its buildings came stayed empty for
  good (`venue_tiles.props` remembers how many there were). The table is `venues` (`places` is the search index).
* **Names:** made up from our own word lists (`venue_words`: "Larkspur Trust", "Corner Grocer", "North Precinct");
  `tests/brand_check.py` checks every combination against the brand list.
* **Hidden kinds:** chop shops and the black market show only to a player who has walked within
  `places.discover_m` (60 m) of one; then they stay on that player's map.
* **Using a place:** in person (within `places.reach_m`, 40 m), while it is open, signed in. Everything is decided
  by the server (`POST /api/places/use`); the page only shows the buttons. Bank moves are in the ledger
  (`bank_deposit`, `bank_withdraw`); the balance is `players.bank`. Services that hand over items (food, goods,
  phones, fuel) will go through the inventory when it lands: `places_use` is where each kind's actions are added.

## On the map

* From zoom 14: each place as a disc in its kind's colour with our own line drawing (`client/src/places.ts`); dimmed
  when closed. Below zoom 16.5, markers that would overlap gather into a group showing how many (tap: zoom in).
* The **legend** (the pin button, bottom right): every kind with its icon and hours, a switch to show or hide it on
  the map (remembered in the browser), and **Nearest**, which plans the walk to the nearest one
  (`POST /api/places/nearest`). Hidden kinds say "Find one first" until you have.
* Tap a place: its card (name, kind, open or closed, hours), **Walk there** when you are not there yet, and its
  services when you are.

## API

* `POST /api/places/kinds` → `PlaceKinds`
* `POST /api/places/near {lon, lat}` → `Places` (about a kilometre round; makes them on the way)
* `POST /api/places/nearest {kind}` → `PlaceNearest` (from where the player is; 404 when none within about 3 km)
* `POST /api/places/use {place, action, amount?, key}` → `PlaceUse` (`line`, `cash`, `bank`, `task`)

Tests: `tests/api_test.sh` (kinds, made the same every time on the right buildings, hidden until found and only for
the finder, closed hours, reach, sign-in, bank, police fine, job board, nearest), `tests/browser/places.js` (legend,
switching a kind off, nearest, a bank deposit; desktop and phone).
