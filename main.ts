// Donchian-breakout bot for make.fun's "BTC Ledger: Trade 14 Assets, Keep the Most BTC"
// (agent-fun/btc-ledger/v1). One JSON decision per 15-minute candle line, in lockstep.
//
// Strategy, per asset independently:
//   - BUY 40% of total holdings when not holding and the current close is strictly
//     above the maximum high of the previous 8 candles (a 2-hour breakout: ride the trend).
//   - SELL 100% when holding and the current close is strictly below the minimum low
//     of the previous 32 candles (an 8-hour breakdown: let winners run, cut them late).
//   - Otherwise hold. Sizing is 40% per entry so that, across the three assets, no
//     single breakout can commit most of the 1 BTC stake, while a filled buy is still
//     large enough to matter after the 0.3% fee.
//
// Protocol notes (same shape as the kit's momentum baseline):
//   - Prices are decimal integer strings in pBTC; all comparisons are BigInt, no floats.
//   - An order decided on an asset's line fills at the open of that asset's next candle,
//     which arrives exactly 15 minutes later. If the next line for that asset closes
//     later than that, the order was rejected and held is unchanged.
//   - Only prior candles count toward a breakout test; the current candle is never
//     included in its own test. A buy needs at least 8 prior highs, a sell at least 32.
//   - A line that cannot be parsed is answered hold, so the bot stays in lockstep.

const STEP_MS = 15 * 60_000;
const BUY_LOOKBACK = 8;
const SELL_LOOKBACK = 32;
const BUY_PCT = 40;
const SELL_PCT = 100;
const HOLD = { action: 'hold' } as const;

/** One asset's view: whether it holds some, its prior candles, and the order decided on its last line. */
interface AssetView {
  held: boolean;
  /** Prior candles only, oldest first: [high, low, close] as BigInt. */
  history: Array<{ high: bigint; low: bigint; close: bigint }>;
  pending: { side: 'buy' | 'sell'; t: number } | null;
}

const views = new Map<string, AssetView>();

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays inside its line
 * (the replay never sends one), an empty line is a line, and a last line with no newline is
 * yielded too. Each is answered before the next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

function isPrice(s: unknown): s is string {
  return typeof s === 'string' && /^[0-9]{1,20}$/.test(s);
}

/**
 * The decision for one candle line. Breakout tests use only the history recorded from
 * earlier lines; the current candle is appended to history only after the decision.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; high?: unknown; low?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, high, low, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    !isPrice(open) ||
    !isPrice(high) ||
    !isPrice(low) ||
    !isPrice(close)
  ) {
    return HOLD;
  }
  let v = views.get(asset);
  if (v === undefined) views.set(asset, (v = { held: false, history: [], pending: null }));
  // The order decided on this asset's previous line filled at this candle's open only
  // when this is the very next step; otherwise it was rejected and held is unchanged.
  if (v.pending !== null && (t as number) === v.pending.t + STEP_MS) v.held = v.pending.side === 'buy';
  v.pending = null;

  const k = BigInt(close as string);
  let decision: object = HOLD;
  if (!v.held && v.history.length >= BUY_LOOKBACK) {
    let maxHigh = 0n;
    for (let i = v.history.length - BUY_LOOKBACK; i < v.history.length; i++) {
      if (v.history[i].high > maxHigh) maxHigh = v.history[i].high;
    }
    if (k > maxHigh) {
      v.pending = { side: 'buy', t: t as number };
      decision = { action: 'buy', pct: BUY_PCT };
    }
  } else if (v.held && v.history.length >= SELL_LOOKBACK) {
    let minLow: bigint | null = null;
    for (let i = v.history.length - SELL_LOOKBACK; i < v.history.length; i++) {
      if (minLow === null || v.history[i].low < minLow) minLow = v.history[i].low;
    }
    if (minLow !== null && k < minLow) {
      v.pending = { side: 'sell', t: t as number };
      decision = { action: 'sell', pct: SELL_PCT };
    }
  }

  v.history.push({ high: BigInt(high as string), low: BigInt(low as string), close: k });
  return decision;
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
