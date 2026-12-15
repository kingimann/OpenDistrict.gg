# The inventory (migration 032, 2026-12-12)

The owner: "Right when you go to loot something you can just drag it and drop it into your inventory. The players
inventory is based on what they're wearing, if they have a bag, etc. More weight slows them down."

## How it works

* **Slots** (before 067; now cells, see The grid). Everyone had 4 pockets (`inv.base_slots`). Clothes with pockets add more when worn: a hoodie 2, jeans 2,
  a work jacket 4, cargo trousers 4. Bags add more: a small backpack 6, a large backpack 12, a duffel bag 10. A new
  player starts in a hoodie, jeans and sneakers: 8 slots.
* **Worn things** go in six slots beside the grid (head, body, legs, feet, back, hands), only what fits there. A bag
  with things in the slots it gives cannot be taken off until they are moved.
* **Weight.** Every kind of thing has a weight. Anyone can carry 12 kg (`inv.base_carry_g`); bags add more (small
  backpack 6 kg, large 12 kg, duffel 9 kg). Up to half the limit you walk at full speed. Above that you slow down
  smoothly, to 60% at the limit (`inv.slow_from`, `inv.slow_at_limit`). Over the limit you cannot pick more up. The
  server stretches the walking time to match (`travel_start`), so its movement checks use the same speed. The
  inventory shows "3.3 kg / 18 kg · walking at 85%", and the bag button on the map shows the percentage when slowed.
* **Stacks.** Things of a kind stack up to a number per slot (water 6, energy bars 10). "Half" moves half a stack.
* **Containers** are inventories too: a store's shelves, things on the ground, and a robbed person's pockets. Bins
  and car boots come later. Within `inv.reach_m` (15 m; a store: `places.reach_m`) the player can take from them.
* **Every move is one server request**, checked: the thing is there, the player is in reach, the slot exists and is
  free (or the same kind with room, or a swap that fits both ways), it can be worn there, and the weight is within
  the limit. The page only animates.

## The grid (migration 067, 2026-12-15)

The owner: "i want inventory to be rob run style, functionalty wise, where one item can take up multiple slots, keep
the style you have but add that functionality / i want each clothes to have inventory slots / improve the drag and drop
function in inventory allow users to split stacks with right click".

* **Things have a size in cells** (`item_kinds.w × h`): most are 1×1; a laptop, dumbbells, folded clothes (hoodie,
  jacket, jeans, cargo trousers, sneakers) 2×1; study books 1×2; a small backpack 2×2, a large one 2×3, a duffel 3×2.
  A thing can be **turned** (`inv_items.meta.rot`), which swaps its width and height. The sizes are configurable in
  `item_kinds`.
* **Your inventory is made of sections**, each its own grid: the **pockets** everyone has (6×1, `inv.pocket_cols` ×
  `inv.pocket_rows`, which are also the hotbar), and one for **each worn thing with room** (`item_kinds.grid_cols ×
  grid_rows`): a hoodie 2×1, jeans 2×1, a work jacket 2×2, cargo trousers 2×2, a small backpack 3×2, a large backpack
  4×3, a duffel 5×2. A new player (hoodie, jeans, sneakers) has 10 cells. `item_kinds.pockets` follows (cols × rows).
* **Cell numbers never move**: the pockets are 0.., and the section of what is worn in equipment slot −n starts at
  100·n (body −2: 200.., legs −3: 300.., back −5: 500..). A thing's slot is its top-left cell. `Inventory.sections`
  lists them (`offset`, `cols`, `rows`, `equip`, `label`); every `InvItem` carries its `w`, `h` (as turned) and `rot`.
* **A trigger guards every placement** in a player's grid (`inv_grid_guard`): inside one section and over nothing else.
  A move the player makes (`/api/inv/move`) must fit exactly where it is dropped ("It does not fit there."). Anything
  else the game puts in your pockets (taking all, a gift, money, a phone, a reward) goes to the first place it fits,
  turned if need be, or is refused ("no room: your pockets are full"). Money goes to the last free cell, out of the way.
