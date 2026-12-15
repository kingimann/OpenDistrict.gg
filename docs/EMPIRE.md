# The empire

The empire layer: jobs, staff, businesses, trading, research, the bank, contracts, goals, territory, and daily rewards
and spins. It lives in SQL (`server/migrations/043`–`048`, schema `openwar`) and is reached at `/api/empire/…`
(`server/game/api.okay` forwards to `empire_request`; the SQL router `api_route` does the same for the Supabase RPC
path). The browser side is `client/src/empire.ts`, opened from the house button on the right of the map.

Every request settles the player first (`emp_settle`): staff, vehicles, businesses, routes, automation, research,
courses, territory, loans, contracts, achievements and rank catch up to now, but never further than the offline window
(`offline.hours` plus modifiers) after the player was last active.

Money and finance (paying from the bank, the credit score, bank loans and savings, insurance, store prices and the stock
market) are in `docs/FINANCE.md`.

## Files

| What | Where |
|---|---|
| Core: modifiers, requirements, money helpers, settlement | `043_empire_core.sql` |
| Activities, staff, vehicles | `044_empire_activities_staff.sql` |
| Businesses, routes, market | `045_empire_business_market.sql` |
| Ranks, research, education, licences, HQ, bank, contracts, goals, collections, territory, orgs, events, router | `046_empire_systems.sql` |
| Daily rewards and the daily spin | `047_daily.sql` |
| Content (generated) | `048_empire_content.sql` |
| Content sources | `content/empire/*.json` |
| Content tool | `tools/content.mjs` |
| UI | `client/src/empire.ts` |
| Browser test | `tests/browser/empire.js` |

## Content

Balancing numbers live in `content/empire/*.json`: goods, staff roles, vehicles, activities, businesses and upgrades
(`businesses.json`); ranks, research, courses, licences and HQ parts (`progression.json`); NPCs, contracts,
achievements, objectives, collections and events (`world.json`); and the daily ladder and wheel (`daily.json`).

```
node tools/content.mjs --check   # validate only
node tools/content.mjs           # validate and write server/migrations/048_empire_content.sql
```

The tool checks every reference: goods, ranks, research, licences, stats, places, counters and modifier keys against
what the server reads. It also checks for research prerequisite loops and licences nobody can get. It gives activities
without perks a default perk ladder. The SQL it writes is all upserts, so it can be run again after a change without
touching player data. Other tunables are rows in `settings` (`daily.*`, `territory.*`, `bank.*`, `research.*`,
`contracts.*`, `events.*`, `org.*`, `economy.*`), which admins can change at `POST /api/empire/admin/setting`.

## Daily rewards and the daily spin

**Daily reward** (`POST /api/empire/daily/claim`)
- One claim per UTC day.
- Claims in a row build a streak that walks the ladder in `daily.json` (7 days by default), then starts it again.
- Each completed cycle adds `daily.cycle_bonus` to ladder rewards, up to `daily.cycle_bonus_max`.
- Missing up to `daily.grace_days` days keeps the streak; missing more starts it again at day 1.
- Cash is paid into the player's pockets; what doesn't fit goes to the bank.
- Cash scales with `(1 + level × daily.level_scale) × price index`, so it stays meaningful without outpacing the economy.
- Goods that don't fit in storage are paid out at their base price instead.

**Daily spin** (`POST /api/empire/daily/spin`, body `{"buy": true}` to pay for one)
- One free spin per UTC day, plus bonus spins banked from the ladder or the wheel, up to `daily.spin_bank_max`.
- After those, up to `daily.buy_per_day` bought spins a day. They start at `daily.spin_cost` (scaled) and grow
  ×`daily.spin_cost_growth`; buying spins is a money sink.
- The server picks the prize by weight (`spin_prizes`) and answers with it. The client only animates the wheel to that
  segment.
- Prize kinds: `cash`, `jackpot`, `xp`, `energy`, `spins`, `goods`, `collectible`, `research`.
  - `research` takes hours off the research under way, finishing it if that's enough. With nothing under way it pays
    `daily.research_cash_hour` per hour in cash.
- Every spin is logged in `spin_log` (source, price paid, what was given), and every claim in `emp_audit`.

`GET /api/empire/daily` returns the ladder for this player (scaled amounts, done and today markers), the streak,
the reset time, and the wheel: prizes with their chances, the free and banked spins, the price of the next bought spin
and the last prize. `GET /api/empire/overview` carries a small `daily` badge (`canClaim`, `spins`, `streak`), which the
UI uses for the dot on its button. It also opens the daily screen once a day, after any other dialog has closed.

