# Street life: pedestrians, police, crime and events

Owner, 2026-12-12: "i want pedestrians to be randomly walking around, have different moods, etc, police walking around,
crime happening, etc".

This is the "pedestrians, local events, street crime" part of `docs/MOVEMENT.md`. Two halves:
* **People on the street** are simulated in the browser, deterministically, so every player looking at the same street
  sees the same people at no cost to the server.
* **What happens** (crimes, events) is decided on the server, so it is shared and can't be faked.

No real names or brands, our own simple art, game-like and not graphic. Every rate and probability is a setting.

## Pedestrians (client, deterministic)

* **Seed:** a pseudo-random generator seeded by (zoom-17 tile, 30-second time bucket). Anyone viewing the tile in the
  same bucket gets the same people, the same paths and the same moods.
* **Paths:** they walk along the road graph the page already builds for route finding (`client/src/travel.ts`), at
  1.2–1.6 m/s real speed, turning at junctions by the seed.
* **How many:** density by area type (more near shops and offices, fewer in industrial areas), by the local hour of the
  city (busy at noon and early evening, few at 4 a.m.) and by neighbourhood condition (run-down streets are emptier).
  * Only in tiles in view, at zoom 16 and closer.
  * At most 120 on a desktop and 50 on a phone.
* **Look:** our own small top-down sprites. Body, clothing colour and accessories are chosen by the seed; drawn on the
  map canvas.
* **Mood:** happy, busy, tired, angry, scared or drunk.
  * The base mood comes from the seed, the hour (drunk only late at night) and the area.
  * Server events nearby change moods for everyone, because events are shared: people flee from a crime, gather at an
    accident, and slow down at a street performer.
* **Talking:** tapping a pedestrian, in person only, gives a made-up name from our own word lists and a line of
  dialogue by mood.

## Police (client, deterministic; server knows the same numbers)

* **Patrols:** on foot and in cars, seeded the same way.
* **How many:** depends on the district's police level, a server number per district: base + recent crime − budget
  cuts (later, territory).
* **Incidents:** police near a crime in progress head to it, using the event's place and time from the server.
* **Wanted players:** police drawn near a wanted player turn towards them.
  * This is only a hint to the player: catching is decided on the server.

## Crime and events (server, pg_cron)

* **Generating:** `run_street_events` runs every minute for areas with players in or near them. It makes `street_events`
  rows: kind, place (a point on a road), starts_at, ends_at, outcome (null until it ends) and district.
* **Kinds, with base rates per hour per active area (settings):**

  | kind | rate | |
  |---|---|---|
  | mugging | 0.6 | crime |
  | pickpocketing | 1.0 | crime |
  | break-in | 0.4 | targets a run-down or uninsured property; −5 to −15 condition |
  | fight | 0.5 | crime |
  | car theft | 0.2 | crime; vehicles in phase 2 |
  | street performer | 1.2 | event |
  | accident | 0.3 | event |
  | pop-up sale | 0.5 | event |

* **What raises or lowers the rate:** worse neighbourhood condition raises crime (× up to 2), police level lowers it
  (× down to 0.4), and player activity raises everything a little.
* **Outcomes** are drawn when an event ends: caught or got away; damage to a property.
* Events are sent to players in the area by Realtime. The page shows them on the map (an icon with a short time window)
  and pedestrians react.

## Player interaction (server, in person, anti-cheat applies)

| action | rules | result |
|---|---|---|
| talk to a pedestrian | within 30 m | flavour; sometimes a tip about a nearby event |
| witness / report a crime | within 60 m while the event runs | small cash reward and reputation; raises police level briefly |
| stop a crime | within 30 m; chance by level | bigger reward and reputation, or a beating (a short cooldown) |
| mug or pickpocket | within 30 m of a pedestrian; cooldown 2 min; not for guests (guest_rules `pvp` / street crime) | cash by area; a chance of a police response raises a **wanted level** (1–5, decays over time) |
| caught | the police response wins the server roll | a fine (% of cash) or **jail** (timestamped: no actions until released) |

* **Wanted level:** shown in the top bar. It blocks the free trip home (`players.busy_until`), and police NPCs turn
  towards the player.
* **Decided on the server:** all outcomes, with rate limits and cooldowns.
* **OkayGuard:** detectors for impossible rates, such as `CooldownBypass` and bot-like timing, feed the risk score
  (`docs/ANTICHEAT.md`).

## Drawing (owner, 2026-12-12)

