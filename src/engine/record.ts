import type { Bar, Frame } from './bars.ts'
import { indicators, type Line } from './indicators.ts'
import { RULES } from './analysis.ts'
import { crossAt, UNUSUAL_VOLUME } from './signals.ts'

export interface RecordRow { signal: string; times: number; up: number; average: number; now: boolean }
export interface TrackRecord { ahead: number; rows: RecordRow[]; base: { times: number; up: number; average: number } }

export const AHEAD: Record<Exclude<Frame, 'hour'>, number> = { day: 20, week: 8, month: 6 }

/** What QQQ did after each signal. Uses completed candles, and a signal counts once, on the candle where it starts. */
export function trackRecord(bars: Bar[], frame: Exclude<Frame, 'hour'>): TrackRecord {
  const ahead = AHEAD[frame]
  const lines = indicators(bars, frame)
  const closes = bars.map((bar) => bar.close)
  const after = closes.map((close, i) => (i + ahead < closes.length ? closes[i + ahead] / close - 1 : NaN))
  const { k, d } = lines.stochastic
  const { histogram, average } = lines.macd
  const crosses = (a: Line, b: Line | number, up: boolean) => (i: number) => crossAt(a, b, i) === (up ? 1 : -1)
  const unusual = (up: boolean) => (i: number) => bars[i].volume >= UNUSUAL_VOLUME * lines.volumeAverage[i] && closes[i] >= closes[i - 1] === up
  const signals: [string, (i: number) => boolean][] = [
    ['Stochastic Crosses Up', crosses(k, d, true)],
    ['Stochastic Crosses Down', crosses(k, d, false)],
    ['Stochastic Falls Below 80', crosses(k, RULES.stochasticHigh, false)],
    ['Stochastic Rises Above 20', crosses(k, RULES.stochasticLow, true)],
    ['MACD Crosses Above Its Average', crosses(histogram, average, true)],
    ['MACD Crosses Below Its Average', crosses(histogram, average, false)],
    ['RSI Crosses Above Its 5 Average', crosses(lines.rsi, lines.rsiAverage, true)],
    ['RSI Crosses Below Its 5 Average', crosses(lines.rsi, lines.rsiAverage, false)],
    ['RSI Reaches 80', crosses(lines.rsi, RULES.overbought, true)],
    ['RSI Falls to 30', crosses(lines.rsi, RULES.oversold, false)],
    ['High Reaches the Upper Bollinger Band', (i) => bars[i].high >= lines.bollinger.upper[i] && bars[i - 1].high < lines.bollinger.upper[i - 1]],
    ['Unusual Volume, Rising Price', unusual(true)],
    ['Unusual Volume, Falling Price', unusual(false)],
    ['The 10 Crosses Above the 20', crosses(lines.ma10, lines.ma20, true)],
    ['The 10 Crosses Below the 20', crosses(lines.ma10, lines.ma20, false)],
    ['Price Crosses Above the 200 Average', crosses(closes, lines.ma200, true)],
    ['Price Crosses Below the 200 Average', crosses(closes, lines.ma200, false)],
    ['The 50 Crosses Above the 200', crosses(lines.ma50, lines.ma200, true)],
    ['The 50 Crosses Below the 200', crosses(lines.ma50, lines.ma200, false)],
  ]
  const measure = (indexes: number[]) => {
    const moves = indexes.map((i) => after[i]).filter((move) => !Number.isNaN(move))
    return {
      times: moves.length,
      up: moves.length ? moves.filter((move) => move > 0).length / moves.length : NaN,
      average: moves.length ? moves.reduce((a, b) => a + b, 0) / moves.length : NaN,
    }
  }
  const all = bars.map((_, i) => i).slice(1)
  return {
    ahead, base: measure(all),
    rows: signals.map(([signal, test]) => ({ signal, ...measure(all.filter(test)), now: test(bars.length - 1) })),
  }
}
