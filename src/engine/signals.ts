import type { Bar, Frame } from './bars.ts'
import type { Indicators, Line } from './indicators.ts'

export type Kind = 'average' | 'stochastic' | 'macd' | 'volume' | 'trendline' | 'level'
export interface Signal { index: number; time: string; frame: Frame; kind: Kind; up: boolean; text: string; short: string }
export interface Level { price: number; label: string }
export interface TrendLine { from: number; to: number; start: number; end: number; touches: number; kind: 'resistance' | 'support' }

export const UNUSUAL_VOLUME = 1.5
/** How far back a trend line may start, in candles. */
const LOOK: Record<Frame, number> = { month: 60, week: 104, day: 130, hour: 140 }
const SIDE: Record<Frame, number> = { month: 2, week: 3, day: 4, hour: 4 }
/** How many of the last candles are searched for signals. */
export const RECENT: Record<Frame, number> = { month: 2, week: 2, day: 5, hour: 7 }

const price = (value: number) => value.toFixed(2)

function range(bars: Bar[], end: number): number {
  let total = 0
  let count = 0
  for (let i = Math.max(1, end - 14); i < end; i++, count++) {
    total += Math.max(bars[i].high, bars[i - 1].close) - Math.min(bars[i].low, bars[i - 1].close)
  }
  return count ? total / count : NaN
}
/** A close this far behind a trend line breaks it. Smaller moves still count as a touch. */
const slack = (bars: Bar[], end: number) => range(bars, end) * 0.25

/** The best line over the highs, or under the lows, that no candle before `end` has closed behind. */
export function trendLine(bars: Bar[], frame: Frame, kind: TrendLine['kind'], end = bars.length): TrendLine | null {
  const sign = kind === 'resistance' ? 1 : -1
  const edge = (i: number) => (kind === 'resistance' ? bars[i].high : -bars[i].low)
  const side = SIDE[frame]
  const start = Math.max(side, end - LOOK[frame])
  const room = slack(bars, end)
  const turns: number[] = []
  for (let i = start; i < end - side; i++) {
    let top = true
    for (let j = i - side; j <= i + side && top; j++) top = edge(j) <= edge(i)
    if (top) turns.push(i)
  }
  let best: TrendLine | null = null
  let bestScore = 0
  for (const a of turns) for (const b of turns) {
    if (b - a < side * 2) continue
    const slope = (edge(b) - edge(a)) / (b - a)
    const at = (i: number) => edge(a) + slope * (i - a)
    let whole = Math.abs(at(end - 1) - sign * bars[end - 1].close) <= range(bars, end) * 6
    for (let i = a; i < end && whole; i++) whole = sign * bars[i].close <= at(i) + room
    if (!whole) continue
    const touches = turns.filter((i) => i >= a && Math.abs(edge(i) - at(i)) <= room * 2).length
    const score = touches * LOOK[frame] + (b - a)
    if (score > bestScore) {
      bestScore = score
      best = { from: a, to: b, start: sign * edge(a), end: sign * edge(b), touches, kind }
    }
  }
  return best
}

export const lineAt = (line: TrendLine, index: number) => line.start + ((line.end - line.start) * (index - line.from)) / (line.to - line.from)

/** 1 when line a moved above line b on this candle, -1 when it moved below, and 0 when nothing happened. */
export function crossAt(a: Line, b: Line | number, index: number): number {
  const at = (i: number) => a[i] - (typeof b === 'number' ? b : b[i])
  const [now, before] = [at(index), at(index - 1)]
  return before <= 0 && now > 0 ? 1 : before >= 0 && now < 0 ? -1 : 0
}

/** The usual volume of a candle. The first and last hours are always busy, so an hour is compared with the same hour of 20 sessions. */
function usualVolume(frame: Frame, bars: Bar[], lines: Indicators, index: number): number {
  if (frame !== 'hour') return lines.volumeAverage[index]
  const clock = bars[index].time.slice(11)
  let total = 0
  let count = 0
  for (let i = index - 1; i >= 0 && count < 20; i--) if (bars[i].time.slice(11) === clock) { total += bars[i].volume; count++ }
  return count === 20 ? total / count : NaN
}