People are dots for now: by mood for pedestrians (happy green, in a hurry amber, tired grey, angry red, nervous pale
yellow, drunk violet), blue with a white ring for police on foot. Cars are small top-down shapes: police cars in white
and blue with a light bar, ordinary traffic in its own paint. Cars keep to the way one-way roads go (`roads.oneway`,
migration 024) and stop at the end of one rather than turn round; people on foot walk either way. One-way roads show
arrows from zoom 16. Street life can be turned off with `?street=off` (or `openwar.street = off` in the browser).

## Phase 2: talking to people, and the street crimes (migration 025)

Tap a dot within 30 m (the server checks where you are, that the person's place is a street, and that their id is
current): **Talk** (a line by mood and time of day, sometimes a tip: a property for sale nearby, a place hiring, a rumour),
**Directions** (food, shop, hotel, office, nightlife, work: the nearest one, with the route shown), **Give money** ($10,
$50, $100: they like you more, +1 reputation once a day per person for $20 or more, at most 10 a day), **Compliment**,
**Insult** (an angry person may call the police: a wanted star), **Ask for work** (about one in five has an errand: take
something to a place a few hundred metres away within 15 minutes, paid when you are there), **Recruit** (people who know
you well join your contacts, for organisations later), **Pickpocket**, **Mug**, **Follow**, **Ignore**. Two locals per map
tile keep the same id and name all day, so the server remembers them (`street_contacts`: name, mood, how they feel about
you, recruited) and meeting them again is consistent; what happened to a person (robbed: on guard for an hour) is shared.

**Pickpocket and mug are short games the server sets and checks** (`street_challenges`): the server picks a seed and a
difficulty (the person's mood: drunk easier, scared harder; the time of day; the player's practice) and sends the game;
the page plays it and sends the inputs with their times; the server checks the answer, that it is not late, that it is
answered once (a replay is refused), and that the timing is a person's: inputs faster than `street.human_ms` after a cue,
or more time claimed than really passed, are refused and recorded as `BotTiming` evidence for OkayGuard.

* **Pickpocket:** the target's attention rises and falls; reach in while they look away, three times, never while they
  watch. Windows are shorter when it is harder.
* **Mug:** moves are shown for a moment (shorter when harder), then made in order before they run (4 to 7 moves).
* **Outcome:** success: cash (more when harder), +1 practice, and a small chance someone saw (a wanted star). Failure:
  noticed, the person angry or scared; the police come with `street.police_base` + `street.police_per_wanted` × stars:
  a fine (10 % of cash, at least $50) or, from the third star, jail (4 minutes per star: no walking, jobs or street
  actions). Otherwise a star or two. Stars fade one per 10 minutes. Not for guests; one attempt per 2 minutes.

Every chance, time, reward and cooldown is a `street.*` setting. Police on foot are not robbed in the page; the server
cannot tell them from other people yet (phase 3 gives districts a police level and the server their numbers).

## Errand mini-games (migration 030, 2026-12-12)

Owner, 2026-12-12: "for run errands make the player do mini games". Every errand now ends with a short game at the
place, issued and checked by the server like the pickpocket and mug games (`errand_games`: seed, difficulty, expiry,
answered once). "I'm here" asks for the game (`POST /api/street/errand/start`; the old `/api/street/deliver` does the
same); the page plays it in the game overlay (`client/src/errands.ts`) and sends what the player did with the times
(`POST /api/street/errand/finish`).

| Errand | Game | Harder means |
|---|---|---|
| delivery | **Parcels:** the parcel's address, and 4-8 doors; tap the right one, 3-5 rounds | more doors, closer look-alikes (14, 14A, 41, 16) |
| shopping | **Shelf:** remember 3-6 items while the list shows, then pick them off a shelf of 9-16 | longer list, bigger shelf, shorter look |
| fixit | **Pipes:** a 4×4 to 6×6 grid of straight and elbow pieces, all turned; tap to turn until the water goes from the tap to the drain | bigger grid |
| dogwalk, moving | **Timing:** a marker sweeps a bar and back; tap Walk/Step while it is in the green, 4-6 rounds | faster marker, narrower zone |
| paperwork | **Sort:** one paper at a time into Bills, Letters, Forms (and Receipts when hard) | more papers, a fourth tray, less time |

* **Difficulty** is set when the errand is given (the person, their mood, less with the player's errand practice,
  `errand.skill_*`) and shown on the chip (easy, medium, hard). The pay offered rises with it (`errand.hard_bonus`).
