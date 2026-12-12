# Physical cash (migration 040)

The owner asked: "i want cash to be physically in the inventory same with dirty cash", and "the player can stack it up
25k".

## How it works

* **Cash is banknotes in your pockets.** It is an inventory item:
  * `cash`: clean banknotes;
  * `dirty_cash`: marked bills, crime money.
  * A stack holds up to `cash.stack_max` ($25,000) in one slot. $60,000 is three stacks: 25k, 25k and 10k.
  * Money weighs `cash.dollars_per_gram` ($100 a gram, so $25,000 is 250 g). That counts toward what you carry and
    how fast you walk.
  * New money fills your pockets from the last slot backwards, so the hotbar's first slots stay free.
* **The numbers and the notes stay the same, both ways.** `players.cash` (clean cash on hand) and
  `players.dirty_cash` are kept equal to the stacks by triggers:
  * When the number changes (a price, a wage, a fine, a bribe), stacks are added (topping up first) or taken away
    (the smallest first). Every price in the game, and every other session's code, keeps working.
  * When stacks move (dropped on the ground, picked up, taken), the numbers follow.
* **More than you can carry goes to the bank.** Clean cash that does not fit in your pockets is paid into the bank,
  with a ledger line. Dirty cash that does not fit is lost.
* **The bank stays a number.** Deposit and withdraw move money between the bank and your pockets. A withdrawal must
  fit in your pockets. The bank only ever counts clean cash, so dirty money cannot be deposited; laundering comes
  later, with session 2.
* **Where money goes:**
  * Crime pays dirty cash. A robbery's loot (`street_resolve`, including the luck bonus from training) arrives as
    dirty stacks. Other crime payouts call `cash_dirty_add(player, amount)`.
  * Honest money is clean. Errand pay and wages arrive in your pockets; property income and sales go to the bank.
  * Buying a property or an upgrade takes cash on hand first, then the bank (`money_pay`).
* **The police take dirty money.** Any arrest takes all of it: being jailed by any path (a trigger on
  `jailed_until`), or a fine (`police_arrest`). It is recorded in the ledger as `confiscated`.
* **Stores do not buy money.** You cannot sell a stack of notes to a store or pawn shop.
* **The ledger follows cash on hand.** The sum of a player's ledger is their cash. The bank part of a payment is in
  the ledger line's note.
* **The move:** every player's cash on hand became stacks when the migration ran (`cash_backfill`). What did not fit
  went to the bank. The migration checks that every dollar is kept, and fails otherwise.

## What you see

* **The HUD:** CASH is clean cash on hand. Dirty cash shows under it in red ("+$1.2K dirty") while you carry any.
* **Inventory and hotbar:** stacks of notes (green) and rolled wads (red) show their amounts ($25k, $1.2k), with the
  exact sum on hover.

## For other code

* Add crime money with `cash_dirty_add(player, amount)`; it returns what could not be carried.
* `cash_room(player, kind)` is how much more of a kind fits in the pockets.
* Laundering: `UPDATE players SET dirty_cash = dirty_cash - x, cash = cash + y` in one statement; the triggers move
  the stacks.
* `money_pay(player, amount, kind, ref)` pays a big price. `money_to_bank(player, amount, kind, ref)` pays into the bank.
