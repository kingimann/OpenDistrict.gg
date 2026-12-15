# Money and finance (migrations 062–066)

This covers how players pay, the credit score, each bank's loans and savings, insurance, stores with their own prices,
and the daily stock market. All of the game logic is PL/pgSQL in `server/migrations/`, and the screens are in
`client/src/empire.ts` (Bank, Market and Stocks tabs) and `client/src/inventory.ts` (a shop's shelves).
`tests/finance_test.sh` covers it all. Every number is a row in `settings` or in a table, so balancing it never needs
code.

## Paying from the bank (062)

`money_out` and `money_pay` take cash first and then the bank balance. Purchases (`api_debit`), rent (`run_rent`),
property bills (`bills_settle`) and property requests now pay this way. A player with money in the bank is no longer
evicted or refused because their pockets are empty. This fixes B1 and B2 in `docs/ECONOMY_SIM.md`.

## Credit score (063)

The score runs from 300 to 850: `300 + 550 × (weighted factors)`. Its bands are Poor (below 580), Fair, Good (670+),
Very good (740+) and Exceptional (800+).

| factor | weight setting | what it reads |
|---|---|---|
| Payment history | `credit.w_history` .35 | loans repaid on time against late or defaulted ones (late costs `credit.late_cost`) |
| Amount owed | `credit.w_use` .30 | what is owed against the credit line, plus `credit.arrears_cost` for rent or bills in arrears |
| Account age | `credit.w_age` .15 | days since sign-up, full at `credit.age_days` (60) |
| Credit mix | `credit.w_mix` .10 | kinds held (loan, savings, rental or property, insurance) out of `credit.mix_kinds` (4) |
| New credit | `credit.w_new` .10 | `credit.new_cost` for each loan taken in the last week |

`credit_report` lists the factors with a note on each and the loan record. Banks set their terms and minimums by this
score (`emp_loan_limit`, `bank_offer`).

## Banks: loans and savings (063)

Each bank has a profile (prime, community, high street or street) and a row of its own in `bank_terms`. Each profile
offers loan products from `bank_products`:

| profile | products |
|---|---|
| prime | Personal loan, Premier loan (score 740+) |
| community | Personal loan, Credit builder (small; each on-time repayment adds `credit.builder_bonus`) |
| high street | Personal loan, Payday advance (small, dear, due in 3 days) |
| street | Cash loan, Bridge loan (score 580+) |

A product's rate, limit and term are multiples of the bank's own terms.

Savings accounts are opened with a deposit at a bank. Interest is paid at `bank.savings_rate_day` (.002) × the
profile's `savings_mult`, up to `bank.savings_cap`, and settles whenever the bank screen is opened. Street lenders
keep no savings. Money can be moved in or out at the bank, or on a smartphone with the bank app. Savings count in net
worth.

## Insurance (064)

Banks also sell cover for properties, vehicles and health. A quote is the base premium (`emp_ins_premium`) × the
bank's `ins_mult` × a credit factor (`insurance.credit_spread`; street lenders ignore credit) × the terms factor
(`insurance.terms_spread`, for coverage and deductible). A policy renews at the price it was sold at (`price_mult`).
Health cover pays back part of a hospital bill (`go_hospital`); the hospital screen shows how much (`cover.pays`).
Cover is bought at a bank, or on a smartphone from a bank nearby (`insurer`). Insurance counts in the credit mix.

## Stores (065)

Every general store, grocer and pawn shop gets a character the first time it is asked for (`store_profile`, kept in
`store_profiles`):

| tier | price level | goods counter buyback | weight |
|---|---|---|---|
| Budget | .80–.92 | .94 | 3 |
| Regular | .95–1.08 | 1.00 | 4 |
| Premium | 1.12–1.30 | 1.05 | 2 |

* Shelves: a store stocks lines by chance per tier (`store_stock`). Premium stores carry more, budget stores fewer.
  Each item's price is its base price × the store's level × a per-item difference (`store.item_spread`, ±8%).
  Each day one item is on a deal, `store.deal_off` (25%) off.
* Goods counter: buying costs the market price × the store's level; selling pays × its buyback (±`store.counter_spread`).
  The rates hold for that one trade only, through the `openwar.store_buy` and `openwar.store_sell` settings, so business
  auto-sell keeps the city's price.
* The Market tab shows the counter the player is at and the stores nearby (`store.compare_km`), with their tiers,
  rates and deals. A shop's inventory includes `store` (the strict `Inventory.store`, null for anything that is not a
  shop).

## The stock market (066)

The market lists ten made-up companies (`stock_companies`). Each has a sector, a base price, `drift` (how fast its
fair value grows each day), `vol`, `beta` and `yield_day` (its dividend each day, as a share of the price).
Growth companies grow fast and pay little. Steady ones grow slowly and pay more. With dividends, shares return about
what savings do, with more risk.

* **Prices move once a day (UTC).** A day's return is:
  `drift + revert × ln(fair / price) + beta × market move + sector move + own move`, capped at `stocks.max_move`.
  * The fair value is `base × exp(drift × days since stocks.epoch)`.
  * The three moves are normal draws with standard deviations `stocks.market_vol`, `stocks.sector_vol` and `vol`.
  * The draws come from a secret seed (`stock_seed`, never sent to clients). The game's code is open, so without the
    seed nobody could work out tomorrow's prices from it.
* **Closes are stored.** `stock_fill` adds closes to `stock_prices` the first time a day is asked for. Every caller
  computes the same values, so filling twice at once does no harm.
* **Headlines.** A move of at least `stocks.headline_move` gets a headline.
* **Trading.** Shares are traded at a bank, or online on a smartphone with the market app (the Glimmer Pro).
  * Buying costs the price plus `stocks.fee` (1%, at least `stocks.min_fee`), from cash and then the bank.
  * Selling pays the price less the fee, into the bank.
  * The price holds all day, so a same-day round trip loses the fees.
  * A player holds at most `stocks.max_shares` of one company. There is no trading from jail.
* **Dividends** are paid into the bank for each day held: shares × that day's close × the yield. They settle with the
  empire (`emp_settle`), for at most `stocks.dividend_days_cap` days missed.
* **Net worth** counts shares at today's price.
* **Endpoints:** `GET /api/empire/stocks`, `POST /api/empire/stocks/buy` and `/sell` with `{code, shares}`.

## Testing

`DB=openwar_test_f PORT=18095 tests/finance_test.sh` resets its own database, loads the small fixture and runs about
110 checks across these migrations.
