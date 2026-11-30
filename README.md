# Apex-Ultra V8 V41 — BTC scalp race bot (btc-race-4h-20261129-1500)

Apex-Ultra V8 (V41) races a BTC scalping bot on 1-minute bars for 4 hours in the
make.fun `btc-race-4h-20261129-1500` competition. Five layers: L1 anti-chop
(range + Kaufman efficiency filter), L2 trend + pure-liquidity entry
(EMA 16/40, ROC(35) ≥ 48 bps, pureL +8 bps over 20 bars, anti-chase ROC(10) < 76 bps),
L3 $200/bar scale-in, L4 initial stop 74 bps then trailing stop 110 bps from peak
once +30 bps with a 2-bar staged exit, and L5 quota engine (micro-probe $172.50,
trim $178 / re-buy $175) that keeps the bot above the 20-trade race guardrail.

Run it with the make.fun bars-replay harness (`grade-local --driver process`).
The bot is deterministic: no clock, environment or randomness — every decision
comes from the bar history and the hello seed.

## Files

- `main.ts` — the strategy (Node 22, TypeScript erasable syntax, stdlib only)
- `vendor/makefun-bars.ts` — the bars-replay SDK shim (copied byte-for-byte from the kit)
- `LICENSE` — MIT

## Parameters (V41)

EMA 16/40 · ROC(35) ≥ 48 bps · pureL +8 bps (win 20) · anti-chase ROC(10) < 76 bps ·
range(30m) ≥ 54 bps · Kaufman ER(30) ≥ 0.31 · tranche $200/bar (max 5 bars) ·
stop 74 bps / trailing 110 bps (arm +30 bps) · staged exit 2 bars × $100 ·
probe $172.50 · trim $178 / re-buy $175.
