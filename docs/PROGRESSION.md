# Start and progression

Owner, 2026-12-12:
* "at the start i want user to choose which country, city, etc but reccommend them there country / city, basically
  there location, start wtih 5k they can only rent apartments that are really beat up"
* "small apartments nothing big, no condos"

The first hour should feel like climbing out of a bad apartment. All the numbers below are settings or table rows, so
they can be tuned without a release. Existing players keep their balances and what they own; the new start applies
to new players, guests included.

## 1. The start screen (in-game, no browser prompts)

1. **Country, then city.** The list is OpenWar's own world-cities table (Natural Earth), searchable.
   * The page suggests the player's own city first, guessed from the browser's time zone (`America/Toronto` →
     Toronto) and language (`en-CA` → Canada). There is no location prompt.
   * "Use my exact location" is an in-game button that only then asks the browser. The position is used once to pick
     the nearest city and is never stored.
   * Only cities whose map is loaded can be picked; the others say "coming soon". Today that is downtown Toronto;
     the bulk load adds more.
2. **The server picks a starter flat** near the city centre and the player stands at its door. That flat is their
   home, and the map opens there.
3. **Cash:** $5,000 (`economy.starting_cash`).

## 2. Renting: where you live

Every residential building (houses, and apartment buildings of at most 4 floors) has a fixed **condition tier**. The
tier is the game's own, worked out from the building, and does not change the owner's condition meter.

| tier     | share of buildings | rent / hour | unlocks at          |
|----------|-------------------:|------------:|---------------------|
| run-down |               40 % |         $15 | start               |
| basic    |               30 % |         $45 | level 2             |
| good     |               20 % |        $120 | level 4 and $20,000 |
| luxury   |               10 % |        $400 | level 7 and $100,000 |

* **No condos or towers.** Buildings of more than 4 floors are never rentable homes.
* **Rent** is paid every minute by the same kind of job as income (`run_rent`, pg_cron).
  * A player who can't pay goes into arrears.
  * After 24 hours of arrears they are evicted: the home is cleared, and the player keeps their place on the map and
    their cash.
* **Moving:** renting another flat ends the old lease. A locked tier shows greyed out with "Unlocks at level X / $Y".

## 3. Odd jobs: the first income

* Shops, restaurants, offices, warehouses, factories and hotels offer **odd jobs**, in person only (within 60 m, the
  movement presence rule).
* A job takes 20–40 seconds (timestamps, like trips). It pays when the timer ends: $80–$250 by kind of building, plus
  10 % per level, and 25 XP.
* One job at a time; no walking while working.
* The same building again only after 10 minutes, so players walk around the city.
* Guests may do jobs (guest_rules `local_jobs`).

Odd jobs plus walking give about $10,000–15,000 an hour of active play at level 1, and more at higher levels. Level n
needs 250 × (n − 1)² XP:
* level 2 after 10 jobs;
* level 3 after 40;
* level 4 after 90.

## 4. What unlocks when

| level / cash  | unlock |
|---------------|--------|
| start         | rent a run-down flat, odd jobs, walking |
| 2             | basic flats |
| 4, $20,000    | good flats; **buy a house** (the first property you own; about $80,000) |
| 5             | buy retail and vacant land |
| 6             | buy apartment buildings and restaurants |
| 7, $100,000   | luxury flats; offices, warehouses |
| 8–12          | factories, hotels, nightclubs, commercial complexes, casinos |

* **Buying:** the categories' `min_level` gets these values (migration 018). Property cards show anything locked
  greyed out with "Unlocks at level X".
* **Pace:** about 20 minutes to a basic flat and about an hour to the first house. From then on, owned property earns
  while the player is away, as it does today.

## 5. Home

* **Your home** is your rented flat, or a house you own and choose as home.
* **"Return home"** is free and instant once every 30 minutes (`home.return_minutes`).
  * It is refused while travelling, during a job, or while `players.busy_until` is in the future (combat and pursuits,
    later).
* **Extra residences** in other cities come later; they are closed to guests.

## 6. Guests

* A guest has 24 hours (`guest.deadline_hours`) to save their progress.
* The top bar counts it down ("Guest · 23 h left"), and reminders come at 2 hours and 15 minutes, each with a one-tap
  save.
* At the deadline, `expire_guests` (pg_cron, every 10 minutes) puts their rentals and any property back on the market
  and deletes the guest player. A guest who saved before the deadline keeps everything.
