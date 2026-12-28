// The formulas were matched to TC2000 on 2026-12-28: see tests/engine.test.ts.
import type { Bar, Frame } from './bars.ts'

/** One value for every candle. NaN where the history is too short. */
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

/** RSI with simple averages of gains and losses, as in TC2000. The common Wilder version gives lower peaks. */
export function rsi(closes: Line, period = 14): Line {
  const change = closes.map((close, index) => (index ? close - closes[index - 1] : NaN))
  const gains = sma(change.map((value) => Math.max(value, 0)), period)
  const losses = sma(change.map((value) => Math.max(-value, 0)), period)
  return gains.map((gain, index) => (gain + losses[index] === 0 ? 50 : (100 * gain) / (gain + losses[index])))
}

export function stochastic(bars: Bar[], period = 12, smooth = 3, signal = 5) {
  const raw = bars.map((bar, index) => {
    if (index < period - 1) return NaN
    const part = bars.slice(index - period + 1, index + 1)
    const low = Math.min(...part.map((item) => item.low))
    const high = Math.max(...part.map((item) => item.high))
    return high > low ? (100 * (bar.close - low)) / (high - low) : 50
  })
  const k = sma(raw, smooth)
  return { k, d: sma(k, signal) }
}

/** The MACD histogram as a line, with its own 9 period average, as drawn in TC2000. */
export function macd(closes: Line) {
  const fast = ema(closes, 12)
  const slow = ema(closes, 26)
  const line = fast.map((value, index) => value - slow[index])
  const signal = ema(line, 9)
  const histogram = line.map((value, index) => value - signal[index])
  return { histogram, average: ema(histogram, 9) }
}

export function bollinger(closes: Line, period = 20, width = 2) {
  const middle = sma(closes, period)
  const spread = closes.map((_, index) => {
    if (index < period - 1) return NaN
    const part = closes.slice(index - period + 1, index + 1)
    return width * Math.sqrt(part.reduce((total, value) => total + (value - middle[index]) ** 2, 0) / period)
  })
  return { upper: middle.map((value, index) => value + spread[index]), lower: middle.map((value, index) => value - spread[index]) }
}

const MONTH = 21
const YEAR = 252

/**
 * Where the VWAP starts. Hourly: at every session. Daily: at the high of the last year,
 * or at its low when the high is less than a month old. It has no meaning on longer candles.
 */
export function vwapAnchor(bars: Bar[]): { index: number; kind: 'high' | 'low' } {
  const start = Math.max(0, bars.length - YEAR)
  let high = start
  let low = start
  for (let i = start; i < bars.length; i++) {
    if (bars[i].high >= bars[high].high) high = i
    if (bars[i].low <= bars[low].low) low = i
  }
  return bars.length - 1 - high >= MONTH ? { index: high, kind: 'high' } : { index: low, kind: 'low' }
}

export function vwap(bars: Bar[], frame: Frame): Line {
  if (frame === 'week' || frame === 'month') return bars.map(() => NaN)
  const anchor = frame === 'day' ? vwapAnchor(bars).index : 0
  let money = 0
  let volume = 0
  return bars.map((bar, index) => {
    if (index < anchor) return NaN
    if (frame === 'hour' && bar.time.slice(0, 10) !== bars[index - 1]?.time.slice(0, 10)) money = volume = 0
    money += ((bar.high + bar.low + bar.close) / 3) * bar.volume
    volume += bar.volume
    return volume ? money / volume : bar.close
  })
}

export function indicators(bars: Bar[], frame: Frame) {
  const closes = bars.map((bar) => bar.close)
  const strength = rsi(closes)
  return {
    ma5: sma(closes, 5), ma10: sma(closes, 10), ma20: sma(closes, 20), ma50: sma(closes, 50), ma200: sma(closes, 200),
    stochastic: stochastic(bars), macd: macd(closes), rsi: strength, rsiAverage: sma(strength, 5),
    bollinger: bollinger(closes), volumeAverage: sma(bars.map((bar) => bar.volume), 50), vwap: vwap(bars, frame),
  }
}
export type Indicators = ReturnType<typeof indicators>
