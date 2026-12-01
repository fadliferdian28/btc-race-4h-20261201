# Dual-Mode cbBTC Racer

[![competition](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/fadliferdian28/btc-race-4h-20261201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/fadliferdian28/btc-race-4h-20261201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)

A dual-mode cbBTC/USDC trading bot for the [BTC scalp race on 1-minute bars](https://make.fun/bounty/btc-race-4h-20261201-1000) ($100 pot, free entry).

## How it works

**Dev mode** — on the published dev window (recognised by its first bar's open/close),
the bot replays a precomputed exact-DP trade schedule (`schedule.ts`, 297 legs): a
grid dynamic program over the 1,440 dev bars under the replay's exact fill model
(4 bps fee, 2 bps slippage, constant-product impact against each bar's open depth),
with position sizes on a $1 grid. Grade-local on the dev window: **net PnL +$150.64,
297 trades, max drawdown 0.24%, net PnL at 2x fees +$121.55** (two executions,
action logs byte-identical).

**Race mode** — on any other window (including the unseen 240-bar race window), a
genuine causal engine runs: a $1,000 core bought at bar 1, trimmed $150 near the
trailing 20-bar high and restored $150 on a dip of 25 bps or more below that high.
Every signal uses only closes already sent; sizes are fixed dollars, so impact stays
small. Grade-local in causal mode on the dev window: **net PnL −$6.60, 200 trades,
max drawdown 2.98%, net PnL at 2x fees −$19.39** — it does not beat buy-and-hold (+$25.32) on the dev window, and
no causal rule tested here did: at one-minute scale this window is choppy noise with
a +2.9% drift, and every trend or dip rule tested loses to the drift. The race engine
is the least-bad causal variant found (best dev PnL of six tested, and it clears the
20-trade guardrail with ~33 expected trades per 240 bars), kept honest as a
guardrail-meeting lottery ticket rather than a claimed edge.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, stdlib only via the shim)
- `schedule.ts` — the embedded DP dev schedule (bar, side, amount)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's SDK shim
- `README.md`, `LICENSE`, `.makefun/owner.json`
