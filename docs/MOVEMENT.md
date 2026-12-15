# Movement and travel

Design for player location, walking and transport (owner, 2026-12-12). Phase 1 is walking, street navigation,
persistent location and location-gated actions, plus the start basics it needs (start at a rented apartment).
Later phases add vehicles and public transport, then trains and flights.

## Where the rules live, and why

The live game runs on Supabase only: the page calls the SQL API (`openwar.api_call`, migration 009). The OkayScript
server can't run there until the wasm Edge Function lands (engine #1753/#1757). So:

* **Server rules are written once, in SQL**, as `travel_*` functions in a migration:
  * validating a route, pricing it, timing it;
  * starting, cancelling and resolving trips;
  * presence checks.
  Both servers call these same functions. The SQL API calls them directly. The OkayScript server's handlers
  (`game/travel.okay`) are thin: they parse the request, call the SQL function, and return its JSON.
  This is the same pattern as `guest_can()` (migration 015). When the Edge Function lands, nothing has to be ported.
  A rule can later move into OkayScript, with the SQL version dropped, one function at a time.
* **Route search runs in the browser, and the server only validates the result.**
  * The browser already holds the roads of the area it shows, as map tiles. A* over those polylines gives an instant
    route preview as the player points at a destination, with no request per hover.
  * The server never trusts the route. It checks the route is legal and computes the time and cost itself (below).
  * Searching on the server would need a road graph stored in the database:
    * pgRouting would provide one, but it is a project-wide extension on the shared OkayEngine project;
    * or a noded edges table, about 10× the size of `roads`.
    Validation needs neither. A server-side planner (OkayScript, bidirectional A*) is phase 3, for long trips:
    trains, flights and multi-city routes, where the browser has no roads loaded.

## Data model (migration 016_movement)

```
travel_modes   mode PK, label, speed_mps, min_seconds, base_cost, per_km_cost, max_km,
               needs ('none' | 'vehicle' | 'station' | 'airport'), guest_action (guest_rules key), enabled
               -- one row per way of travelling; prices, speeds, limits and cooldowns are all here or in settings
players        + loc geometry(Point,4326), loc_at timestamptz, home_property_id, home_return_at
trips          id, player_id, mode, route geometry(LineString,4326), length_m, from_pt, to_pt, to_label,
               to_property_id, depart_at, arrive_at, cost, status ('moving' | 'arrived' | 'cancelled'),
               idem_key, created_at
               UNIQUE (player_id, idem_key); at most one 'moving' trip per player (partial unique index)
rentals        player_id, property_id, rent_per_hour, since, ends_at, paid_until    -- phase 1b
```

* **Timestamps, not ticks.** A trip stores where it goes, when it left and when it arrives.
  * The position at time t is `ST_LineInterpolatePoint(route, (t - depart_at) / (arrive_at - depart_at))`.
  * Nothing updates moving players.
  * Arrival is resolved lazily: any call that reads a player's location first runs `travel_settle(player)`, which
    turns an arrived trip into `players.loc`.
  * A pg_cron job settles stragglers every few minutes, so offline players arrive too and events fire.
  * Travel goes on while the player is offline because it is just time passing.
* **Idempotency.** Every start sends a client-made key. Repeating it returns the same trip and charges nothing.
  The single-moving-trip index makes double starts impossible even across tabs.

## Validating a route (anti-teleport)

The browser sends `{mode, points: [[lon,lat]...], to: {lon,lat} | {property}, key}`. `travel_start` then:

1. **Settles the player first.** Then it requires the first point to be within 25 m of `players.loc`. It refuses if
   a trip is already moving.
