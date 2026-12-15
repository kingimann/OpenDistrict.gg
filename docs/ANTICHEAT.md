# Anti-cheat (OkayGuard for OpenWar)

Owner, 2026-12-12: "can implement our okay engine anti cheat and add anti cheat features to stop cheating or prevent
it".

OkayGuard is OkaySpaceGameEngine's anti-cheat: module `OkayAntiCheat`, namespace `okayac`, tables `ac_*`; see the
engine's `docs/online/okay_anticheat.md` and `docs/feature_map/39-security-anticheat.md`. Its C++ core can't run in a
browser or on Supabase, so OpenWar implements the **same design**, in SQL beside the other game rules:
* the same names: `DetectKind`, `Level`, `DetectAction`, risk thresholds, evidence fields;
* the same tables and workflows: `ac_incidents`, `ac_reports`, `ac_bans`, `ac_appeals`, `ac_audit`.

So it can be connected to OkayGuard's online backend later without changing shapes.

OkayGuard's first principle applies unchanged: **"The server decides; the client only adds evidence."** A browser
can't be trusted, so almost everything below is prevention on the server.

## 1. Prevent (server authority)

| Exploit | How it is stopped | Where |
|---|---|---|
| Writing your own cash, level, place or ownership | The page can't touch any table: RLS on with no policies, and no grants to `anon` or `authenticated`. The page only calls `openwar_api`, and every change goes through a server rule | 004, 009, deploy SQL |
| Buying twice in one race, selling something you don't own | Row locks (`FOR UPDATE`) and one transaction per action; checks on owner and price inside it | 009 `api_buy` / `api_sell`, `property.okay` |
| Paying twice by repeating a request | Idempotency keys on money actions: trips today (`trips_idem`); buy, sell, upgrade, rent and jobs get `idem_key` the same way (phase A) | 016, phase A |
| Teleporting, speed hacks | The server sets every journey's start, length and time (`travel_start`); one journey at a time; arrival from timestamps; position only from the server | 016 |
| Doing things far away | `travel_near()` presence checks for in-person actions | 016 |
| Cooldowns skipped by the page | Cooldowns kept on the server (free return home, odd jobs per building) | 018 |
| Money from nowhere | Income only from `run_income` on owned property and from jobs the server timed. Cash, income per hour and levels have server caps (`economy.max_income_per_hour`, guest caps) | 003, 015, phase A |
| Flooding | Per-IP and per-player rate limits (`api_limit`), on sign-in, reports and appeals, as OkayGuard's `ac_rate_hit` | 009, phase A |
| Stolen or forged sessions | Opaque 32-byte random tokens, stored only as SHA-256 | 009, `auth.okay` |
| Many guest accounts feeding one | Guests can't trade or send money (`guest_rules`); guests expire after 24 h | 015, 018 |

## 2. Detect (risk score with evidence)

Detectors write **evidence** rows with OkayGuard's `Evidence` fields: `kind, t, value, threshold, weight, detail`. Each
adds `weight[kind] × min(value / threshold, severityCap = 4)` to the player's **risk**. Risk decays with a half-life
(`riskHalfLife`, set in minutes for a web game) and is capped (`riskCap` = 200). All of these are settings
(`detect.weight.<kind>`, `detect.*`).

| `DetectKind` | OpenWar signal | Strength |
|---|---|---|
| `Teleport`, `SpeedWindow` | A request that claims a start far from the server's place (`travel_start` refusals "does not start where you are"), counted over a window | server |
| `EconomyDelta` | Earnings per hour far above the curve for the player's level and holdings | server |
| `CooldownBypass` | Repeated attempts during a cooldown (home return, jobs) | server |
| `MessageBurst` | Bursts above the rate limits | server |
| `Malformed` | Rejected-request spikes: bad bodies, impossible ids, tampered amounts | server |
| `InputRegularity` | Bot-like timing: actions at near-constant gaps (spread under 4 % over 20 actions), or activity around the clock | server |
| `DuplicateItem` / multi-accounting (`Gameplay` category) | Accounts sharing IP or device clusters that pass money or property to one account | server |
| client signals (`Automation`, `Debugger`) | `navigator.webdriver`, devtools open; **weak evidence only**, weight-capped at `flag`, as OkayGuard caps client signals | client |

