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

## 7. Running costs and decline (owner: "for each properties i want propertie tax, utilities, etc, if they fail to pay the propertie goes to shit")

Every owned property has **bills**, charged on a timestamp schedule like rent (`run_bills`, pg_cron every minute;
settled lazily on read too). Owners pay while offline. Bills are paid automatically from cash when there is enough;
otherwise they wait, overdue. All rates are settings or table rows.

| bill | amount | notes |
|---|---|---|
| property tax | 0.20 % of the assessed value per day | assessed value = today's value |
| utilities | $0.15 per m² of floor area per hour × occupancy (70 % for homes, 100 % for businesses) | electricity, water, heating, internet in one line, itemised in the panel |
| maintenance | 3 % of gross income, plus 1 % more for every 10 points of condition below 80 | rises as the building runs down |
| insurance (optional) | 0.10 % of value per day | halves the condition lost in damage events (break-ins, fires; street life, below) |
| building fees | $0.05 per m² per hour | units in buildings of more than 4 floors |
| renters | rent (section 2) plus their own utilities: $0.10 per m² per hour of the flat | |

For a house worth about $80,000 that earns about $2,000 an hour gross, the bills come to about $105 an hour (tax $7,
utilities about $9, maintenance about $60, insurance $3 if taken). That is about 5 % of income: noticeable, never
crushing while paid.

**Condition** (0–100) is the property's `condition`, shown with the rent tiers' names:
* 0–34 run-down;
* 35–69 basic;
* 70–89 good;
* 90+ luxury.

| when | effect |
|---|---|
| any bill overdue | condition −2 an hour; a warning in-game (toast + "Pay now") and as a private event |
| ageing | −1 a day even when paid |
| utilities overdue for 6 h | **cut off**: the property earns nothing until paid |
| low condition | income and value fall with it (both × (0.5 + condition / 200)); tenants leave below 35 (income halves again) |
| any bill overdue for 48 h | **tax lien**: the property can't be sold or upgraded; warnings every 6 h |
| overdue for 72 h | **seized** by the city and put up for auction (an `auctions` row; others bid, the owner gets the sale price minus what is owed) |

**On the map:**
* properties below 35 are drawn grimier (darker, desaturated);
* cut-off ones get a boarded-up mark;
* liened or seized ones get a red notice mark.

**Repair and renovate** (in person, timestamped like jobs):
* **repair:** +10 condition for 2 % of the value, takes 2 minutes;
* **renovate:** to 90 for 25 % of the value, takes 20 minutes; the building can't earn meanwhile.

Buying run-down places cheap and renovating them is how players flip property.

**Bills panel** per property: each bill with due, paid and overdue, Pay now, and the insurance switch. A monthly-style
summary in the menu: last 30 days of income against bills, per property.
**Idempotent:** every charge is a ledger row keyed by (property, bill, period), so a run can never charge twice.
**Tests:** a fast-forwarded clock: paid → stable; unpaid → decline → cut-off → lien → seizure and auction; repair;
renovate; no double charge.