Achievements `daily_7`, `daily_30`, `daily_100` and `spins_50`, and the daily objective `obj_spin`, use the
`daily_claims` and `spins` counters.

## Alliances and diplomacy

Migration `050_empire_alliances.sql`, UI `client/src/empire_alliances.ts` (the Diplomacy tab). Organisations (046)
sign pacts with each other.

- Kinds:
  - `alliance`: allies can't take each other's turf. Influence gains in an area an ally holds are multiplied by
    `alliance.ally_area_gain`, which is 0 by default. Each ally gets `alliance.shared_bonus` of the territory bonus in
    areas the other holds.
  - `nap` (non-aggression pact): contesting the partner's turf is allowed, but only `alliance.nap_area_gain` of the
    gain counts. It costs `alliance.trust_contest` trust, at most once an hour, and goes in both logs.
  - `trade`: player-to-player market trades (`market/fill`) between members of the two orgs get
    `alliance.trade_fee_cut` of the market fee back. The buyer gets `alliance.trade_buyer_share` of it as a discount
    and the seller gets the rest. Only the fee is refunded, so no money is created.
- Rivals: a leader can name another org as a rival. Influence gains on a rival's turf get `alliance.rival_gain` more.
  When an ally named the same rival (a joint war), they get `alliance.joint_war_gain` more on top. Rivals can't ally,
  and signing a nap or an alliance ends rivalry between the two.
- Ranks:
  - Leaders propose, accept, decline and withdraw. Officers can too while `alliance.officers_negotiate` = 1.
  - Only leaders break pacts and name rivals, unless `alliance.officers_break` = 1.
  - Members can see everything, including the diplomacy log.
- Limits:
  - Active pacts per org: `alliance.max_allies`, `alliance.max_naps`, `alliance.max_trade`, and `alliance.max_rivals`
    rivals. These are checked for both sides on accept.
  - An unanswered offer expires after `alliance.proposal_hours`.
  - After a break, the pair can't sign any new pact for `alliance.break_cooldown_hours`.
- Trust per pair of orgs (`org_relations`, within ±`alliance.trust_max`):
  - Goes up for a signed pact (`trust_accept`), per day for each active pact (`trust_per_day`), and per trade under an
    agreement (`trust_per_trade`).
  - Goes down for a declined offer (`trust_decline`), a break (`trust_break_alliance` / `_nap` / `_trade`), naming a
    rival (`trust_rival`) and contested turf.
  - An alliance needs `alliance.trust_min_alliance` trust, and a trade agreement needs `alliance.trust_min_trade`.
- How it plugs in, without changing 045/046 logic:
  - A BEFORE trigger on `influence` (turf effects).
  - An AFTER trigger on `market_trades` (trade refunds).
  - `emp_territory_bonus` is replaced (the shared bonus).
- Tables: `org_pacts`, `org_relations`, `org_rivals`, `org_diplomacy_log`.
- Counters and achievements: the `pacts_signed` and `alliances_formed` counters grow for every member of both orgs,
  and `pact_trades` grows per refunded trade. They feed the achievements `diplomat` and `grand_alliance`.
  `GET /api/empire/overview` carries a `diplomacy` badge (allies, naps, trade, rivals, incoming offers).
- Routes:
  - `GET /api/empire/alliances`: the org, the player's permissions, limits, effects, active pacts with trust, offers
    in and out, other orgs (trust, pacts, rivalry, cooldown), rivals and joint wars, allied turf, and the last 30 log
    lines.
  - `POST /api/empire/alliances/propose {kind, tag|org, message?}`.
  - `POST /api/empire/alliances/accept|decline|withdraw {pact}`.
  - `POST /api/empire/alliances/break {pact}`.
  - `POST /api/empire/alliances/rival|unrival {tag|org}`.
- Tests: `tests/empire_alliances_test.sh` (`DB`/`PORT`, default `openwar_test_b`/18092) and
  `BASE=… DB=… node tests/browser/empire_alliances.js`.

## Crafting and franchises

Migration `051_empire_crafting.sql`, UI `client/src/empire_crafting.ts` (the Craft and Franchise tabs).

