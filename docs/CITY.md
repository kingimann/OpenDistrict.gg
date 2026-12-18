# The made-up city: Port Calder

Owner, 2026-12-18: "I was thinking to make a fake map. Same style but fake", then "can you make it so I can edit the
map and add what I want, roads, houses, etc". The real-world map (OpenStreetMap, streamed in from Overpass as players
walk) can be swapped for a fictional city drawn ahead of time, and the owner can edit it in the browser.

## What it is

* **Generator:** `tools/city/gen.ts` (TypeScript, run with Deno, no packages). A fixed seed (1) and size
  (8,000 × 6,400 m, sea included) always give the same city, byte for byte. Default city: 30,134 buildings (every one a
  property with a made-up address), 1,266 roads (expressway, main roads, streets, alleys, park paths), 301 areas
  (land use, a river, a bay with piers, a beach, a big park with a pond, small parks, squares, car parks, a cemetery,
  woods), 15 districts. About 51 km² in all, 39 km² of it land: the area of 2.5 of the bulk-loaded 4 × 4 km city
  centres, and more than three times the 19 pieces streamed in during the first measured hour of real play
  (docs/MAP_DATA.md). `--width`/`--height` make it bigger.
* **How it is drawn:** see the long comment at the top of `gen.ts`. In short: a plan in metres where every road is a
  straight line along one of two axes, so junctions are exact shared vertices (the page's road graph joins them, as
  OpenStreetMap ways share nodes); superblocks between main roads; a district per superblock (downtown by the river
  mouth, docks on the coast, industry up the river, an old town across from downtown, a park, midtown, suburbs) deciding
  street spacing, kinds, alleys, lots and buildings; streets cut at the river, the sea and the park and any piece joined
  to nothing dropped; then a gentle smooth warp (tens of metres) so it reads as a city, and degrees.
* **Where it is:** around longitude −79.40, latitude 31.00: open Atlantic about 190 km off Georgia. Toronto's meridian,
  because the game's clocks go by longitude (shops' hours, day and night on the street: `street_hour`, migration 025),
  so players keep the time of day they have now. Nothing real is near it, so its rows and the OpenStreetMap rows never
  share a map tile. Plan metres become degrees with the local scale (`toLonLat`).