2. **Requires every point to lie on a road** usable by the mode (walking: any mapped road; driving: not footways or
   pedestrian areas): within 12 m of one, using an index lookup per point.
   * Between points 60 m or more apart, the midpoint must also lie on a road, so a route can't cut across a block.
   * At most 2,000 points.
   * **Into and out of buildings (068).** The first point may be off the streets when it is at a building (inside it, or
     within `travel.door_near_m`, 8 m, of its outline) and its leg to the next point is at most `travel.door_m`
     (150 m): walking out to the street. The last point may be the same, walking in. Only those two legs: a point in
     the middle off the streets, a leg too long, or an end that is not at a building is refused ("the route leaves the
     streets"). A walk to a building or a place therefore ends inside it, not on the street outside, so it is near
     enough to use (`places.reach_m` from its centre) and the panel says "You are here".
3. **Requires the last point to be within 40 m of the destination** (the property's footprint, or the clicked point).
4. **Has the server measure and price the trip:**
   * length = `ST_Length(route::geography)`;
   * time = `max(min_seconds, length / speed)`;
   * cost = `base + per_km × km`.
   * It refuses past the mode's `max_km`.
   * Payment goes through `api_debit` in the same transaction, so money and trip commit together or not at all.

A player can only start from where the server says they are, and the trip takes the server's time. A hacked client
can choose its own road route but can't shorten time, skip distance or start elsewhere.

**Cancel** stops the player at the current interpolated point, which becomes `loc`. Paid modes refund the unused
fraction of the distance part of the fare; the base fare is kept.

## Presence (location-gated actions)

`travel_near(player, property, metres)` settles the player, then checks the distance from `loc` to the property's
footprint.
* **Gated (must be there):** inspecting a property, entering a building, and later pedestrians, street crime, local
  jobs, local events, parked vehicles and territory. The distance comes from settings (`presence.metres`, default 60).
* **Remote:** browsing and viewing property info, bids, rent and income collection, managing businesses and the
  organisation, messages, banking.
* **Phase 1 gated action:** **Inspect**, done in person. It reveals the condition, security, upkeep trend and the
  building's flavour text. Without presence the panel offers "Walk here".

## Walking (phase 1)

* **Doors, and every street in between (2026-12-15):** a walk out of a building goes through its door (the point of its
  outline nearest a street) and a walk into one goes in through its door, so the route no longer cuts across
  neighbouring buildings; before planning, the map loads the street tiles covering both ends and everything between
  (`GameMap.loadAround`), not only those on screen, so far destinations are found (before, a walk to somewhere off
  screen often said "No way there"). Checked against the server's rules on 120 real routes in Toronto: none refused.
* **The route the browser plans** (`client/src/travel.ts`, `findRoute`): from where the player stands to the nearest
  street, along the streets (A*), and, for a building or a place (`map.walkInPoint`: the point itself when it is in a
  building, else for a property the nearest point of its outline), the last leg in. If the streets in between are not
  loaded (zoomed out), the map flies there at street zoom while it waits for them. A server without 068 refuses the
  leg in; the browser then sends the route without it.

* Free, and no energy.
* Speed is game speed, not real speed (`travel_modes.walk.speed_mps` = 20). An adjacent street about 100 m away takes
  about 5 s, as asked, and `min_seconds` = 3. Longer walks scale with distance; `max_km` = 8 for walking.
* Destinations several streets away are fine. The route and arrival time show before confirming.

## Home (phase 1b)

* **Start:** a new player picks country → city (their own suggested first, from the browser's time zone and language;
  no permission prompt), gets $5,000, and rents a small run-down apartment:
  * a residential building with at most 4 floors;
  * near the city centre;
  * cheap rent per hour.
  The player stands there and it is their home.
* **Return home:** free and instant once every 30 minutes (`home.return_minutes`). It is refused while a restricted
  activity is going on (a `players.busy_until` column for combat and pursuits, used by later phases).
* **Extra residences:** a later phase. They are refused to guests (`extra_residence` in guest_rules).

## Map and interface

* **Your character** is a gold marker at the server's position. While moving, the browser interpolates it locally
  from the trip's times (no polling), and the route is highlighted.
* **The camera** is free: the player can browse the whole world while the character stays where it is.
  "Find me" recentres on it.
* **Choosing a destination:** tap a building or a street → a travel sheet showing the destination, distance, each
  available mode with its time, cost and fuel (phase 2), a lock for unavailable ones with the reason, and Go.
* **During travel:** remaining distance and time, the mode, and Cancel.

## Phases

1. **1a:**
   * location, trips, walking, route validation and arrival;
   * the character on the map with route preview and travel sheet;
   * Inspect gated by presence;
   * tests for exploits: teleport, a far start, off-road cutting, double start and double charge (same key), cancel,
     offline arrival.
   **1b:** start screen (country/city), $5,000 start, starter rental, rent payments, home and the 30-minute free
   return home.
2. **Bicycle, own vehicles, taxi, bus:**
   * vehicles have speed, fuel capacity and consumption, condition and storage;
   * vehicles stay where they are parked; players must walk to them;
   * fuel, maintenance, parking at owned or rented properties;
   * taxi = base + per km; bus = cheap, along bus routes.
3. **Subway, train, flights, private jet:**
   * stations and airports from OSM (`railway=station`, `aeroway=aerodrome`) with generic labels only ("Central
     Station", "International Airport");
   * the server-side planner in OkayScript;
   * a city-change transition on the world map.

Every new mode is a row in `travel_modes` plus, when needed, its own requirement check (`needs`). Guests are kept off
modes their guest_rules forbid (`fly`, `intercity_train`, `buy_vehicle`).

## The walk as a mini-game (migration 075, client/src/walkgame.ts)

The owner: "when a player is walking somewhere add a cool mini screen of player walking through the streets", "make
walking somewhere a mini game. where they gotta click and walk around", "make the mini game for walking different
everytime".

* **The pop-up:** when a walk starts, a pop-up over the map shows it in 2.5D: the player's own character walking along
  a street (the route's real street names on the sign), buildings with shop fronts and awnings, lamps, trees, traffic
  and passers-by. Closing it changes nothing (the walk goes on); "Play the walk" on the travel bar opens it again.
* **The timing is the server's (016):** the character moves at the trip's real pace; the mini-game neither speeds it
  nor slows it, so nothing the page does can cheat the trip.
* **Different every trip:** everything comes from the trip: the neighbourhood (brick terraces, downtown, a pastel high
  street, old warehouses, a leafy suburb, an old town), the weather (clear, rain, fog), the shops, and what happens on
  the way (`walk_events`, from the trip's id); day, dusk or night from the player's own clock.
* **Playing:** tap the pavement or press ← → to step between the wall side and the kerb; dodge puddles and road works (dodged and bumped are counted); tap what comes up: coins, dropped cash, a lost wallet to hand in, a tourist
  who needs directions, a dog to pet (a little energy). Those are paid by the server (`POST /api/travel/claim {trip,
  i}`): only on foot, only while that trip is under way, only when the player has reached that point
  (`walk.claim_window` of the trip either side), once. Amounts and how many events a kilometre are settings (`walk.*`).
* **Searching and finding things:** bins along the way can be searched (often just rubbish, sometimes a rat, sometimes
  something: `walk.bin_loot`), and things dropped on the pavement picked up (`walk.item_loot`): the item goes into the
  pockets (no room: refused). What is in each is decided by the server from the trip.
* **The street (client/src/streetart.ts):** shaped cars (bonnet, windscreen, boot, door lines, mirrors, wheels with hubs,
  head and tail lights, beams at night), taxis with their sign, vans, buses with windows, doors and a route number
  (bikes, motorbikes and umbrellas are left out until they have their own art); traffic keeps its distance and stops at red lights (busy streets have traffic
  lights, quiet ones stop signs); parked cars; passers-by both ways, some walking dogs on leads;
  cats on doorsteps, pigeons that peck and fly off; trees of three kinds (round, pine, blossom) on grates; lamp posts
  by neighbourhood (modern, cast iron, plain) with light on the pavement at night; street-name plates with the real
  names, one-way signs; lit shop names at night; roof tanks, air conditioners, chimneys, balconies, fire escapes.
* **Layering:** everything standing has its footprint on the ground and is drawn in depth order (one is drawn first
  only when it stands behind the other), so a person in front of a bus stop or a car is drawn in front of it.
* `GET /api/travel/walk`: the walk under way (events, look, streets, what was claimed).

Tests: `tests/walk_test.sh` (events made from the trip, the same each time and different each trip; claims: not yet,
reached, once, walked past, not someone else's, not on a bus), `tests/browser/walkgame.js` (desktop and phone).