- Crafting: `craft_recipes` (seeded in 051) turn goods into goods worth more, or into equipment.
  - 051 adds nine goods: tailored suit, gift hamper, craft gin, performance kit, smartphone, designer handbag (illegal),
    and three `equipment` items (a new goods category): tool kit, burner phone, body armour. They sell on the market
    like any other good.
  - Where: a recipe with `stations` is made at one of your businesses of those types. The workshop's stock is used
    first, then your storage. A recipe without stations is made at home and needs research.
  - Research: 051 adds a `crafting` branch: `workshop_basics`, `artisanship`, `production_line`. Its effects are
    `craft.queue`, `craft.quality`, `craft.fail` and `craft.speed`. Dexterity and intelligence add to quality and cut
    failures (`stat_mods`).
  - Jobs queue one after another (`craft.queue_base` + research) and are settled lazily in `emp_settle`.
  - The result is rolled at the start and shown at the end:
    - Failure: chance `fail_chance` × (1 − skill × `craft.fail_skill_cut`), floored at `craft.fail_min`. A failure
      saves `craft.fail_refund` of the materials.
    - Quality: the score is skill × `craft.skill_weight` + `craft.quality` + a tool kit bonus + random(0,
      `craft.quality_spread`). The tier (crude, standard, fine, masterwork; thresholds `craft.tier_*`) multiplies the
      output (`craft.mult_*`).
  - Skill is the best available employee at the workshop. The recipe's `skill_role` counts in full, other roles by
    half, scaled by morale. Skill also speeds jobs up (`craft.speed_staff`).
  - Output goes to storage. When storage is full it goes to the workshop's stock; at home it waits until there is room.
  - Cancelling a waiting job gives everything back. Stopping a running one gives `craft.cancel_refund` of the
    materials back.
- Franchises (`franchises`, `franchise_branches`):
  - Creating a brand: you need a business of the type, the `franchising` research (while `franchise.need_research` = 1)
    and a saved account. You set a royalty within `franchise.royalty_min`..`royalty_max` and a licence fee between
    `franchise.fee_min` and `franchise.fee_max_share` × the setup cost.
  - Joining: another player pays the fee to open a branch in a building they own (the normal business opening rules
    and cost apply), or to bring a business of that type under the brand. `franchise.fee_tax` of the fee is a sink.
  - Royalties: 045's `emp_business_settle` calls `emp_business_income(b, income)` after paying income (a stub in 045,
    replaced in 051). A branch pays `royalty` × income plus any arrears with `emp_charge`. What it cannot pay is
    arrears.
  - Brand level: floor(sqrt(branches / `franchise.level_branches`)), up to `franchise.max_level`. Each level adds
    `franchise.level_bonus` of income for branches and for the owner's own businesses of that type.
  - Royalty changes: at most once per `franchise.royalty_cooldown_h`. A raise only binds new branches; a cut binds
    every branch.
  - Termination:
    - A franchisee may leave any time. They pay their arrears, plus `franchise.exit_fee_share` of the fee inside
      `franchise.min_days`.
    - The owner may drop a branch. It is free when arrears are over `franchise.arrears_limit`; otherwise the owner
      refunds `franchise.refund_share` of the fee.
    - Closing a brand drops every branch by the same rule.
    - A brand whose owner runs none of its type is suspended: no royalties, bonus or new branches.
  - The franchisee always keeps the business.
- Routes:
  - `GET /api/empire/crafting`: recipes with materials on hand, time, cost, fail chance, tier odds, value, workshops
    and what is missing; the queue and recent jobs.
  - `POST /api/empire/crafting/start {recipe, batches?, business?}`, `crafting/cancel {id}`, `crafting/collect`.
  - `GET /api/empire/franchise`: rules, my brands with branches, my branches, brands on offer, free buildings and
    businesses that can join.
  - `POST /api/empire/franchise/create {type, name, royalty, fee}`, `franchise/update {id, royalty?, fee?, open?}`,
    `franchise/close {id}`, `franchise/join {franchise, property|business, name?}`, `franchise/leave {business}`,
    `franchise/drop {business}`.
  - Both are routed by one line in 046's router to `emp_craft_route`. POSTs are refused in jail.
- Tests: `tests/empire_crafting_test.sh` (`DB`/`PORT`, default `openwar_test_c`/18093) and
  `BASE=… DB=… node tests/browser/empire_crafting.js`.

## Property: tenants, auctions, insurance