* **Storage:** the same tables the map is drawn from, so the renderer draws it exactly as it draws the real map:
  `roads` (negative `osm_id`), `areas` and `properties` (`osm_type = 'c'`, the generator's numbers), all in the region
  with slug `city`. `city_state` (name, seed, box), `city_districts`, `city_pois` (the start point, the owner's raid
  zones). Two new area kinds, `pedestrian` (squares) and `parking`, have their own colours in `map.ts`.
  `properties.for_sale = false` marks a building that is not a property (the editor's choice): drawn, never sold.
* **Prices:** the existing rules (`property_value`: size, kind, condition, upgrades, neighbours), times the city
  region's `price_factor`, which is the setting `city.price_factor` (1.0).

## The switch

`settings.map.source` is `osm` (as before) or `city`.

* With `city`: `map_block` answers empty tiles outside the city without reading anything; `api_want_tiles` answers
  every piece "done" and queues nothing, so the map loader is never needed; the open play area is the city's box
  alone (Ontario is closed and remembered in `city.closed_areas`); `start_cities()` lists only Port Calder, and a
  newcomer's flat is one of the run-down ones within `city.start_radius_m` (1,500 m) of the start point.
* The page asks `GET /api/places/city/world` at start (`client/src/cityworld.ts`): the open area becomes the city's
  box (the view cannot leave it), the map never asks for pieces of the world, `pokeLoader` and the "Loading this
  area" hint stay quiet, search shows only things in the city and no world search, district names are drawn when zoomed
  out, the attribution line names the city. A `map.source` event reloads open pages when the switch flips.
* `city_switch('city'|'osm')` flips only the switch; `city_go_live()` re-homes and flips; `city_go_back()` flips back
  and undoes the re-homing.

## Re-homing (`city_rehome`, `city_rehome_undo`, `city_rehome_plan` for a dry run)

| What | What happens |
|---|---|
| Owned properties, and any property a player's row points at (rented home, business, HQ, lease, auction, insurance, furniture, a phone on charge) | Keeps its id, owner, category, area, levels, condition, upgrades, bills, name. Takes over the place (footprint, centre, street and number, territory keys) of a free city lot of the same category and nearest size (else the same family: homes, shops, big buildings, works). The lot is kept in `city_rehome.lot` and comes back on undo. Listed value unchanged to the dollar; market value can move with the new neighbours (`property_demand`). |
| Banks and other places with an account, loan, savings, card, overdraft, policy, crew job or training session | Same id, kind and name, moved onto a city building of a fitting kind; a store's shelves move with it. Other real-world places stay where they were, off the map. |
| Players' positions | At their home's door if their home moved, else near the start point (`city.start_spread_m`). |
| Journeys under way | Stopped (status `cancelled`): no charge, no arrival. |
| Police chasing someone | Called off. |
| Errands under way | Point at a new door near the player. |
| Party waypoints | Cleared. |
| Containers lying about with no expiry | Moved near the start point. |
| Influence over a neighbourhood, active gang wars | Follow the player's properties to the new neighbourhood (summed when two old ones map to one). |
| Cash, bank, dirty cash, savings, items, the ledger | Never touched. `city_rehome()` sums them before and after and rolls everything back if anything differs. |

Everything moved is kept in `city_rehome*` tables, so `city_rehome_undo()` puts it back. Nothing of the OpenStreetMap
map is dropped in this pass; dropping it (most of the database's size) is a later step, after the city has run for a
while.

## Loading

`tools/city/load.sh "<postgres url>"` runs the generator and loads the SQL in one transaction (about 11 s locally).
It refuses to load over a city that players already have things in.

## Tests

* `deno test tools/city/gen_test.ts`: same seed same city; one road network, every road on a junction; no overlapping
  buildings, none on a road; size and kinds.
* `tests/city_test.sh`: load, PostGIS checks, re-homing keeps owners, value and upgrades, buy and sell on generated
  lots, the switch, start in the city, undo, live again.
* `tests/browser/city.js`: a guest starts in the city on desktop and an iPhone; no map piece wanted, no loader call, no
  hint, streets drawn at once; search; screenshots.

## The owner's editor (migration 107, `client/src/cityeditor.ts`)

* **Who:** `staff_can(player, 'map.edit')`, the roles system's check (migration 104: the owner and admins; mods do not
  have it). 106 creates a stub that answers false only if no `staff_can` exists yet, so it never replaces the real one.
  The page shows the "Edit map" button when `/api/ac/staff/status` (or `/api/me`'s `staff.perms`) lists `map.edit`, or
  when `GET /api/places/city/world` answers `editor: true` for the signed-in player. Every editor call checks again
  and answers 403 to anyone else.
* **Calls** (POST, through `places_request`, so neither server needed a code change): `/api/places/city/features
  {bbox}`, `/api/places/city/edit {op, ...}`, `/api/places/city/undo`, `/api/places/city/redo`,
  `/api/places/city/history`. Ops: `road.add|update|delete`, `building.add|update|delete` (with `move_to` for a held
  building), `area.add|update|delete`, `place.add` (any `venue_kinds` code on a building, `raid` anywhere, `spawn` to
  move the start point), `place.move` (raid zones), `place.delete`, `district.add|update|delete`.
* **Checks:** valid shapes inside the city, at most `city.max_vertices` points; buildings `city.min_building_m2` to
  `city.max_building_m2`, not on another building or a road; areas up to `city.max_area_m2`; roads up to
  `city.max_road_m`; names up to 60 letters; fixed kind lists; `city.edits_per_minute` per editor. Road ends within
  `city.snap_m` snap onto the road they meet and crossings get a shared vertex, so new roads join the network.
* **Players' things:** a building that is owned, lived in, a business, an HQ, leased, on auction, worked in, or holds a
  place with players' accounts is never removed; "Move its owner…" moves the property (id, owner, upgrades, value)
  onto another free lot's place and removes that lot instead. Its kind and levels cannot change while held, and it can
  be moved or turned but not resized (it keeps its `area_m2`, so its value does not move). Undo and redo run the same
  checks: no undo removes a building bought since.
* **Undo/redo:** every change is stored as row images (`city_edits.changes`), applied backwards or forwards.
  Each change is also in `admin_audit`.
* **Live:** each change inserts `map.tile` events for the zoom-16 pieces it touched (zoom 15 or less for big boxes, at
  most 40); every open map refetches those pieces past its caches (the native server's block GET gets a `fresh`
  parameter for that).
* **Use:** tools Select (1), Road (2), Building (3: presets House, Shop, Apartments, Restaurant, Office tower,
  Warehouse, or Draw; R turns), Area (4), Place (5), District (6); Enter finishes, Esc cancels, Backspace removes the
  last point, Delete removes the selection, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y; drag empty map, the middle or right button
  or Space to pan; wheel or two fingers zoom. On a phone the bar is at the bottom and the panel above it.