/** Signals that come from the indicators. They need no search, so the chart shows them for the whole history. */
export function indicatorSignals(frame: Frame, bars: Bar[], lines: Indicators, index: number, closed = true): Signal[] {
  const found: Signal[] = []
  const add = (kind: Kind, up: boolean, text: string, short = '') => found.push({ index, time: bars[index].time, frame, kind, up, text, short })
  const cross = (kind: Kind, a: Line, b: Line | number, say: (word: string, up: boolean) => string, short = '') => {
    const side = crossAt(a, b, index)
    if (side) add(kind, side > 0, say(side > 0 ? 'above' : 'below', side > 0), short)
  }
  const closes = bars.map((bar) => bar.close)
  cross('average', lines.ma50, lines.ma200, (word) => `The 50 average crossed ${word} the 200 average`, '50/200')
  cross('average', closes, lines.ma200, (word) => `Price crossed ${word} the 200 average (${price(lines.ma200[index])})`, '200')
  cross('average', closes, lines.ma50, (word) => `Price crossed ${word} the 50 average (${price(lines.ma50[index])})`)
  cross('average', lines.ma10, lines.ma20, (word) => `The 10 average crossed ${word} the 20 average`)
  const { k, d } = lines.stochastic
  cross('stochastic', k, d, (word) => `Stochastic: %K (${k[index].toFixed(0)}) crossed ${word} %D`)
  if (crossAt(k, 80, index) < 0) add('stochastic', false, 'Stochastic left the top zone (fell below 80)')
  if (crossAt(k, 20, index) > 0) add('stochastic', true, 'Stochastic left the bottom zone (rose above 20)')
  cross('macd', lines.macd.histogram, lines.macd.average, (word) => `MACD crossed ${word} its average`)
  cross('macd', lines.macd.histogram, 0, (word) => `MACD crossed ${word} zero`)
  const volume = bars[index].volume / usualVolume(frame, bars, lines, index)
  if (closed && index && volume >= UNUSUAL_VOLUME) {
    const up = closes[index] >= closes[index - 1]
    add('volume', up, `Unusual volume: ${volume.toFixed(1)} times the average, with a ${up ? 'rising' : 'falling'} price`, 'Vol')
  }
  return found
}

function lineSignals(frame: Frame, bars: Bar[], index: number, levels: Level[]): Signal[] {
  const found: Signal[] = []
  const bar = bars[index]
  const before = bars[index - 1]
  const room = slack(bars, index)
  const add = (kind: Kind, up: boolean, text: string) => found.push({ index, time: bar.time, frame, kind, up, text, short: '' })
  for (const kind of ['resistance', 'support'] as const) {
    // The line is drawn without this candle, so a break is measured against what was known before it.
    const line = trendLine(bars, frame, kind, index)
    if (!line) continue
    const sign = kind === 'resistance' ? 1 : -1
    const near = (i: number) => sign * (kind === 'resistance' ? bars[i].high : bars[i].low) >= sign * lineAt(line, i) - room
    const value = lineAt(line, index)
    const name = `${kind === 'resistance' ? 'upper' : 'lower'} trend line (${price(value)})`
    if (sign * bar.close > sign * value + room) add('trendline', sign > 0, `Price broke the ${name}`)
    else if (near(index) && !near(index - 1)) add('trendline', sign < 0, `Price touched the ${name}, and it held`)
  }
  for (const level of levels) {
    const name = level.label === 'All-time high' ? 'the all-time high' : ''
    if (before.close <= level.price && bar.close > level.price) add('level', true, `Price broke above ${name || 'resistance'} at ${price(level.price)}`)
    else if (before.close >= level.price && bar.close < level.price) add('level', false, `Price broke below ${name || 'support'} at ${price(level.price)}`)
    else if (before.close < level.price && bar.high >= level.price * 0.997 && before.high < level.price * 0.997) add('level', false, `Price touched ${name || 'resistance'} at ${price(level.price)} and closed below it`)
    else if (before.close > level.price && bar.low <= level.price * 1.003 && before.low > level.price * 1.003) add('level', true, `Price touched ${name || 'support'} at ${price(level.price)} and closed above it`)
  }
  return found
}

/** All signals of the last candles, newest first. `levelsBefore` gives the levels that were known before a date. */
export function recentSignals(frame: Frame, bars: Bar[], lines: Indicators, closed: boolean, levelsBefore: (date: string) => Level[]): Signal[] {
  const result: Signal[] = []
  for (let index = bars.length - 1; index > Math.max(20, bars.length - 1 - RECENT[frame]); index--) {
    result.push(
      ...indicatorSignals(frame, bars, lines, index, closed || index < bars.length - 1),
      ...lineSignals(frame, bars, index, levelsBefore(bars[index].time.slice(0, 10))),
    )
  }
  return result
}