* **Score** 0..1 (right answers, less wrong picks; pipes: through or not, a little less for a lot of extra turning).
  At least `errand.pass` (0.5) pays the offer × (0.5 + 0.5 × score), +2 or +3 with the person and +1 practice. A fail
  pays `errand.fail_pay` (10 %) if the score was at least `errand.fail_floor`, otherwise nothing, and the person is
  angry for `errand.annoy_minutes` and likes the player 2 less. Pay is earned money (ledger kind `errand`).
* **Checked:** in order, within the game, not late; no reaction quicker than `street.human_ms` (130 ms) after a cue,
  or `errand.read_ms` (250 ms) where a new label must be read first; no answer before its round could begin (a shelf
  pick before the shelf is shown, a tap before a timing round starts); no claim of more time than really passed.
  Otherwise the answer is refused, pays nothing, and is recorded as OkayGuard `BotTiming` evidence. What the page does
  not need stays on the server: which tray each paper belongs to, the pipe's solution.
* A game left to run out (the player walked off or closed the page) is a fail, settled the next time they ask for it
  or for their street status.

Tests: `tests/api_test.sh` (every kind played well and paid, a fail and the person annoyed, a replay, a script's
timing, an impossible answer, more time claimed than passed, late, walked off, a partial score, easy and hard sizes,
what stays on the server) with `tests/errand_solve.py`; `tests/browser/errands.js` plays all six through the page on a
desktop and a phone.

## How long people stay (2026-12-12)

A passer-by is out for 3 minutes (a new generation every 30 seconds, each a third as many, so as many are out as
before). Someone the player deals with stops: while their panel or a game is open they stand still (`Street.hold`),
then walk on from where they stopped (`release`), and they stay out at least 2 minutes after the last action whatever
their age (`pin`); a local being dealt with is the only copy of them out. The server accepts a passer-by's id for
`street.ped_max_age_s` (10 minutes, migration 026). If one is gone after all (a page left open for long), the panel
says so and closes.

## A smarter street (migration 028, 2026-12-12)

**Where people go.** Everyone walks to somewhere: a place 150-400 m off in a direction of their own, then the next.
At a junction they take the street that gets them closer (four times in five; otherwise another way), and they only
ever turn back at a dead end, never in the middle of a block. Cars do the same and keep to one-way streets. Round a
corner the pavement side eases over 3 m, so nobody jumps. `tests/street_unit.mjs` checks on a grid of streets that
everyone watched keeps their id in view for 2 minutes, every step is on a street, nobody jumps and nobody turns back
mid-block.

