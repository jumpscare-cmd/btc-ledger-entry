# Strategy

A deterministic Donchian-breakout bot, run independently on each of the three
tradeable assets (ETH, SOL, RAY, all quoted in BTC). It makes no use of floats,
no randomness and no network: every price comparison is done on the exact
decimal-integer pBTC strings with `BigInt`.

## Rules

- **Entry (BUY 40%):** when the bot holds none of an asset and the current
  candle's close is strictly greater than the maximum high of the previous
  **8 candles** (2 hours), buy 40% of total holdings.
- **Exit (SELL 100%):** when the bot holds an asset and the current candle's
  close is strictly less than the minimum low of the previous **32 candles**
  (8 hours), sell the whole position.
- **Otherwise:** hold.
- Only candles *before* the current one count toward a breakout test; the
  current candle is never tested against itself. A buy needs at least 8 prior
  candles of history, a sell at least 32; before that the bot holds.
- An order decided on one line fills at the next candle's open only when that
  next line for the same asset closes exactly 15 minutes later; otherwise the
  order was rejected and the held state is unchanged. This mirrors the
  replay's fill rule exactly.

## Parameters

| Parameter | Value | Why |
|---|---|---|
| Entry lookback | 8 candles (2 h) | A 2-hour high breakout is fast enough to catch a trend early, while still requiring a genuine new high rather than one strong candle. |
| Exit lookback | 32 candles (8 h) | A slow, 8-hour low exit lets winners run through normal pullbacks and only cuts the position once the trend has clearly broken down. |
| Buy size | 40% of total holdings | Diversifies across the three assets: no single breakout commits most of the 1 BTC stake, yet each filled buy is large enough to matter after the 0.3% fee. With three assets the bot can be in up to three positions at once. |
| Sell size | 100% | A breakdown exit is total — a broken trend is not worth holding a remainder of. |

## Why this design

- **Breakout entry rides trends.** Buying a new 2-hour high means buying
  momentum that is already moving in the asset's favour, rather than trying to
  catch a falling knife.
- **Slow exit lets winners run.** The 32-candle exit tolerates the chop that
  follows most breakouts and only sells when the asset makes a new 8-hour low,
  so a good trend is held for most of its move.
- **40% sizing diversifies.** Three independent assets, each capped at 40% of
  holdings per entry, spread the stake so one bad breakout cannot sink the
  run, while the bot can still be meaningfully invested when several assets
  trend together.
- **Deterministic BigInt-only logic.** The same candles always produce the
  same decisions, so the two replay runs required by the competition agree
  exactly, and no rounding can flip a breakout test.