Every detection is also an **incident**, an `ac_incidents` row: `subject, rule ('srv.<kind>' or 'web.<signal>'),
category, severity 1–5, source ('server' or 'client'), level, why, evidence`. Rows are hash-chained (`prev_hash`,
`record_hash`) as in OkayGuard.

## 3. Enforce (OkayGuard's ladders)

The risk ladder (`DetectAction`) with OkayGuard's thresholds, as settings:

| risk ≥ | action | in OpenWar |
|---|---|---|
| 10 `logAt` | `Log` | evidence only |
| 25 `flagAt` | `Flag` | put on the admin review list |
| 40 `rateLimitAt` | `RateLimit` | the player's request budget is halved (`rateLimitFactor` 0.5) |
| 60 `shadowAt` | `ShadowRestrict` | money actions are refused with a neutral "try again later" |
| 90 `kickAt` | `Kick` | sessions ended; must sign in again |
| 140 `banAt` | `BanRequest` | a **temporary** ban of at most 24 h, queued for review |

A rung is left when risk drops below `threshold × releaseRatio` (0.6). Rule-based findings use OkayGuard's `Level`
(`log, warn, block, disconnect, ban`), and the in-game toast plays the part of `__ac/warn`.

**Safeguards, quoted from OkayGuard and enforced in SQL:**
* "a client-only finding never bans": a CHECK constraint like `ac_incidents_no_client_ban`.
* "an automatic ban needs server evidence from two different rules (or one of severity 5) and lasts 24 hours at most".
* "People decide permanent bans": only the admin page can make a ban permanent, and every ban carries the report id
  that justifies it.

**Players:**
* report a suspected cheater from their profile card (`ac_reports`, kind `'player'`; 20 an hour, 60 a day);
* appeal a ban in-game (`ac_appeals`: one open appeal per ban, three in all; accepted lifts the ban);
* see their own bans (`ac_my_bans`).

**Admin page** (in-game, `players.is_admin` only):
* players by risk, with the risk history and evidence;
* open reports with review notes;
* bans and lifts;
* appeals with decisions.

Every action above `warn` and every admin decision is written to `ac_audit`, which is append-only.

## 4. Client (light)

The page reports `navigator.webdriver`, devtools being opened, and unusually regular input as weak client evidence.
Nothing that matters is in the client, so nothing is obfuscated; the page is never trusted.

## 5. Phases

* **A, with movement and the start:**
  * idempotency keys on every money action, per-player rate limits, server cooldowns;
  * the evidence, incident and risk tables;
  * the server detectors already in reach: travel refusals, rejected-request spikes, earnings curve, cooldown bypass;
  * the risk ladder up to `RateLimit`.
  * Tests try each exploit and show it fails.
* **B:** reports, bans, appeals, audit, the admin page, `ShadowRestrict`, `Kick` and `BanRequest` (with the two-rule
  safeguard).
* **C:** multi-accounting and transfer detectors once trading exists; timing detectors; client signals.

Phases A, B and C are built: A in migration 020, B and C in 071. Where 071 differs from the plan above, 071 wins; the
differences are listed below.

## 6. What migration 071 built

Owner, 2026-12-15: "Look at okayengine at anticheat and add some anti cheat measures so people can't cheat".

Built from OkaySpaceGameEngine's `engine/include/okay/AntiCheat`:
* `CheatDetect.hpp` gave the evidence kinds, the risk model and the DetectAction ladder.
* `Enforcement.hpp` gave the safeguards.

Everything is in SQL (`server/migrations/071_anticheat.sql`), so the native server and the Supabase SQL API enforce the
same rules. Every number is a setting.

**The gate.** Both servers call `ac_gate(player, ip, method, path)` before every signed-in action, in place of 020's
`ac_before`. It does four things:
* spends the request budget;
* notes the player's network, as an HMAC of the address under a random key (`ac_secret`), never the address itself;
* refuses money actions on ShadowRestrict;
* times player actions.

**The ladder, all of it.**