* **A worn thing with things in its section stays on** until they are moved out ("empty it first: there are things in
  it"). Taken off, it needs room for its own size.
* **Containers** (a store's shelves, the ground, a robbed person's pockets) stay one thing to a cell, shown 1×1.
* Existing inventories were repacked into the grid when 067 ran (the biggest things first; what did not fit was left on
  the ground where the player stands).

### Using the grid

* **Drag** a thing: a green footprint shows where it would land, red where it does not fit. **R** while dragging turns
  it. Dropping it on a stack of the same kind adds to the stack; on a worn slot puts it on.
* **Right-click** (or, on a touch screen, hold still on it) for a menu: **Split** (a number and a slider; the split goes
  to the first free place), **Turn**, **Use**, **Wear / Take off**, **Take / Buy / Move across**, **Drop**.
* **Double-click / double-tap** still moves across, or puts on / takes off. Off a shelf, a thing with no room in your
  grid but a free place to wear it (a backpack) is bought and worn.
* With a shop or container open the figure shrinks so your grid stays beside the shelves; on a phone the shelves come
  first and your worn things sit in a compact row.

Tests: `tests/grid_test.sh` (sizes and sections, the first place it fits, exact moves, out of a section, turning on the
way and in place, splitting and joining stacks, a worn thing with things in it, a backpack's section), and the grid in
`tests/api_test.sh`, `tests/browser/inventory.js` and `tests/browser/hotbar.js`.

## Where things come from now

* **Stores** (029's places): food & drink stores sell water, soda, sandwiches, chips and energy bars. General stores
  sell clothes, bags, tools and some food and drink. Pawn shops sell watches, necklaces, headphones, laptops and
  more, and **buy** things for 40% of what they are worth (`inv.pawn_share`). Shelves restock each day. Dragging
  off a shelf buys one at a time (ledger `buy`, `sell`).
* **Robbing someone** who had things on them leaves their pockets open for 3 minutes (`inv.pockets_minutes`), rolled
  on the server: a wallet (50%), a watch, headphones, a necklace, a snack, lock picks.
* **The ground**: anything dropped stays 30 minutes (`inv.ground_minutes`), for anyone near to pick up.

## Using it

* The bag button on the map, or **I**.
* **Drag** a thing to a slot: with a mouse, press and drag; on a touch screen, hold for a moment, then drag.
* **Double-click or double-tap**: across to the other side, or put on / take off what you can wear.
* **Half**: drag half a stack. **Drop** on the strip at the bottom to leave it on the ground. **Take all** from a
  container. Things on the ground near you show under **Nearby**.
* A store's card has **Shop** (or **Buy and sell** at a pawn shop).

## The hotbar and energy (migration 036)

Your pockets sit along the bottom middle of the map (since 067: the 6×1 pockets section, on a desktop and a phone). It is the same inventory, so things drag between the hotbar and the open
inventory both ways.

* **Pick** a slot: number keys **1-6**, the mouse wheel over the bar (over the map the wheel still zooms), or a tap.
  The picked thing's name shows above the bar for a moment.
* **Use** it: pick the picked slot again (the same key, or a second tap). Food and drink are eaten (energy back, one
  fewer); clothes and bags are put on (what was worn there swaps into the slot); a worn thing taken off goes to the
  first free slot. Tools do nothing on their own yet. `POST /api/inv/use {slot}`, checked on the server: your own
  slot, not in jail, not faster than `energy.use_gap_ms`.
* **Energy** (0-100, the thin bar above the slots) runs down by `energy.drain_per_hour` (6) and, since migration 039,
  also comes back by itself by `energy.regen_per_hour` (30: +5 every 10 minutes), so idle it rises about 24 an hour;
  training sessions spend it (docs/TRAINING.md). Below `energy.low` (25) you walk slower, down to `energy.empty_speed` (0.7) at 0; the server's walking
  time stretches to match, as it does for a heavy load. What each food gives back is `item_kinds.restore` (water 20,
  soda 12, sandwich 35, chips 10, energy bar 18). Every inventory answer carries `energy` and `energySpeed`.

On a phone the bar sits left of the right-hand buttons and above the attribution; toasts, the travel bar and the
person, place and police cards move up above it, and it hides while a property sheet is open. The building colour key
that used to run along the bottom of the map is now in the map key panel (the pin button).

## API

`POST /api/inv/kinds` → `ItemKinds`; `/api/inv/me`, `/open {inv | venue}`, `/move {from: {inv, slot}, to: {inv, slot},
qty?}`, `/take {inv}`, `/drop {slot, qty?}` → `InvView` (`me`, `other`, `line`, `cash`); `/api/inv/near` →
`InvNear`. `StreetOutcome.container`: the robbed person's pockets.

Tables: `item_kinds`, `inventories` (one per player; containers with a place and an expiry), `inv_items`
(inventory, slot, kind, qty, meta).

Tests: `tests/api_test.sh` (starting clothes and slots, a store's shelves and prices, buying, wearing a bag, stacks
and splitting, too heavy, slower when loaded, a loaded walk taking longer by the speed shown, a bag with things stays
on, stores do not buy and pawn shops do, dropping and taking all, reach, sign-in), `tests/browser/inventory.js`
(dragging for real with a mouse and with touch: buy, wear, double-tap, drop, take back).
