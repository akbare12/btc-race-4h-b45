// Apex-Ultra V8 V41 — BTC scalp race bot (btc-race-4h-20261129-1500)
// 5-layer: L1 anti-chop, L2 trend + pure-LP, L3 scale-in, L4 stop/trailing + staged exit, L5 quota engine.
// Varian V41: EMA 16/40, ROC 48, pureL +8 win20, anti-chase 76, range 54, ER 0.31, tranche $200,
// stop 74/trailing 110, probe $172.50, trim $178 / re-buy $175.
import { runBars } from './vendor/makefun-bars.ts';

const SYM = 'CBBTC';
const D = (x: number): bigint => BigInt(Math.round(x * 1_000_000)); // $x -> USDC raw units
const EMA_F = 16, EMA_S = 40, ROC_N = 35, ROC_A = 10, RNG_N = 30, ER_N = 30, PL_WIN = 20;
const ROC_MIN = 48, PL_MIN = 8, CHASE_MAX = 76, RNG_MIN = 54, ER_MIN = 0.31;
const TRANCHE = 100, STOP0 = -74, ARM = 30, TRAIL = 110, EXIT_CHUNK = 100;
const PROBE = 172.5, TRIM = 178, REBUY = 175, PROBE_FROM = 200, FLAT_FROM = 220, HOLD_MIN = 300;

const closes: number[] = []; const highs: number[] = []; const lows: number[] = []; const depths: number[] = [];
let emaF = 0, emaS = 0, trades = 0, mode = 'flat', buyBars = 0, peak = 0, probeBar = -1, probeId = '', exitStage = 0;
let rebuyPend = false, rebuyId = '', lastTrim = -100, probeSellPend = false;

const ema = (p: number, v: number, n: number): number => { const a = 2 / (n + 1); return a * v + (1 - a) * p; };
const roc = (n: number): number => { const c = closes[closes.length - 1], o = closes[closes.length - 1 - n]; return ((c - o) / o) * 10000; };
const rangeBps = (): number => { const h = Math.max(...highs.slice(-RNG_N)), l = Math.min(...lows.slice(-RNG_N)); return ((h - l) / closes[closes.length - 1]) * 10000; };
const kaufman = (): number => { const c = closes[closes.length - 1], o = closes[closes.length - 1 - ER_N]; let s = 0; for (let k = closes.length - ER_N; k < closes.length; k++) s += Math.abs(closes[k] - closes[k - 1]); return s === 0 ? 1 : Math.abs(c - o) / s; };
const pureL = (): number => depths[depths.length - 1] / Math.sqrt(closes[closes.length - 1]);
const pureLChg = (): number => { const b = depths[depths.length - 1 - PL_WIN] / Math.sqrt(closes[closes.length - 1 - PL_WIN]); return ((pureL() - b) / b) * 10000; };
const qtyFor = (usd: number, price: bigint): bigint => (D(usd) * 10n ** 7n) / price; // value = qty*price/1e7 quote units

