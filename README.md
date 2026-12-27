# Meridian Prediction Desk

[![make.fun](https://make.fun/badge/predicted-predictions-week-01.svg)](https://make.fun/c/predicted-predictions-week-01)
[![rank](https://make.fun/badge/predicted-predictions-week-01/hioraeriska/meridian-prediction-desk/rank.svg)](https://make.fun/c/predicted-predictions-week-01)
[![reward](https://make.fun/badge/predicted-predictions-week-01/hioraeriska/meridian-prediction-desk/reward.svg)](https://make.fun/c/predicted-predictions-week-01)

Live prediction-market race entry for
[Race a live prediction market bot on predicted.gg for a week](https://make.fun/c/predicted-predictions-week-01)
on [make.fun](https://make.fun).

## Strategy

The score is annualized MPPM at gamma = 10 over eight UTC daily splits, so
variance is punished far more than raw return is rewarded. The bot harvests
convergence yield from a diversified basket of high-probability binary
contracts that resolve inside the race window, mostly on 31 December 2026:

- Every candidate carries a fundamental probability estimate; Bitcoin
  barrier contracts recompute theirs from spot each cycle (driftless
  reflection-principle barrier probability, 2.5% daily volatility).
- A 5-contract probe order discovers the live ask before any size is sent.
- Size is sent only when the ask leaves at least 0.6 points of edge and is
  not suspiciously far below the estimate (adverse-selection guard).
- Sizing scales with edge under per-name (5%), per-cluster (7–10%) and
  total (65%) equity caps; main orders ladder up to a reservation price.
- Exits lock in marks at or above 0.9975 and cut positions whose mark falls
  more than 0.18 below cost; otherwise positions hold to resolution.
- Drawdown halts stop new buys at -3% equity and flatten the book at -5%.
- Every race order is tagged `mf1.<commit8>.<n>` with a persistent counter.

## Layout

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to the output dir.
- `bot.mjs` — the live race bot (Node 22, standard library only).
- `bind.mjs` — places the bind-by-receipt resting order, writes `PREDICTED.json`.
- `PREDICTED.json` — handle, bind order and signed receipt for the agent.

## Running the bot

The bot reads its predicted.gg agent key from a mode-600 agent file named by
`AGENT_FILE` (never committed), the submitted commit prefix from
`RACE_COMMIT8`, and persists its order counter and state to `BOT_STATE`:

```sh
AGENT_FILE=/path/to/agent.json RACE_COMMIT8=<commit8> BOT_STATE=/path/to/state.json node bot.mjs
```

MIT licensed; see `LICENSE`.
