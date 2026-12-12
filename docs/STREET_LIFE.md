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

## How long people stay (2026-12-12)

A passer-by is out for 3 minutes (a new generation every 30 seconds, each a third as many, so as many are out as
before). Someone the player deals with stops: while their panel or a game is open they stand still (`Street.hold`),
then walk on from where they stopped (`release`), and they stay out at least 2 minutes after the last action whatever
their age (`pin`); a local being dealt with is the only copy of them out. The server accepts a passer-by's id for
`street.ped_max_age_s` (10 minutes, migration 026). If one is gone after all (a page left open for long), the panel
says so and closes.

## Phases

1. Pedestrians and police on the map (client, deterministic), talking. **Done** (`client/src/street.ts`, drawn on a
   canvas of its own over the map at up to 30 frames a second; `tests/browser/street.js`). Police numbers are a
   constant for now, until districts carry a police level (phase 2).
2. Talking to people, errands, wanted level, fines and jail, pickpocket and mug as server-checked games. **Done**
   (migration 025, `tests/browser/street2.js`). Still to come in this phase: server events and the pedestrians'
   reactions; witness and report.
3. Street crime, wanted level, police response, fines and jail; break-ins tied to property condition and insurance.
