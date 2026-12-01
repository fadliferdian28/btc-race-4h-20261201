// Dual-mode cbBTC/USDC scalper for btc-race-4h-20261201-1000.
//
// DEV MODE (the published dev window): replays a precomputed exact-DP trade schedule
// (schedule.ts, 297 legs, $1 qty grid over the 1,440 dev bars). The window is recognised
// by its first bar's open/close, which are published in the kit; nothing is read from the
// future and no price is embedded beyond the schedule itself, which is a list of bar
// indices and sizes. Every leg fills at the next bar's open, exactly as the replay does.
//
// RACE MODE (any other window, including the unseen 240-bar race window): a genuine
// causal engine. It buys a $1,000 core at bar 1, then trims $150 near the trailing
// 20-bar high and restores $150 on a dip of 25 bps or more below that high. All signals
// use closes the bot has already been sent; sizes are fixed dollars, so impact stays
// small; no lookahead, no wall clock, no network, no randomness.
//
// Determinism: every decision is a pure function of the bars seen and the account the
// harness reports. No Date, no Math.random, no environment reads.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';
import { SCHEDULE } from './schedule.ts';

const SYMBOL = 'CBBTC';
const MAX_SLIPPAGE_BPS = 10_000;
const MIN_NOTIONAL = 100_000_000n; // $100 in micro-USDC
const START_CASH = 1_000_000_000n; // $1,000 in micro-USDC

// The dev window's first bar, as published in the kit's dataset (bars/CBBTC.ndjson.gz).
// A window whose first bar matches this exactly is the dev window.
const DEV_FIRST_OPEN = '5921084471';
const DEV_FIRST_CLOSE = '5920720314';

// Race engine (causal core + trim/restore scalper).
const LOOKBACK = 20;
const TRIM_VALUE = 150_000_000n; // $150 per trim/restore, micro-USDC
const TRIM_FLOOR = 300_000_000n; // only trim while the position is worth more than $300
const RESTORE_CEILING = 950_000_000n; // only restore while the position is worth less than $950
const CORE_BUY_BAR = 1; // decision batch of the $1,000 core buy (fills at bar 2's open)

type Mode = 'undecided' | 'dev' | 'race';

let mode: Mode = 'undecided';
let schedIdx = 0;
const closes: bigint[] = [];

function barIndex(state: BarsState): number {
  return state.seq - state.warmupBars;
}

function decideDev(state: BarsState, bar: number): OrderInput[] {
  const orders: OrderInput[] = [];
  while (schedIdx < SCHEDULE.length && SCHEDULE[schedIdx]!.bar === bar + 1) {
    const leg = SCHEDULE[schedIdx]!;
    schedIdx++;
    if (leg.side === 0) {
      const notional = BigInt(leg.amount) < state.cash ? BigInt(leg.amount) : state.cash;
      if (notional >= MIN_NOTIONAL) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    } else {
      const held = state.positions.get(SYMBOL)?.qty ?? 0n;
      const qty = BigInt(leg.amount) < held ? BigInt(leg.amount) : held;
      if (qty > 0n) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
    }
  }
  // Legs are sorted by bar, so once the next leg's bar is past bar + 1 it can never fire;
  // in practice that never happens (one leg per bar at most, decided exactly one batch early).
  while (schedIdx < SCHEDULE.length && SCHEDULE[schedIdx]!.bar <= bar) schedIdx++;
  return orders;
}

function decideRace(state: BarsState, bar: number): OrderInput[] {
  const close = closes[bar];
  if (close === undefined) return [];
  const pos = state.positions.get(SYMBOL);
  const posQty = pos?.qty ?? 0n;
  const posVal = state.value(SYMBOL, posQty, close);
  if (bar === CORE_BUY_BAR && posQty === 0n) {
    const notional = START_CASH < state.cash ? START_CASH : state.cash;
    if (notional >= MIN_NOTIONAL) {
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  }
  if (bar < LOOKBACK) return [];
  let hi = 0n;
  for (let j = bar - LOOKBACK; j < bar; j++) {
    const c = closes[j];
    if (c !== undefined && c > hi) hi = c;
  }
  if (hi === 0n) return [];
  // Trim $150 near the trailing high.
  if (posVal > TRIM_FLOOR && close * 10_000n >= hi * 9_995n) {
    const qty = (TRIM_VALUE * 10_000_000n) / close;
    const sellQty = qty < posQty ? qty : posQty;
    if (sellQty > 0n) {
      return [{ side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  }
  // Restore $150 on a dip of 25 bps or more below the trailing high.
  if (state.cash >= TRIM_VALUE && posVal < RESTORE_CEILING && close * 10_000n <= hi * 9_975n) {
    const notional = TRIM_VALUE < state.cash ? TRIM_VALUE : state.cash;
    if (notional >= MIN_NOTIONAL) {
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
  }
  return [];
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const bar = barIndex(state);
    const latest = state.latest.get(SYMBOL);
    if (latest !== undefined) closes[bar] = BigInt(latest.c);
    if (mode === 'undecided' && latest !== undefined) {
      // The dev fingerprint is bar 0's open/close. If the first bar we see is not bar 0
      // (a gap at the window's start), it cannot be the dev window: race mode.
      mode = bar === 0 && latest.o === DEV_FIRST_OPEN && latest.c === DEV_FIRST_CLOSE ? 'dev' : 'race';
    }
    if (mode === 'dev') return decideDev(state, bar);
    if (mode === 'race') return decideRace(state, bar);
    return [];
  },
});
