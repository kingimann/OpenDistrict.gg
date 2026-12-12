# Loot spots and finds

Owner requests, 2026-12-12 (via the coordinator): searchable bins, dumpsters, benches and parked cars at close zoom;
random finds while walking; lost wallets and phones that can be kept or returned. Migration `041_loot.sql`,
`client/src/loot.ts`, `tests/browser/loot.js`.

## Spots

Placed by the server from the road data, the same for every player: for each zoom-17 part of the map (about 300 m),
`loot.per_tile.*` spots (3 bins, 1 dumpster, 1 bench, 3 parked cars) beside roads of a fitting kind (cars on
residential and minor roads, benches by footpaths and quiet streets, none by motorways), at a hashed point and a few
metres to the side. Made when someone looks nearby (`POST /api/loot/near {lon, lat}`), again when more roads have
arrived (like 036's places). The page shows them from zoom 17 on a layer of its own over the map.

## Searching

`POST /api/loot/search {spot}` in person (within `loot.reach_m`, 15 m; not while walking or in jail) starts a search
that is ready `loot.search_ms` (3 s) later by the server's clock; `POST /api/loot/open {spot}` before then is refused
("still looking"). What was found (rolls on `loot_table`: chance and how many per kind of spot; `$` is cash) goes into
a container (032's inventory, kind `bin`) at the spot for `loot.container_minutes` (3), opened in the page's inventory
to drag into the pockets; cash is paid at once. A player searches a spot once per `loot.cooldown_minutes` (45).

Luck (039) multiplies every chance by (1 + luck bonus); awareness, now with a cap of 0.3, is the chance of one more
thing when the rolls found nothing to carry.

## Parked cars: a break-in

A crime, not for guests, at most one attempt per `street.crime_cooldown_s`, each car once per cooldown.
`POST /api/loot/breakin {spot}` issues a lockpick game (030's timing game: 3-5 pins, harder cars and less dexterity
mean more pins, a faster pick and a narrower zone); `POST /api/loot/pick {id, taps}` is checked once: in order, within
time, not before a pin's round begins, no reaction under `street.human_ms`, no more time claimed than passed, else
refused as `BotTiming` evidence. All pins: the car opens (a container of kind `car`; its cash is dirty), +3 notoriety,
and with `loot.car.seen` (0.2) someone saw (a wanted star and a police report). A missed pin: the alarm (a wanted
star, +4 notoriety, a police report: 034's officers come).

## Finds while walking

When a walk arrives (a trigger on `trips`: the route length checked by 016's movement rules), each 100 m is a chance
of `loot.find_per_100m` (5 %, times luck) to find coins ($1-5), an empty bottle, or now and then a lost wallet or phone
(the `walk` rows of `loot_table`), at most `loot.finds_per_hour` (6). Things go into a free pocket (or are left, and
said so); the page tells each find once.

## Lost wallets and phones

A lost wallet holds $15-104 and a made-up owner's name. `POST /api/loot/keep {slot}`: the cash is yours (dirty), the
wallet stays an empty wallet, +1 notoriety. `POST /api/loot/return {slot}` at a police station (029's places, in
reach): a clean reward of `loot.return_share` (25 %) of what was in it, at least `loot.return_min` ($20) ($40 for a
phone, `loot.phone_reward`), and +1 reputation. A lost phone can also be sold at a pawn shop.

All cash goes through `loot_pay(player, amount, dirty, kind)` (ledger kinds end in `_dirty` when dirty), the one place
to switch to physical clean and dirty cash when session 1's migration 038 lands.

## Tests

`tests/api_test.sh` (spots made and stable, in person, the server's search time, the container and taking from it,
cooldowns, opened once, cars not searched, guests, the lockpick played and checked, notoriety, the alarm and the
police report, a script refused, finds per distance and the hourly cap, shown once, keeping a wallet (dirty), handing
in at a police station (reward, reputation), row level security). `tests/browser/loot.js` searches a bin and plays
the lockpick for real on a desktop, a bin on a phone, and keeps a lost wallet found on a walk.
