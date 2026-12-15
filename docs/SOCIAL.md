# Friends and parties

Owner, 2026-12-12: "add a friends system and party system too". Migrations `035_friends.sql` and `037_party.sql`
(server, SQL, routed by `social_request` in both servers), `client/src/social.ts` (the panel and the map layer),
`tests/browser/social.js`.

Accounts only: guests are refused (`guest_rules` `friends`, `party`, `chat`, `send_money`) and cannot be asked either.

## Friends

* **Requests by player name** (any letter case): sent, accepted, declined, cancelled. Asking someone who already asked
  you makes you friends. At most `friends.requests_per_hour` requests an hour and `friends.max` friends.
* **Remove** a friend; **block** anyone: no requests, messages or party invites either way, and a friendship ends.
* **The list:** online (seen within `friends.online_minutes`), last seen, unread messages, and the city they are in
  (Natural Earth's places, migration 013) only when that friend has turned on "Friends can see which city I'm in"
  (`players.share_location`, off by default).
* **Profile card:** name, level, properties owned, a notoriety band (unknown, known locally, notorious, infamous; never
  the number), friends in common. Initials stand in for the avatar until there is a character creator.
* **Direct messages** between friends only: at most `dm.max_length` (300) characters, `dm.per_minute` (10) a minute,
  the same text twice in a row refused, links refused, words on `names.blocked` masked (****); the last `dm.keep` (200)
  of each conversation are kept. The phone's Texts app can show them later.

## Parties

* **Up to `party.max` (5).** Start one (or invite, which starts one); the leader invites friends (an invite lasts
  `party.invite_minutes`); accept or decline; leave; the leader kicks and hands over the lead. When the leader leaves,
  the member who joined first leads; the last to leave ends the party.
* **Party chat** (the same cleaning as messages, `party.chat_per_minute`), with the game's own lines (joined, left,
  gave, a new meeting point).
* **On the map:** every member's place (`travel_position`, the same as the server's movement rules) as a marker with a
  name, and one shared **meeting point** anyone in the party sets (at the map's centre) or clears. "Meet up" and "Go
  there" open the walking route. Drawn on a layer of its own over the map (`#party-layer`), placed from the map's
  centre and zoom, so the map itself is not changed.
* **Giving** cash or a thing from your pockets to a member, in person: both accounts, the same party, within
  `give.reach_m` (15 m) of each other and neither on a journey; at most `give.max_cash` ($5,000) a gift,
  `give.daily_cash` ($20,000) a day and `give.per_hour` (20) gifts an hour; the receiver needs room (and must be able
  to carry it). Every gift is logged (`party_gives`, with the distance) and goes in both ledgers (`gift_out`,
  `gift_in`). An account younger than `give.new_account_hours` (48) handing out more than `give.new_account_flag`
  ($2,000) in a day is OkayGuard `EconomyDelta` evidence: throwaway accounts cannot quietly funnel money.

## Later

Shared errands and jobs with split pay; co-op crimes (one distracts, one pickpockets, the witness logic counting the
distraction); a shared wanted level for a crime done together; a trade window with both sides confirming.

## API

`GET /api/friends/list`; `POST /api/friends/request {name}`, `accept {id}`, `decline {id}`, `cancel {id}`, `remove
{id}`, `block {id|name}`, `unblock {id|name}`, `privacy {shareLocation}`, `profile {id|name}`, `messages {id}`, `send
{id, text}`. `GET /api/party/status`; `POST /api/party/create`, `invite {id|name}`, `accept {party}`, `decline
{party}`, `leave`, `kick {id}`, `lead {id}`, `chat {text}`, `waypoint {lon, lat, label}` (or `{}` to clear), `give
{to, cash}` or `{to, slot, qty?}`. Types in `server/game/messages_games.okay`.

## Tests

`tests/api_test.sh` (requests by name, refusals, guests, accepting, asking back, privacy of the city, the card and
mutual friends, messages: cleaning, links, rude words, length, repeats, unread and read, the rate limit; parties:
create, invite, accept, decline, members' places, chat, the meeting point, giving cash and a thing, every gift logged,
caps, in person only, party only, a new account flagged, the daily cap, lead, kick, the last to leave; blocking;
row level security). `tests/browser/social.js`: two players (a desktop and a phone) add each other, message, party,
see each other on the map, set a meeting point, chat and give cash.

## In the game menu, and the together bonus (060)

Friends and Party are the "Social" sections of the game menu (`client/src/gamemenu.ts`), with a dot on each when
something waits (a request, an unread message, an invite). Each is two columns: the list (friends; the party, its
members with how far they are, invites, the meeting point) and the detail (a friend's card or your messages; party chat).
A party shows on the map as a small panel (members, online, distance; click one for a route to them).

Being together pays: each other party member online within `party.bonus_m` (75 m) adds `party.bonus_reward` (10%) to
what jobs pay and `party.bonus_success` (5%) to their chance of going well, up to `party.bonus_max` (2) members. It is an
empire modifier (`emp_mod` 'activity.reward' / 'activity.success'), so everything reading those gets it; the party
status carries `bonus` ({nearby, metres, reward, success, perMember, max}).