**Memory.** The server remembers the player two ways: *notoriety* (0-100, per player, halving every
`street.notoriety_halflife_days`, 3) and *area heat* (per zoom-15 area, halving every `street.heat_halflife_hours`,
24). Crimes add to both (`street.infamy_*` settings: 2 for a pickpocketing, 5 for a mugging, 3 and 6 when it goes
wrong, times 1.5 when seen and when the mark is a gang's). A person *recognises* the player with a chance from both
(`street.recognise_*`, at most 0.85); someone who recognises you will not help you, may refuse to deal at all, and
calls the police with `street.recognised_call` (0.35).

**Witnesses and the police.** A crime someone saw, or a recognising caller, files a *report* (`police_reports`): the
place, the reason, and when the police get there (`street.police_delay_s`, 25 s). The page shows a phone over the
caller and a chip with the countdown, and an officer on foot and a patrol car (red-rimmed) set out a few streets away
and arrive at the place when due, look round for 45 s and go. When the report falls due the server settles it: still
within `street.police_catch_m` (80 m) of the place, the player is caught with `street.police_catch_base` (0.35) plus
`street.police_catch_per_star` (0.12) per wanted star (a fine, or jail at 3 stars and up); otherwise the police
searched and found no one. Leaving is the way out. People near a crime run from it (in the page, 90 m).

**Gangs.** Each area (zoom-11 tile, about 20 km) has three gangs with made-up names (our own two word lists:
"The Salt Herons") and colours; `street.gang_turf_share` (0.3) of its zoom-14 tiles are some gang's turf
(`POST /api/street/gangs {lon, lat}`). Members hang around their turf in groups of 2-4, drawn as diamonds in the gang's
colour, more of them at night, when ordinary people keep off turf (45% as many out). Dealing with them is riskier:
an insult or a failed robbery gets you beaten and robbed of `street.gang_beating_pct` (12%) of your cash, and robbing
them adds more notoriety.

**What you can see of someone** (`POST /api/street/look`, in the panel; the hidden numbers stay on the server):
occupation, age range, what they are doing, how they are dressed, what they carry, how much attention they pay, how
they would react, whether they recognise you, and the risk and reward of a crime against them (low, medium, high);
with, from the street drawn round them, whether they are alone, how many are watching and how far the nearest police
are. A mouse over someone shows a tooltip. The top bar shows notoriety, the wanted stars and the report countdown.

## How people and cars move (2026-12-12, after the owner: "how they move doesn't make sense")

**Routes.** Everyone has a destination and the whole way there, found on the street graph (Dijkstra over the road
points, `Street.route`): a place 120-450 m off for people and cars, a loop of two points round their beat for police on
foot, the reported place for police answering a call. They follow it to the end, then plan the next leg from there,
never straight back the way they came unless it is a dead end. Cars use only streets cars may use (not footways,
cycleways, steps, service lanes or pedestrian streets) and only the way one-way streets go. Routes avoid stretches
that run through a building's outline (covered passages); nobody is put on a part of the street before its buildings
are loaded.

**Where on the street.** People keep to the pavement of the street they are on: 4.2 m from the middle of a
residential street, 5.5 m on tertiary, 7 m on secondary and 8.5 m on primary roads, down the middle of footpaths and
laneways. Where a building stands close they keep in further. They change sides at junctions only. Cars drive in the
middle of their lane: the right, or the left where traffic drives on the left (`leftHand`: the UK, Japan, South Asia,
and others). They drive down the middle of a one-way street.

**Smooth.** The line followed is the route moved sideways, with mitred corners and no folds; the offset changes by at
most half a metre per metre walked. Speed is measured along that line, so nobody speeds round the outside of a
corner. Cars slow down for turns: a 90-degree turn costs about 14 m of extra "effort" over the 20 m around it. The
heading turns with the street. Cars keep 9 m from the one ahead in their lane: they brake quickly and move off
gently, never in a jump. Someone whose way ends early (a dead end, the edge of what is loaded) goes in or parks, and
fades out. Routes already walked are kept when more streets load, so nobody is sent somewhere else mid-walk.

**Checked.** `tests/street_sim.mjs` runs 10 minutes on real streets and buildings near Kensington Market, Toronto
(`tests/fixtures/street_toronto.json`). It watches everyone each second (271 people, 199 cars) and counts:

| | before (as in 0.21) | after |
|---|---|---|
| U-turns not at a dead end | 200 | 0 |
| steps off the streets | 10,725 | 0 |
| people inside a building | 4,810 | 0 |
| cars on the wrong side of a two-way street | 1,983 | 0 |
| cars against a one-way street | 1,933 | 0 |
| jumps (faster than they could go) | 182 | 0 |
| cars closer than 4 m behind another | not measured | 0 |

Watched live on the map with `?routes=1`, which draws everyone's planned route: over 2 minutes in Kensington Market
(143 people), 0 U-turns, 0 inside buildings, 0 jumps.

## The police come (migration 034, 2026-12-12)

The owner: "when peds call the police i want the police to actually come. you should be able to lose the police or pay
them off" and "add cars the police can chase you in".

* **Officers are the server's**, rows in `police_units`: on foot or in a car, each with a route along the streets
  (worked out by the game server, `server/game/police.okay`: Dijkstra over the road points round them; a car keeps
  to roads cars use; in a chase one-way streets do not stop them), departure and arrival times, and a state:
  responding, searching, chasing, stopped or done. Where an officer is, is a fraction of the way along the route by
  time, as for the player's own journeys. The page draws exactly that.
* **A call sends them** (`street_report` → `police_dispatch`): `police.units_base` (1) plus one per wanted star, plus
  one for a gang crime, at most 4; foot first, then a car, setting out 250-600 m away, timed to arrive when the
  report says.
* **At every street request the server decides** (`police_tick`, before anything else):
  * **Sight:** within 70 m on foot, 90 m from a car, the line between them crossing no building, and the player not
    inside one (having walked into a building).
  * **Chase:** seen, they come after the player, re-routed as the player moves. On foot they are a little slower than
    the player walking; a car is much faster. A car cannot follow off the roads cars use: an officer gets out and goes
    on foot.
  * **Lost:** out of sight, they go to where they last saw the player and search a circle there that grows
    (60 m, +2 m a second), for 60 s plus 30 s per wanted star. Then they give up, the report is settled and the
    wanted level starts fading again.
  * **Stopped:** within 12 m (18 m from a car) and seen. The player can offer a bribe, come quietly, or run (walk
    away: another star, and the chase is on). Doing nothing for 25 s means being taken in.
* **Bribes:** $150 × (wanted + 1) × (1 + notoriety / 50). Refused with chance 0.12 + 0.004 per point of notoriety,
  +0.2 when it is $2,000 or more. A refusal is another star and an arrest. Taken in: the jail or fine of migration 025.
  The police station's "pay off your wanted level" (029) stays.
* **On the map:** officers as blue dots and patrol cars along their routes. In a chase their lights flash (red and
  blue) and the top chip says "The police are after you: get out of sight". Stopped: a dialog with the bribe's price,
  Come quietly and Run. While officers are out the page asks the server every 2 seconds.
* All values are settings (`police.*`). Tests: `tests/api_test.sh` (one officer for a call, on a route, timed; more
  for a wanted player; seen and stopped; a bribe clears it all; a refused bribe is an arrest; a building blocks the
  view; losing them and their giving up), `tests/street_unit.mjs` (drawn along the server's route by its times),
  `tests/browser/police.js` (the chase chip, the stop, a bribe; desktop and phone).

## Busier streets of homes (2026-12-12)

The owner found residential streets too empty next to Kensington Market. Measured on a phone at zoom 17.3 at 3 pm
Toronto time (walkers on screen): Kensington 15, Briar Hill 2, the Annex 4. Two causes: residential tiles counted 1
against 1.9 for shopping streets (`AREA_FACTOR`), and people start from road points in their tile, so a tile of houses
crossed by long straight streets with no point inside it had nobody at all. Now a street starts people in every tile it
crosses, residential counts 1.7 (unmapped land 1.3), and a phone shows up to 80 people (was 60). After: Kensington
14-25, Briar Hill 6-11, the Annex 9-14, Leslieville 8-11.

## More ways to deal with people and the police (migration 070, 2026-12-15)

The owner: "Make the peds, police more smarter, more ways to interact with them". Every chance, amount and cooldown is
a setting (`street.*`, `police.spot_*`); the numbers below are the starting values, not decisions.

People (`POST /api/street/act`):

- **Ask for their number.** Someone who likes you (relationship 2 or more) gives it and texts you, so they are in your
  phone. Once per person. A stranger says "My number? We've only just met."
- **Sell something.** Pick something from your pockets (not cash or your phone). They pay 35% of its price, or 60% if
  they are well-dressed. Each person buys once a day, and nobody angry or scared buys. The sale goes on the ledger
  (`street_sale`).
- **Seen any police?** How many officers are about, and how hot the area is for you.
- **Threaten.** Lean on someone for $8-45 without the mugging game:
  - the scared and the drunk hand some over;
  - the angry, gang members and off-duty officers fight back or call it in;
  - a calm person calls the police 40% of the time.

  It is a crime: not for guests, it adds notoriety and shares robbing's cooldown.

Officers on foot (the client sends `as: "police"`; an officer will not take threats or be robbed):

- **Am I in trouble?** Your standing. A wanted player may be recognised and stopped there and then (25% + 15% a star).
- **Turn yourself in** (only when wanted). Half the jail time and half the fine.
- **Report a crime.** Report another player's crime called in within 150 m in the last 10 minutes: a $40 reward,
  +1 reputation, and the police arrive 10 s sooner. Once per report; never your own.
- **Tip off a gang.** Inform on the gang whose turf you are on: $60-160 and 5 notoriety off, once every 6 hours. The
  gang remembers: its members there are hostile for a day.

Smarter police and people:

- **Patrols spot a wanted player** out on the street with no one calling it in: 8% a minute per star, more where the
  area remembers you, never while you stand inside a building. They then send officers as a report does ("A patrol
  has spotted you. Get out of sight.").
- **People keep away from a wanted player.** With 2 stars or more, walkers within 14 m + 6 m a star step back and look
  scared (`client/src/street.ts`, `keepAway`).

Tests:
- `tests/street_more_test.sh` (30 checks).
- `tests/browser/street3.js`, desktop and phone. It covers a passer-by's new buttons, selling a cap, and an officer's
  panel and answers. It waits for a patrol by fast-forwarding the clock, then stands next to the officer.

## Phases

1. Pedestrians and police on the map (client, deterministic), talking. **Done** (`client/src/street.ts`, drawn on a
   canvas of its own over the map at up to 30 frames a second; `tests/browser/street.js`). Police numbers are a
   constant for now, until districts carry a police level (phase 2).
2. Talking to people, errands, wanted level, fines and jail, pickpocket and mug as server-checked games. **Done**
   (migration 025, `tests/browser/street2.js`). Still to come in this phase: server events and the pedestrians'
   reactions; witness and report.
3. Street crime, wanted level, police response, fines and jail; break-ins tied to property condition and insurance.