| risk ≥ | rung | effect |
|---|---|---|
| 40 | RateLimit | half the request budget (from this rung up) |
| 60 | ShadowRestrict | the paths in `detect.shadowPaths` (street crime, jobs, the empire, gifts, property) answer "busy, try again later" |
| 90 | Kick | every session deleted |
| 140 | BanRequest | an automatic ban |

Automatic bans follow Enforcement.hpp's rule 4:
* They need server evidence from **two different detectors** in the last day, or one listed in `detect.proofKinds`
  (empty by default). Without that the ladder stops at Kick.
* They are **temporary**, `detect.banHours` and never more than 24 hours. A CHECK constraint (`ac_bans_auto_short`)
  enforces this.
* They are queued for review.
* The reason is in plain words ("Automatic, for impossible movement and money that did not add up").

**Bans.** `ac_bans` drives `players.banned_until` and `ban_reason`, which sign-in and every session already obey.
* Only an admin bans for longer, or for good.
* Lifting a ban (by an admin, or by an accepted appeal) puts the player back.
* Every ban, lift, review, report decision and appeal decision, and every rung from ShadowRestrict up, goes into
  `ac_audit`. A trigger refuses any UPDATE or DELETE on it.

**New detectors.**

| kind | signal | weight |
|---|---|---|
| `InputRegularity` | the last 20 player actions (`detect.regularityPaths`: crimes, jobs, travel, gifts, the empire's actions; never the page's own polling) are spaced too evenly: spread under 4 %, average gap 0.3-120 s | 6 |
| `InputRegularity` | actions in 20 of the last 24 hours (`ac_tick`, once a day) | 6 |
| `MultiAccount` | a gift (`party_gives`) between two accounts seen on the same network in the last 7 days (`ac_tick`); the evidence goes on the account that received it | 5 |
| `PlayerReports` | 3 different players reported someone within a day; never counts towards a ban | 4 |
| `Client` | the page's signals: `navigator.webdriver`, automation markers, 10 clicks made by a script with no real input in the half second before. Once an hour each. **Never takes risk past Flag** (Enforcement.hpp rule 1), and never counts towards a ban | 2 |

`ac_tick()` runs every 10 minutes:
* on Supabase, from the pg_cron job `openwar-anticheat`. The migration schedules it where it may; otherwise see
  DEPLOY_SUPABASE.md;
* on the native server, from its job loop.

Besides the detectors above, it runs 020's earnings scan and clears old rows.

**Players.**
* **Report:** a player reports someone with the Report button on their profile card (`POST /api/ac/report`). There are
  six reasons and an optional note. The limits are 20 reports an hour, 60 a day, and one open report per player
  reported. Guests can't report.
* **Appeal:** a suspended player sees on the sign-in screen until when, why, and what became of earlier appeals, and can
  appeal there (`POST /api/ac/appeal`).
  * A suspended account has no session, so the appeal is checked with the password: bcrypt (SQL API) or PBKDF2-SHA256
    (native server), verified in SQL. Email accounts use their Supabase sign-in instead.
  * There is one open appeal per ban and three in all. Tries are limited to 10 an hour per name.

**Admins** (`players.is_admin`) get an **Anti-cheat** page in the game menu (`/api/ac/admin/*`). Other players never
see it. On it, admins can:
* review open appeals and accept them (which lifts the ban) or turn them down;
* review open reports: look at the player, dismiss the report, or ban on it (the report is closed as actioned);
* see players by current risk with their latest evidence;
* see a player's evidence, reports, bans and the other accounts on their network (names only);
* see this week's bans, lift them and mark automatic ones reviewed.

**Tests:**
* `tests/anticheat_test.sh`: 69 checks. It tries each rung, the safeguards, the append-only audit, appeals, reports,
  signals, bot timing, round-the-clock play, gifts between accounts on one network and the admin's decisions.
* `tests/browser/anticheat.js`: reporting from a profile card, the webdriver signal, the suspension and appeal on a
  phone, the admin page, and signing in again after the appeal is accepted.

Still to come:
* device fingerprints, beyond networks;
* item hand-overs (only cash gifts are checked);
* a public transparency count of bans.