Migration `049_empire_property.sql`, client `client/src/empire_property.ts` (the "Property" tab). Settled lazily by
`emp_property_settle`, called from `emp_settle` (so on every empire request and by the sweep); `emp_sweep` also settles
ended auctions.
- Tenancy (`property_leases`, history in `property_lease_log`):
  - An owned building can be listed at a rent per period (`property.rent_period_hours`, 12). Not allowed for a
    building with a business, the HQ, your home, a city rental home, one with a tax lien, or one up for auction.
  - While it is listed or let, its own income (`property_income`, wrapped by 049) is 0: rent replaces it, and an
    empty listed building earns nothing.
  - Market rent per period: floor area x category income x upgrades x income multiplier x the neighbourhood's
    prosperity x `property.market_rent_factor`.
  - NPC tenants arrive at random. The rate per hour is `property.arrival_hour` x (0.25 + 0.75 x quality) x
    exp(-`property.rent_elasticity` x (rent / market - 1)). It is 0 above `property.max_rent_ratio`. Quality comes
    from condition, utilities, works and upgrades.
  - A tenant's reliability is `property.reliability_min` plus up to 0.45 at random, plus a bonus for cheap rent and a
    good building.
  - Each period the tenant pays with that probability, or falls behind. A tenant who is behind may catch up and pay
    `property.late_fee` on the arrears. At `property.skip_periods` periods behind the tenant skips out and the arrears
    are lost. Tenants also move out (`property.moveout_period`).
  - Rent goes to the bank (flow `rent`).
  - The owner can evict. That is free if the tenant is behind; otherwise it costs `property.evict_fee_periods`
    periods of rent.
  - The lease ends when the building changes hands.
- Auctions (`property_auctions`, `auction_bids`):
  - City auctions: `auction.system_open` unowned buildings per city, starting at `auction.system_start` of the value
    and running about `auction.system_hours`.
  - Player auctions: start at least `auction.min_start_share` of the value, for `auction.min_hours`–`auction.max_hours`
    hours, with a listing fee of `auction.list_fee`.
  - A bid must beat the high bid by `auction.min_increment` (at least `auction.min_increment_abs` x the price index).
  - The bid's money is taken into escrow and given back to the bank when someone outbids it. Raising your own bid
    takes only the difference.
  - A bid in the last `auction.snipe_minutes` extends the auction to that much from now.
  - When an auction ends, ownership transfers. The seller gets the price less `auction.seller_fee`, plus income due
    up to the sale. A city auction's money leaves the game. With no bids it is unsold.
  - If the property is no longer available (sold, lien, someone lives there), the auction is called off and the bid
    refunded. A seller can call off an auction that has no bids.
