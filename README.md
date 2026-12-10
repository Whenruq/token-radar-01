[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Whenruq/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Whenruq/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Launch Radar

A token launch radar for the make.fun bounty [token-radar-01](https://make.fun/bounty/token-radar-01).
It reads the sealed DefiLlama snapshot (758 protocols), separates the ones that already record a
token from the ones still to come, and ranks 178 pre-token protocols by an implied token value —
with a priced farm plan, a farm / thin / skip verdict, an uncertainty range and a
break-even check on every row (model radar-4).

The implied value is the entry's own claim, derived only from the snapshot's figures:

```
implied = TVL x category multiple x growth x maturity x token odds
```

- **Category multiple** — the market-cap-to-TVL ratio of live peers in the same category,
  shrunk in log space toward the global geometric mean with a prior of two pseudo-samples and
  clamped to [0.05, 4]. Every row states whether its multiple came from its category, from
  shrinkage over one or two peers, or from the global mean.
- **Growth** — the 7-day TVL change clamped to [-50%, +100%] and weighted 0.6.
- **Maturity** — 0.55 for a newborn protocol, rising linearly to 1.00 at four years tracked.
- **Token odds** — the share of snapshot protocols in the same age bucket that already record a
  token (32.5% under one year, 79.7% at four years and up), clamped to [0.05, 0.95].

The board covers every protocol on the house watchlist and reaches below the $50M floor: above
the floor only the watchlist is ranked (the house list already vetted wrapped, staked and parent
products out), below it every clean pre-token protocol is. All 758 protocols are accounted for on
the dashboard: 178 ranked, 416 already live, 164 set aside.

## The farm verdict

Each row prices one plain plan: deposit 0.01% of the protocol's TVL (between $100 and $2,500)
for 14 days, about $19 of gas, about 1.7 hours of active work. If a token launches and 5% of the
implied value is distributed across the estimated farming wallets
(300 x (TVL / $1M)^0.75, clamped to 300–500k), one wallet's expected share minus gas and the
capital's opportunity cost at 5% APY gives a net hourly rate: **farm** at $10/hour or better,
**thin** down to break-even, **skip** below it. Each row also states the implied value at
which its plan breaks even, the value at which it clears $10/hour, and the most gas it can
spend before the expected share is gone. On this snapshot the board reads 54 farm,
44 thin, 80 skip.

Radar-4 also shows what a point estimate hides: a typical range from the dispersion of live
peers' log multiples in the protocol's category, a confidence score for the evidence behind
each row (peer count, reported age, reported 7-day change), a watchlist flag with a lane
filter, a 0-100 signal reading aid, and a category calibration table listing every multiple
the board used with its live peer count. Screenshots are captures of the shipped dashboard.

## The held-out test

The dashboard shows its own homework. Two-fold cross-validation over the 128 live protocols
with a market cap — fit the multiples on one half, predict the other half, swap — gives the
shipped (shrunk) rule a median predicted/actual of 0.94, a median absolute log error of 1.38,
and 23% of predictions within 2x of the truth. The previous rule (flat category mean, else a
flat 0.2138 global multiple) is shown beside it for comparison; it wins on the within-2x share
and loses on log error in every category-size stratum. The numbers on the page are computed by
the same code that builds the board, from the same snapshot.

## Layout

- `main.ts` — entrypoint: reads `/input/snapshot.json`, writes `/output/board.json`,
  `dashboard/data.js`, copies `dashboard/` and `screenshots/`, writes `dossier.json` with
  `buildDossier` from `vendor/makefun-board.ts`.
- `lib/model.ts` — the whole model: lanes, multiples, odds, implied value, farm verdicts,
  farm steps, the held-out test, and board assembly. Pure functions, no I/O.
- `dashboard/` — `index.html`, `app.css`, `app.js`: a sortable, filterable board with a detail
  drawer per protocol. Hash states `#detail=<slug>` and `#category=<name>` open a protocol or a
  filtered view directly. No network: the page renders from `data.js` alone.
- `screenshots/` — the board, a detail view, and a filtered view of the built dashboard.
- `vendor/makefun-board.ts` — make.fun's dossier library, byte for byte the scorer's copy.

## Run it

Node 22.18 or later, standard library only:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Two runs write the same bytes. A protocol "records no token" when DefiLlama lists neither a
CoinGecko id nor a symbol for it; that is a record, not proof, and the dashboard says so.
