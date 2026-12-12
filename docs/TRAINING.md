# Character training

Owner, 2026-12-12: twelve stats separate from the character level ("a level-50 businessman can lose a fight to a
level-20 player who trains"), trained at real places on the map or at home, with energy and timed sessions, and
training places players can own. Migration `039_training.sql`, `client/src/training.ts`, `tests/browser/training.js`.

## Stats, levels and effects

Physical: strength, defense, speed, stamina, dexterity, endurance. Mental: intelligence, charisma, awareness, luck,
leadership, business (`stat_kinds`; each player's XP in `player_stats`).

* **XP curve:** reaching level L takes **25 · L · (L − 1)** XP in total, so the step from L to L+1 is 50 · L
  (level 2: 50, 3: 150, 5: 500, 10: 2,250, 20: 9,500, 50: 61,250, 100: 247,500; at most `stats.max_level`, 100).
  Level from XP: floor((1 + √(1 + 4·XP/25)) / 2).
* **Effects, with diminishing returns:** bonus(L) = **cap · (1 − e^(−(L−1)/k))**, k = `stats.k` (30). So 26 % of the
  cap at level 10, 47 % at 20, 81 % at 50, 96 % at 100. Every cap is a setting `stats.cap.<stat>`:

| Stat | Cap | What it changes (the wrapper) |
|---|---|---|
| strength | 0.5 | carrying limit + cap × base carry (`inv_carry`, 032) |
| speed | 0.2 | walking speed × (1 + bonus) (`inv_player_speed`, 032/036; the server's arrival times) |
| dexterity | 0.15 | pickpocket and mug difficulty − bonus, at least 0.05 (`street_difficulty`, 025/028) |
| defense | 0.5 | a gang beating hands back that share of what it took (`street_beating`, 028/031) |
| stamina | 0.3 | training energy × (1 − bonus) |
| charisma | 0.3 | a police bribe × (1 − bonus) (`police_bribe_price`, 034) |
| intelligence | 0.25 | errand pay + bonus (`errand_finish`, 030); training XP × (1 + 0.4 · bonus) (`stats.learn_share`) |
| business | 0.15 | property income × (1 + bonus) (`property_income`, 021) |
| luck | 0.25 | street loot from a pickpocket or mugging + bonus (`street_resolve`, 032) |
| endurance, awareness, leadership | 0 | for now: health, spotting loot, recruits come later; they can be trained already |

The police chase speed (034) and NPC talk are not changed yet.

## Energy

The one energy of migration 036 (the hotbar): 0 to 100. It now also comes back by itself: `energy.regen_per_hour` 30
(+5 every 10 minutes), less 036's `energy.drain_per_hour` 6, so about +24 an hour when idle; food still restores it and
low energy still slows walking. A session costs its energy up front.

## Sessions

| Intensity | Energy | Time | XP |
|---|---|---|---|
| Light | 5 | 1 min | 5 |
| Normal | 15 | 5 min | 20 |
| Intensive | 30 | 15 min | 50 |
| Extreme | 50 | 30 min | 90 |

XP = intensity XP × place multiplier × (1 + 0.4 · intelligence bonus), rounded. `POST /api/train/start {place, stat,
intensity}` checks everything on the server: in person (within `places.reach_m` of the place, or at home), open, the
stat taught there, not already training, walking, working a job or in jail, enough energy, the fee. The session's end
is the server's: `training_settle` adds the XP when anything reads the player's training, and the pg_cron job
`training_settle_all` every minute does it for players who are away (docs/DEPLOY_SUPABASE.md). The page's clock is
never asked. While training, a journey or a job is refused (a trigger on `trips` and `jobs`). Stopping early gives
nothing back.

## Where

New places (029's system, our own names, brand-checked), and home:

| Place | Stats | Usual fee |
|---|---|---|
| Gym | strength, endurance, stamina | $20 |
| Boxing club | defense, dexterity | $25 |
| Running track | speed, stamina | $5 |
| Library | intelligence, awareness | free |
| University | business, leadership (× 1.1) | $60 |
| Social club | charisma, luck | $30 |
| Home | strength, endurance, stamina, speed (dumbbells); intelligence, awareness, business (study books) | × 0.5, × 0.8 with the kit in your pockets |

Dumbbells and study books are sold in general stores. Parts of the map made before 039 get the new places the next
time they are asked for.

## Owning a training place

Buy the building (the usual property rules). In person, the owner sets the fee ($0 to 10 × the usual), upgrades the
equipment (levels 1 to 5, each +12 % gain; costs the kind's upgrade cost × the current level) and hires a personal
trainer for a day ($300, +15 % gain). Members pay the fee to the owner (ledger `membership`); the owner trains free.
People of the town train there too, paid as part of the property's income each hour:

income/h = members/h × fee × clamp((usual fee / fee)^1.5, 0.2, 2.5) × (1 + 0.12 · (equipment − 1)) × (1.15 with a
trainer) / (1 + 0.5 × cheaper places of the same kind within 1 km).

Later: private gyms in apartments, luxury properties with better equipment, NPC trainers with skills.

## Tests

`tests/api_test.sh` (stats and energy at start, the intensities, in person, what a place teaches, a session paid in
energy and fee, one at a time, no walking off, done by the server's clock and by the sweep, the level curve, energy
coming back, too little energy, stopping, home with and without kit, owners: fee limits, members paying the owner,
equipment, trainer, better gains, income, a cheaper competitor; every effect; the level and effect caps).
`tests/browser/training.js` trains at a gym on a desktop (done by the server) and at home on a phone.
