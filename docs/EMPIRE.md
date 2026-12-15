# The empire

The empire layer: jobs, staff, businesses, trading, research, the bank, contracts, goals, territory, and daily rewards
and spins. It lives in SQL (`server/migrations/043`–`048`, schema `openwar`) and is reached at `/api/empire/…`
(`server/game/api.okay` forwards to `empire_request`; the SQL router `api_route` does the same for the Supabase RPC
path). The browser side is `client/src/empire.ts`, opened from the house button on the right of the map.

Every request settles the player first (`emp_settle`): staff, vehicles, businesses, routes, automation, research,
courses, territory, loans, contracts, achievements and rank catch up to now, but never further than the offline window
(`offline.hours` plus modifiers) after the player was last active.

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

## Testing

- SQL end to end: the empire views and actions run through `empire_request` on `openwar_test`.
- Browser: `node tests/browser/empire.js <screenshot dir>` with the server on port 18080 (set `BASE` for another).
  - A new player sees the daily screen open by itself.
  - They claim, and the free spin lands on the prize the server logged.
  - They buy a spin, every tab draws, and they start a job, hire and buy goods.
  - The same flow runs again on a phone.
