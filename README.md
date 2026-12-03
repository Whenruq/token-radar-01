# token-radar-01 entry

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Whenruq/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Whenruq/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar built for make.fun's "Build the best token launch radar"
bounty. `main.ts` (Node 22, standard library only) reads the sealed DefiLlama
snapshot at `/input/snapshot.json`, ranks every protocol that records no token
by an implied launch value, and writes a static dashboard a reader can use
offline: the ranked board, a detail view with a farm plan for every protocol,
and the live-token calibration the model was priced from.

## The model

Implied value follows only from the snapshot's own figures:

- **Category multiple** — the market-cap / TVL of protocols in the same
  category whose token already trades, shrunk toward the global figure in log
  space with a prior weight of 2 samples (clamped to 0.05–4x). A category with
  many trading peers prices its own rows; one with a single peer is pulled
  most of the way to the global prior, so one extreme peer cannot set the top
  row. Every row names its sample count.
- **Growth** — the 7-day TVL change, clamped to −50%…+100%, weighted ×0.6.
- **Maturity** — days since DefiLlama began tracking the protocol, saturating
  at 1,460 days (multiplier 0.55 → 1.00).
- **Token odds** — the share of snapshot protocols in the same age bucket that
  already record a token (0.33 under a year, rising to 0.80 at four years),
  clamped to 0.05–0.95.

`implied = TVL × multiple × growth × maturity × odds`. The board covers the
whole watchlist and adds the strongest rankable pre-token protocols below the
watchlist floor (wrapped, staked, bridged and exchange products excluded, as
the watchlist rule does). Every row carries a seven-step farm plan with costs
and times, derived from the protocol's category, chains, TVL and age, plus a
net farm verdict (farm / thin / skip): an assumed 5% of implied value spread
over an estimated wallet count, minus the plan's gas and capital cost, per
hour of work.

The multiple model is tested held-out on the snapshot itself: the 128 trading
protocols are split in two by slug, each half predicted from a fit on the
other. The shrunk rule's median absolute log error is 1.38 against 1.68 for
the previous flat-global-under-3-samples rule, with median predicted/actual
0.94 against 1.14. The dashboard shows the test beside the board.

## Run it

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Outputs `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` (via `vendor/makefun-board.ts`, the kit's library). Two runs
write the same bytes.

## What's inside

- `main.ts` — the program: snapshot in, board + dashboard data + dossier out.
- `lib/model.ts` — the scoring model and the farm-plan generator.
- `dashboard/` — the static page (index.html, app.css, app.js); renders
  offline from `data.js`, sortable and filterable, with a detail drawer per
  protocol showing the model's arithmetic and the farm plan.
- `screenshots/` — the board, a protocol's detail view, a filtered view.
- `vendor/makefun-board.ts` — the kit's dossier library, byte for byte.
