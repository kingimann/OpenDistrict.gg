# The phone

Owner, 2026-12-12: "add a phone the player can use, go from flip to iphone type phone users can upgrade". Migration
`031_phone.sql` (server), `client/src/phone.ts` (the overlay), `tests/browser/phone.js`.

## The four phones

Our own made-up models, drawn by the page (CSS, no images). No real brands or look-alikes: `tests/brand_check.py` checks
the names and blurbs against `tests/brands.txt` (which now lists phone makers and models too) and refuses any word of a
phone's name within two letters of a brand.

| Tier | Model | Frame | Apps | Price | Battery |
|---|---|---|---|---|---|
| 1 | Clamby Flip | an open flip phone: a lid with a small amber screen, a hinge, a keypad | calls, texts | $60 | 100 h |
| 2 | Brickle K3 | a candy-bar keypad phone with a small colour screen | + map, notes | $180 | 67 h |
| 3 | Slabbit S | an early touch-screen phone: thick bezels, a round home button | + routes, bank, properties, jobs | $650 | 29 h |
| 4 | Glimmer Pro | a modern phone: thin bezels, a camera hole, a gesture bar | + market, news, camera | $1,600 | 22 h |

The keypad phones show a menu list: tap a row, or use the keypad (up, down, OK; Back; the red key goes home) or the
keyboard's arrows, Enter and Escape. The smartphones show a grid of apps.

## A starter phone (migration 069)

Every new player starts with a flip phone. It is free, sits in the first pocket, and comes with its own number and a
welcome text from the network. It is given once: by `phone_starter`, when the player's inventory is first made
(`inv_player`), which a trigger on `players` does at sign-up. Players who never had a phone got one when 069 was
applied. A player with no room in their pockets gets none, and can still buy one. The model is a setting:
`phone.starter_tier` is 1 (the flip phone), and 0 turns starter phones off. The tests that start from no phone set
it to 0.

## Rules (all on the server)

* **Buying** in person at a phone shop (029's places of kind `phone`, within `places.reach_m` and open; migration 033).
  Paid from cash (ledger kind `phone`). A new phone takes the old one in part
  exchange for `phone.trade_in` (25 %) of its price times its condition, and keeps the number (555-xxxx).
* **Battery:** runs down by the model's rate per hour, and by each use (`phone.cost.*`: a call 1 %, a text 0.3 %, the
  camera 1 %, any other app 0.5 %; looking at the call or text list is free). Charges at the model's rate per minute
  on the charger, at home (the place the player rents) or at a property they own; walking off ends the charge (the
  first journey since it went on). At 0 nothing works.
* **Damage, theft, loss:** a failed carrying or dog-walk errand can drop it (`phone.drop_chance`, `phone.drop_damage`);
  a gang fight hurts it (`phone.beating_damage`) or takes it (`phone.steal_chance`); running from a failed pickpocket or
  mugging can lose it (`phone.lose_chance`). Condition 0 is broken: nothing works until it is repaired at a phone shop
  (`phone.repair_share` of the price times the damage, at least `phone.repair_min`). A stolen or lost phone is gone;
  the phone screen says how, and offers the models.
* **Apps** work only on a phone that has them, is not broken and has battery; the server refuses anything else
  (`POST /api/phone/app {app, do?, ...}`).

| App | What it does |
|---|---|
| calls | the police (they know a wanted caller's voice), a taxi (none running yet), the person whose errand you are doing (where to go, and once an errand, `phone.more_time_minutes` more), people you know (once a day a call makes them like you a little more; angry people don't pick up) |
| texts | texts from the network, from errand givers (the details when they hire you), and set messages to people you know (they answer) |
| map | you, home and the errand, to scale, north up (our own drawing) |
| notes | up to `phone.notes_max` notes of 140 characters; tap one to delete it |
| routes | home and the errand: tap to open the walking route |
| bank | cash and the last 20 payments |
| properties | what you own and what it earns; tap for the route |
| jobs | places hiring within 1.5 km, with the pay; tap for the route |
| market | the cheapest properties for sale within 2 km; tap for the route |
| news | the latest public events |
| camera | a picture of the game's own map where you stand (never a photo of a real place), kept in this browser (9) |

## API

`GET /api/phone/status`, `POST /api/phone/buy {tier, property?}`, `/charge {property?}`, `/unplug`, `/repair
{property?}`, `/app {app, do?, to?, say?, text?, id?}`; types in `server/game/messages_games.okay`. Routed by
`phone_request` in both servers (`server/game/api.okay`, and `api_route` for the SQL API).

## Inventory (migration 033)

A phone is a thing in the player's inventory (item kinds `phone_1` to `phone_4`, with the model's weight; `meta`
`{phone: id}` links it to its `player_phones` row). It works only while it is in the player's own inventory: dropped,
left in a container or sold to a pawn shop, its apps do nothing and the phone shows "Not on you". A player with no phone
of their own who picks one up (off the ground, from a pawn shop) makes it theirs. Buying needs room in the pockets (or
nothing is bought); a phone taken in part exchange, stolen or lost leaves the inventory.

## Tests

`tests/api_test.sh` (no phone, models, in person at a phone shop only, in the inventory and its weight, dropped and picked up, found by someone else, full pockets, buying, the ledger, apps by tier, the welcome text,
calls, a wanted caller, battery use, part exchange keeping the number, the bank, notes with markup dropped, the map,
jobs, a dead battery, charging at home only, charging by the minute, walking off ends the charge, running down, lost,
dropped until broken, repairs, an errand giver's text and call for more time, texting a contact, row level security);
`tests/browser/phone.js` buys and uses every tier on a desktop and a phone.
