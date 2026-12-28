import type { Bar, Frame } from './bars.ts'
import type { Indicators, Line } from './indicators.ts'

export type Kind = 'average' | 'stochastic' | 'macd' | 'volume' | 'trendline' | 'level'
export interface Signal { index: number; time: string; frame: Frame; kind: Kind; up: boolean; title: string; text: string; rank: number }
export interface Level { price: number; label: string }
export interface TrendLine { from: number; to: number; start: number; end: number; touches: number; kind: 'resistance' | 'support' }

export const UNUSUAL_VOLUME = 1.5
/** How far back a trend line may start, in candles. */
const LOOK: Record<Frame, number> = { month: 60, week: 104, day: 130 }
const SIDE: Record<Frame, number> = { month: 2, week: 3, day: 4 }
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

type Add = (kind: Kind, up: boolean, rank: number, title: string, text: string) => void
const collect = (frame: Frame, bars: Bar[], index: number): [Signal[], Add] => {
  const found: Signal[] = []
  return [found, (kind, up, rank, title, text) => found.push({ index, time: bars[index].time, frame, kind, up, rank, title, text })]
}

/** Signals that come from the indicators. A lower rank is more important. */
export function indicatorSignals(frame: Frame, bars: Bar[], lines: Indicators, index: number, closed = true): Signal[] {
  const [found, add] = collect(frame, bars, index)
  if (!index) return found
  const cross = (kind: Kind, rank: number, a: Line, b: Line | number, first: string, second: string, value = '') => {
    const side = crossAt(a, b, index)
    const word = side > 0 ? 'above' : 'below'
    if (side) add(kind, side > 0, rank, `${first} Crosses ${side > 0 ? 'Above' : 'Below'} ${second}`, `${first} crossed ${word} ${second.toLowerCase()}${value}.`)
  }
  cross('average', 1, lines.ma50, lines.ma200, 'The 50 Average', 'the 200 Average')
  cross('average', 2, lines.closes, lines.ma200, 'Price', 'the 200 Average', ` (${price(lines.ma200[index])})`)
  cross('average', 5, lines.closes, lines.ma50, 'Price', 'the 50 Average', ` (${price(lines.ma50[index])})`)
  cross('macd', 8, lines.macd, 0, 'MACD', 'Zero')
  cross('macd', 9, lines.macd, lines.macdAverage, 'MACD', 'Its Average')
  if (crossAt(lines.k, 80, index) < 0) add('stochastic', false, 10, 'Stochastic Falls Below 80', 'The stochastic left the top zone.')
  if (crossAt(lines.k, 20, index) > 0) add('stochastic', true, 10, 'Stochastic Rises Above 20', 'The stochastic left the bottom zone.')
  const side = crossAt(lines.k, lines.d, index)
  if (side) add('stochastic', side > 0, 11, `Stochastic Crosses ${side > 0 ? 'Up' : 'Down'}`, `%K (${lines.k[index].toFixed(0)}) crossed ${side > 0 ? 'above' : 'below'} %D (${lines.d[index].toFixed(0)}).`)
  const volume = bars[index].volume / lines.volumeAverage[index]
  if (closed && volume >= UNUSUAL_VOLUME) {
    const up = lines.closes[index] >= lines.closes[index - 1]
    add('volume', up, 6, `Unusual Volume on a ${up ? 'Green' : 'Red'} ${{ day: 'Day', week: 'Week', month: 'Month' }[frame]}`, `Volume was ${volume.toFixed(1)} times its average.`)
  }
  return found
}

/** Breaks and touches of trend lines and of price levels. `levels` are those that were known before this candle. */
export function lineSignals(frame: Frame, bars: Bar[], index: number, levels: Level[]): Signal[] {
  const [found, add] = collect(frame, bars, index)
  const bar = bars[index]
  const before = bars[index - 1]
  const room = slack(bars, index)
  for (const kind of ['resistance', 'support'] as const) {
    // The line is found without this candle, so a break is measured against what was known before it.
    const line = trendLine(bars, frame, kind, index)
    if (!line) continue
    const sign = kind === 'resistance' ? 1 : -1
    const near = (i: number) => sign * (kind === 'resistance' ? bars[i].high : bars[i].low) >= sign * lineAt(line, i) - room
    const value = lineAt(line, index)
    const name = kind === 'resistance' ? 'Upper' : 'Lower'
    if (sign * bar.close > sign * value + room) add('trendline', sign > 0, 4, `Price Breaks the ${name} Trend Line`, `The line was at ${price(value)}, and price closed at ${price(bar.close)}.`)
    else if (near(index) && !near(index - 1)) add('trendline', sign < 0, 7, `Price Touches the ${name} Trend Line`, `The line is at ${price(value)}, and it held.`)
  }
  for (const level of levels) {
    const top = level.label === 'All-time high'
    const name = (above: boolean) => (top ? 'the All-Time High' : above ? 'Resistance' : 'Support')
    const at = `The level is ${price(level.price)}`
    if (before.close <= level.price && bar.close > level.price) add('level', true, 3, `Price Breaks Above ${name(true)}`, `${at}.`)
    else if (before.close >= level.price && bar.close < level.price) add('level', false, 3, `Price Breaks Below ${name(false)}`, `${at}.`)
    else if (before.close < level.price && bar.high >= level.price * 0.997 && before.high < level.price * 0.997) add('level', false, 7, `Price Touches ${name(true)}`, `${at}, and price closed below it.`)
    else if (before.close > level.price && bar.low <= level.price * 1.003 && before.low > level.price * 1.003) add('level', true, 7, `Price Touches ${name(false)}`, `${at}, and price closed above it.`)
  }
  return found
}