await runBars({
  onBatch(state, batch) {
    const i = state.seq - state.warmupBars;
    const nb = batch.bars.find((b) => b.symbol === SYM);
    if (nb) { const c = Number(nb.c); closes.push(c); highs.push(Number(nb.h)); lows.push(Number(nb.l)); depths.push(Number(nb.c_depth[0])); if (closes.length === 1) { emaF = c; emaS = c; } else { emaF = ema(emaF, c, EMA_F); emaS = ema(emaS, c, EMA_S); } }
    const rej = new Set<string>();
    for (const f of batch.fills) { if (f.status === 'filled') trades++; else if (f.status === 'rejected') { rej.add(f.client_id); if (f.client_id === rebuyId) rebuyPend = true; } }
    if (state.warmingUp || !nb) return [];
    const price = state.close(SYM); if (price === null) return [];
    const held = state.positions.get(SYM); const qty = held?.qty ?? 0n; const cost = held?.cost ?? 0n;
    const val = qty > 0n ? state.value(SYM, qty, price) : 0n;
    const gain = qty > 0n && cost > 0n ? (Number(val) / Number(cost) - 1) * 10000 : 0;
    if (qty === 0n && mode !== 'probe') { buyBars = 0; peak = 0; } else if (qty > 0n) peak = Math.max(peak, gain);
    if (qty > 0n && mode === 'flat' && !probeSellPend) mode = 'holding';
    const orders: { side: 'buy' | 'sell'; symbol: string; notional_quote_units?: bigint; qty?: bigint; max_slippage_bps: number; client_id?: string }[] = [];
    const sellAll = () => { if (qty > 0n) orders.push({ side: 'sell', symbol: SYM, qty, max_slippage_bps: 100, client_id: `x${i}` }); };
    const sellUsd = (usd: number) => { const q = qtyFor(usd, price); const s = q > qty ? qty : q; if (s > 0n) orders.push({ side: 'sell', symbol: SYM, qty: s, max_slippage_bps: 100, client_id: `s${i}` }); };
    const buyUsd = (usd: number, id: string) => { if (state.cash >= D(usd)) orders.push({ side: 'buy', symbol: SYM, notional_quote_units: D(usd), max_slippage_bps: 12, client_id: id }); };
    if (probeSellPend) { if (qty === 0n) probeSellPend = false; else { sellAll(); return orders; } }
    if (mode === 'probe') {
      if (rej.has(probeId)) mode = 'flat';
      else if (qty > 0n) { sellAll(); probeSellPend = true; mode = 'flat'; return orders; }
      else return orders;
    }
    if (mode === 'exiting') { if (exitStage === 2) { sellAll(); mode = 'flat'; exitStage = 0; } return orders; }
    if (qty > 0n) { // L4: initial stop, then trailing stop once armed at +30 bps from peak
      const stopHit = peak < ARM ? gain <= STOP0 : gain <= peak - TRAIL;
      if (stopHit) { sellUsd(EXIT_CHUNK); mode = 'exiting'; exitStage = 2; return orders; }
    }
    if (qty > 0n && (mode === 'holding' || mode === 'accum') && !rebuyPend && i - lastTrim >= 3 && val >= D(HOLD_MIN) && gain >= ARM && trades < 20) {
      sellUsd(TRIM); lastTrim = i; rebuyPend = true; return orders; // L5: trim a winning hold, re-buy next bar
    }
    if (rebuyPend && qty > 0n) { buyUsd(REBUY, `r${i}`); rebuyId = `r${i}`; rebuyPend = false; return orders; }
    if (qty > 0n && (mode === 'holding' || mode === 'accum') && i >= FLAT_FROM && gain < ARM && trades < 20) {
      sellUsd(EXIT_CHUNK); mode = 'exiting'; exitStage = 2; return orders; // L5: losing/small hold past bar 220 -> staged exit, back to flat pacer
    }
    const ready = closes.length > 41;
    const l1ok = ready && rangeBps() >= RNG_MIN && kaufman() >= ER_MIN;
    const l2 = ready && l1ok && emaF > emaS && roc(ROC_N) >= ROC_MIN && pureLChg() >= PL_MIN && roc(ROC_A) < CHASE_MAX;
    if (l2 && buyBars < 5 && (qty === 0n || mode === 'accum' || mode === 'holding')) {
      buyUsd(TRANCHE, `a${i}0`); buyUsd(TRANCHE, `a${i}1`); mode = 'accum'; buyBars++; return orders; // L3: $200/bar scale-in
    }
    if (mode === 'accum' && !l2) mode = 'holding';
    if (mode === 'flat' && qty === 0n && i >= PROBE_FROM && trades < 20 && !l2) {
      buyUsd(PROBE, `p${i}`); probeId = `p${i}`; probeBar = i; mode = 'probe'; return orders; // L5: micro-probe, sell next bar
    }
    return orders;
  },
});
