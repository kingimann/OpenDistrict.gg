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

## Going inside (interiors, 2026-12-15)

The owner: "for bank, jobs, gym, i want to make it so its like there actually going inside store etc", "I want it to
be 2.5 d", "I want it to be a pop up mini game not a full screen game".

* **The bank first.** In person (within reach, open), a bank's card offers **Go inside** instead of the old Balance,
  Deposit and Withdraw buttons. It opens a pop-up over the dimmed map (`client/src/visit.ts`) with the bank's room drawn
  in 2.5D (`client/src/interior.ts`): an isometric room on a canvas, two back walls, furniture as solid boxes, all drawn
  from shapes (no pictures of real places; the name on the wall is the place's own made-up name).
* **People** are the game's own characters (the man and the woman of `kian.ts`): the player's look walks where they tap,
  round the furniture (A* on a half-tile grid, then straightened); tellers, a banker and a guard wear name badges;
  two customers wander between the counters, the ATM and the bench.
* **Using things:** tapping a counter walks the character up to it first, then opens its sheet in the pop-up. Window 1–3
  (teller): deposit, withdraw, balance, with an amount and quick chips. ATM: $20/$50/$100/$200 out, balance. Loans
  desk: "See offers" opens the game menu's Bank (loans, savings, credit; migrations 063–064). Every move is still
  `POST /api/places/use`, so the server checks reach, opening hours and money exactly as before; refusals show in the
  sheet and the teller says so.
* **Phones:** the room is drawn closer and the camera follows the character; drag to look round. Esc, the × or a tap
  outside the pop-up leaves; so does walking out of the door.
* **Talking:** anyone in the room can be tapped (tellers Maya, Theo and Priya, Ruth the banker, Dez on the door, the
  customers Marcus and Lena): the character walks up, they face each other, and a conversation opens with a few things to
  ask, answered in speech bubbles. Staff can also take the player to their service ("I'd like to bank some money" opens
  that teller's window). What people say changes nothing in the game.
* **A bank account and a debit card (migration 072):** money goes into or out of the bank only with an account, opened
  free at a teller ("Open an account"), which hands over a **debit card**: an item in the pockets with the account's
  number. The ATM needs the card on you; a teller does not. A lost or stolen card: a new one at a teller for
  `bank.card_fee` ($5, from the account; free the first time for players who had money in the bank before 072, who keep
  their account). Phone banking already sent cash moves to a counter, so the same rule holds there.
* **Things to use (072):** the water cooler (thirst +15, once every 10 minutes) and the bench (energy +8, once every 15
  minutes) are the server's (`POST /api/places/use` actions `water` and `rest`, in person; which places have them:
  `inside.water_kinds`, `inside.rest_kinds`); the leaflet stand has the bank's leaflets.
* **The whole bank, in the room (073, 074):** the teller has tabs: **Chequing** (deposit, withdraw, balance, a new
  debit card), **Savings** (between chequing and this bank's savings, when it keeps them), **Card** (the credit card's
  bill: pay the minimum or all of it from chequing) and **History** (the statement: every move on chequing with what
  it was for, newest first). The loans desk: **Loans** (this bank's offers with rate, term and limit; borrow; repay),
  **Credit card** (apply; limit, owed, available; replace; cancel) and **Overdraft** (apply; limit, used; cancel). The
  ATM: **Debit** (cash out with the debit card) and **Credit** (a cash advance on the credit card).
  * Credit cards (073): approved at `card.min_score` (580) and up, the limit growing with the score
    (`card.limit_base` + `card.limit_per_point` × points over, at most `card.limit_max`); an item in the pockets.
    A purchase that cash and chequing cannot cover goes on the card when it is on you (`money_pay`); a cash advance
    costs `card.advance_fee` (5 %). Interest `card.rate_day` (0.4 %) a day; a statement every `card.statement_days`
    (7) with a minimum (`card.min_pay_share` 10 %, at least `card.min_pay` $20); missing it adds `card.late_fee`
    ($25) and costs `card.late_credit` (4) credit; paying it off builds credit.
  * Overdrafts (074): approved at `od.min_score` (600) and up, limit `od.limit_base` + `od.limit_per_point` × points
    over (at most `od.limit_max`). Withdrawals and purchases may take chequing below zero down to the limit (a trigger
    replaces the old `bank >= 0` check with "not below minus your overdraft"); `od.rate_day` (0.3 %) a day on what is
    overdrawn. Cancelled only when back at zero or above.
  * The statement (074): a trigger keeps every change to chequing in `bank_txns` (amount, balance after, time); what it
    was for comes from the ledger lines of the same transaction.
* **Every other place (rooms, 077):** the owner: "now add interiors for all places". Every kind of place has a room
  (`client/src/rooms.ts`, opened by `visit.ts` as the bank's is): a kit of furniture drawn in the same style (counters
  with tills, shelves full of goods, drinks fridges, glass display cases, desks with screens, benches, water coolers,
  hospital beds, bookshelves, the street's cars at room scale and up on lifts, bikes on stands, treadmills, a bench
  press, dumbbells, punching bags, a boxing ring, a bar with stools, crates), each room with named staff in badges and a
  customer or two, signs with the place's own name, posters, windows, clocks and lamps. A room is the same every visit
  for the same place (seeded by its name). Each usable thing names a service the server already has for that kind of
  place, so nothing new is decided in the room:

  | Place | In the room | What it opens |
  |---|---|---|
  | Food & drink, General store | shelves, aisles, a fridge, the till | the shop (the inventory's shop pane) |
  | Pawn shop, Black market | display cases, the counter; goods on a table | buy and sell (the shop pane) |
  | Gas station, Garage | the counter, the front desk | "look around" (`places/use look`) |
  | Garage | a car on the lift, a car to fix, the tool chest | the Jobs list (work done at garages) |
  | Chop shop | a stripped car on blocks, the fixer's desk | notes; "look around" |
  | Hospital | reception, a bed, a water cooler, first aid | treatment (`/api/empire/hospital`, the cost by health); rest; water |
  | Police station | the front desk, a bench, lockers | paying off a wanted level (`places/use pay`); rest |
  | Job board | the board, the jobs desk, a cooler, a bench | an errand (`places/use errand`); the Jobs list; water; rest |
  | Phone shop | phones on show, the counter | the player's phone (to buy one there) |
  | Car dealer, Bike shop | cars and bikes for sale, the sales desk | the Vehicles section (buying needs the dealer, 058) |
  | Gym, Boxing club, Running track | treadmills, weights, bags, the ring, the track | Training; water |
  | Library, University, School | bookshelves, tables, a blackboard, desks | Training; rest at the library |
  | Social club | the bar, the dance floor, tables, a bench | Training (charisma, luck); rest |

* **Shopping in the room (078):** the owner: "i want the buy and sell and interactions with items in mini game not in
  inventory", "npc asks if you want to pay cash or card", "make the shelfs in store actually show items". Shelves and
  fridges are stocked with products drawn as they look (bottles, cans, cereal boxes, crisp bags, jars, cups). Tapping
  a shelf opens what that store has (`places/use counter`: the shelves with prices, the wallet, the pockets) with + and
  − into a basket; **Pay at the till** walks the player to the till, where the cashier says "That's $X. Cash or card?":
  cash from the pocket, the **debit card** (on you; chequing, overdraft included) or the **credit card** (on you, within
  the limit). Each kind in the basket is one `places/use buy {kind, qty, pay}`. The till also has **Your pockets**
  (eat, drink, scratch a scratch card there and then: `eat`) and, at a pawn shop, **Sell** (`sell`, the pawn share).
* **Gas stations (078):** a visit opens on the **forecourt**: two pump islands under the canopy, the player's own vehicle
  at pump 1, another customer's car, the shop's glass front with its door, a price board. A pump: pick the vehicle,
  **hold to pump** (the tank gauge fills, slowing near full; keep holding and it overflows, and the spill is paid
  for, up to `fuel.spill_max`), then pay: card at the pump or cash inside (`pump`, `fuel {vehicle, litres, spilled,
  pay}`). The price of a litre (`fuel_price`) changes every day across the city (within `fuel.day_swing` of
  `fuel.price_l`) and from station to station (`fuel.station_spread`); the board shows today's against yesterday's.
  The shop through the door sells coffee, slushies, hot dogs, candy bars, donuts, jerky, scratch cards (usually
  nothing, sometimes a few dollars, rarely $50 or the $1,000 jackpot: `scratch.*`), lighters, sunglasses and air
  fresheners besides the usual snacks; walking out of the shop's door goes back to the forecourt.
* **Fuel (078):** every vehicle model has a tank (`vehicle_models.tank_l`: a hatchback 40 L, a sedan 55 L, a van 75 L,
  a semi 400 L; bicycles none), every vehicle its fuel (`vehicles.fuel_l`, full when bought). A job that needs a
  vehicle burns `fuel.job_share` (12 %) of its tank and is refused on less ("your sedan is low on fuel: fill up at a
  gas station").
  Shelves, notices and displays that only say something carry a `note`. Talking works in every room: cashiers,
  clerks, mechanics, the fixer, the nurse and the doctor, officers, the pawnbroker, the dealer, salespeople, coaches,
  the librarian, teachers and the bartender each have a few things to say, and some take the player to their service.
  077 lets the new rooms' coolers and benches work: water also at the gym, the boxing club and the track; rest also at
  the library and the social club (`inside.water_kinds`, `inside.rest_kinds`).

Tests: `tests/inside_test.sh` (072: cooler, bench, account, card, ATM). `tests/browser/inside.js` (desktop and phone): talking to the guard, a customer and a teller, opening an account and getting the card, the card's Go inside, walking to window 2 round the rope, a deposit,
one refused, the ATM, the server's cash and bank after, the loans desk opening the Bank, leaving. `tests/browser/rooms.js`
(desktop and phone): every other kind of place's room opens with someone in it, and each kind of thing in it, tapped,
walks the player there and its main button calls its service (90 checks). `tests/counter_test.sh` (078): the
counter, cash, debit and credit (cards on you, the limit), eating there, selling only at a pawn shop, the pump (your
own vehicle, not past full, spills paid), the daily and per-station price, the fuel check on driving jobs.
