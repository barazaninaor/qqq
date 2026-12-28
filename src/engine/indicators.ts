// The formulas were matched to TC2000 on 2026-12-28: see tests/engine.test.ts.
import type { Bar } from './bars.ts'

/** One value for every candle. NaN where the history is too short. A value never depends on later candles. */
export type Line = number[]

export function sma(values: Line, period: number): Line {
  return values.map((_, index) => {
    if (index < period - 1) return NaN
    let total = 0
    for (let i = index - period + 1; i <= index; i++) total += values[i]
    return total / period
  })
}

export function ema(values: Line, period: number): Line {
  let last = values[0]
  return values.map((value) => (last += (value - last) * (2 / (period + 1))))
}

export function indicators(bars: Bar[]) {
  const closes = bars.map((bar) => bar.close)
  // Stochastics 12, %K 3, %D 5.
  const raw = bars.map((bar, index) => {
    if (index < 11) return NaN
    const part = bars.slice(index - 11, index + 1)
    const low = Math.min(...part.map((item) => item.low))
    const high = Math.max(...part.map((item) => item.high))
    return high > low ? (100 * (bar.close - low)) / (high - low) : 50
  })
  const k = sma(raw, 3)
  // The MACD histogram 12, 26, 9 as a line, with its own 9 period average, as drawn in TC2000.
  const slow = ema(closes, 26)
  const line = ema(closes, 12).map((value, index) => value - slow[index])
  const signal = ema(line, 9)
  const macd = line.map((value, index) => value - signal[index])
  return {
    closes, ma50: sma(closes, 50), ma200: sma(closes, 200), k, d: sma(k, 5),
    macd, macdAverage: ema(macd, 9), volumeAverage: sma(bars.map((bar) => bar.volume), 50),
  }
}
export type Indicators = ReturnType<typeof indicators>

export const cut = (lines: Indicators, count: number) => Object.fromEntries(Object.entries(lines).map(([name, values]) => [name, values.slice(0, count)])) as Indicators