- Insurance (`insurance_policies`, every loss in `asset_incidents`):
  - Policies cover a property, business or vehicle, with coverage 50/75/90% and a deductible of 5/10/20% of the
    insured value.
  - The premium per `insurance.period_hours` is value x `insurance.rate_<kind>` x coverage x
    (1 - deductible x `insurance.deductible_discount`) x (1 + `insurance.claim_load` x paid claims in the last
    `insurance.claim_memory_days`) x risk. Risk is higher for criminal businesses (`insurance.criminal_load`) and lower
    with vehicle security parts and property security.
  - Premiums are charged in advance, lazily. A premium that cannot be paid lapses the policy.
  - A policy ends when the asset is sold or gone.
  - Payout = (min(loss, insured value) - deductible) x coverage. Police raids are paid at `insurance.raid_cover`.
    The payout goes to the bank (flow `insurance`).
  - The old 021 `insured` flag counts as `insurance.legacy_coverage` cover, with `insurance.legacy_deductible`, for a
    property with no policy.
  - Losses: the older migrations had no fire, theft or raid losses to hook into, so 049 rolls incidents per asset
    during settlement, at rates per day:
    - fires `property.fire_day` (condition damage, half a business's stock);
    - burglary `property.burglary_day` (less with property security);
    - business robbery `property.robbery_day` (fewer with guards);
    - police raids on criminal businesses `property.raid_day` x (1 + notoriety / 50): the stock is seized, plus a fine
      `property.raid_fine`;
    - vehicle theft `property.vehicle_theft_day` (not a vehicle in use);
    - crashes `property.vehicle_crash_day`.
  - World events raise some rates: heatwave (fires), crackdown (raids), recession (burglary).
  - Any other system can report a loss with `emp_insurance_claim(player, kind, ref_id, loss, cause)`. It records the
    loss, pays what is covered and returns the payout.
- Routes:
  - `GET /api/empire/property` (also `auctions`, `insurance`): owned buildings with market rent, quality and lease;
    rent history; open and finished auctions; escrow; policies, insurable assets with quotes, and recent losses.
  - `POST property/lease {property, rent}` (list, or change a vacant listing's rent), `property/unlist {property}`,
    `property/evict {property}`.
  - `POST auctions/list {property, start, hours}`, `auctions/bid {auction, amount}`, `auctions/cancel {auction}`.
  - `POST insurance/buy {kind, id, coverage, deductible}`, `insurance/cancel {policy}`.
  - POSTs are refused in jail.
- Tests: `tests/empire_property_test.sh` (`DB`/`PORT`, default `openwar_test_a`/18091) and
  `BASE=… DB=… node tests/browser/empire_property.js`.

## Doing things in person (migrations 055–059)

Owner's rules (2026-12-15): the menus show what exists, but things are done where they happen.

| What | Where | Migration |
|---|---|---|
| A job | the kind of place in `activities.near` (`content/empire/activities.json`): flyers at a job board, deliveries at a food place, car wash at a gas station… The jobs list shows where, the nearest one and **Go there** (plans the walk on the map). | 055 |
| Deposit, withdraw | at a bank, while it is open | 055 |
| Borrow | at a bank, on **that bank's** terms (below) | 059 |
| Balance, repay a loan | at a bank, or anywhere on a smartphone with the bank app (Slabbit S, Glimmer Pro; not the flip or keypad phones) | 058 |
| Buy and sell legal goods | at a general store or food place, or anywhere on a phone with the market app (Glimmer Pro) | 055, 058 |
| Buy and sell contraband | at a pawn shop or the black market | 055 |
| Train the body | at a gym (every physical stat but driving) | 055 |
| Train the mind | at a school (a new kind of place: every mental stat) | 055 |
| Buy a bicycle or scooter | at a bike shop (a new kind of place) | 058 |
| Buy a car, van or truck | at a car dealer (no more delivery) | 058 |
| Hospital treatment | at a hospital: $3 a missing health point | 057 |

`GET /api/empire/here` says which place the player is standing at.

**Working at it** (056). A job or a training session still finishes on its own clock, but playing it in person makes
it finish sooner: `POST /api/empire/activities/push` and `POST /api/train/push` take `{score}` (0 to 1, from the
minigame). Each push takes `score × inside.*_share` of the whole time off. Pushes count at most every
`inside.*_gap_s` seconds, and no more than `inside.*_cap` of the time can come off in all. So perfect play earns no
more than the job pays. It only gets there sooner.

**Banks** (059). Each bank gets a profile once, from its id. The profiles are in `bank_profiles`:

| Profile | Rate | Lends | Term | Credit wanted |
|---|---|---|---|---|
| Private bank | 0.65× | 0.9× | 14 days | 60+ |
| Community bank | 0.85× | 0.6× | 10 days | 30+ |
| High street | 1.0× | 1.0× | 7 days | 15+ |
| Easy lender | 1.7× | 1.6× | 4 days | none |

Each bank also varies by up to `bank.terms_spread` (±15%) around its profile's rate and limit. The terms are kept in
`bank_terms`. The rate multiplies 046's rate, which comes from the player's credit score. The limit multiplies 046's
limit, which comes from net worth and credit, less what is already owed. A loan remembers its bank. The bank screen
shows this bank's terms, and the banks within `bank.compare_km` with their terms, so the player can shop around.

**Vitals** (057). Health, hunger and thirst run from 0 to 100, beside energy.
- Hunger falls 4 an hour and thirst 6 an hour.
- Health heals 6 an hour while both are above 25.
- Health falls 8 an hour while either is at 0, but never below 5.
- Food fills hunger, drinks fill thirst, and bandages and first aid kits heal. Food stores sell them.
- A street beating costs 20 health, less the defence stat.
- Below 25 health, walking slows.
- They show above the hotbar.

**Level titles** (058). Each of the 50 levels has a title in `level_titles`, shown beside the level. Past 50, the
player keeps the last title with a number: Kingpin 2, Kingpin 3 and so on. `GET /api/empire/levels` lists them.

## Economy simulation

- `tools/economy_sim.sh` (with `tools/economy_sim.sql`, `tools/economy_sim_city.py`, `tools/economy_sim_report.py`)
  wipes a database (`DB`, default `openwar_test_d`), migrates it, and simulates players of six play styles for
  `DAYS` (365) through `empire_request` and the older economy's functions, on a settable clock (`openwar.now()`
  shadows `now()`). It adds no route and no setting to the game.
- The results, the method and balancing recommendations are in `docs/ECONOMY_SIM.md` (its tables are rewritten by
  each run).

## Testing

- SQL end to end: the empire views and actions run through `empire_request` on `openwar_test`.
- Browser: `node tests/browser/empire.js <screenshot dir>` with the server on port 18080 (set `BASE` for another).
  - A new player sees the daily screen open by itself.
  - They claim, and the free spin lands on the prize the server logged.
  - They buy a spin, every tab draws, and they start a job, hire and buy goods.
  - The same flow runs again on a phone.
