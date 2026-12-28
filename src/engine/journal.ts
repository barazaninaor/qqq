import { group, periodClosed, periodOf, type Bar, type Frame } from './bars.ts'
import { indicators, type Indicators } from './indicators.ts'
import { indicatorSignals, lineSignals, UNUSUAL_VOLUME, type Level, type Signal } from './signals.ts'

export type Verdict = 'Up' | 'Leaning Up' | 'Mixed' | 'Leaning Down' | 'Down'
export interface Data { daily: Bar[]; vix: Bar[] }
export interface Series { frame: Frame; bars: Bar[]; lines: Indicators }
export interface Book { data: Data; day: Series; week: Series; month: Series; levels: (before: string) => Level[] }
export interface Part { frame: Frame; index: number; change: number; verdict: Verdict; signals: Signal[]; text: string; levels: Level[] }
export interface Entry { date: string; index: number; close: number; change: number; title: string; verdict: Verdict; day: Part; week: Part | null; month: Part | null }

const price = (value: number) => value.toFixed(2)
const move = (bars: Bar[], index: number) => (bars[index].close / bars[index - 1].close - 1) * 100

export function candle(bar: Bar): { name: string; tone: number; meaning: string } {
  const spread = bar.high - bar.low
  const body = Math.abs(bar.close - bar.open)
  const upper = bar.high - Math.max(bar.open, bar.close)
  const lower = Math.min(bar.open, bar.close) - bar.low
  const green = bar.close >= bar.open
  if (spread <= 0) return { name: 'flat candle', tone: 0, meaning: 'nothing moved' }
  if (lower >= 2 * body && upper <= Math.max(body, spread * 0.15)) return { name: 'hammer', tone: 1, meaning: 'sellers pushed down and buyers took it back' }
  if (upper >= 2 * body && lower <= Math.max(body, spread * 0.15)) return { name: 'shooting star', tone: -1, meaning: 'buyers could not hold the high' }
  if (body <= spread * 0.1) return { name: 'doji', tone: 0, meaning: 'a fight between buyers and sellers that nobody won' }
  if (body >= spread * 0.7) return { name: `full ${green ? 'green' : 'red'} candle`, tone: green ? 1 : -1, meaning: `${green ? 'buyers' : 'sellers'} were in control to the close` }
  return { name: `small ${green ? 'green' : 'red'} candle`, tone: 0, meaning: 'no strong message' }
}

/** Prices where QQQ turned at least twice in the last three years, plus the all-time high. */
export function findLevels(daily: Bar[]): Level[] {
  const side = 10
  const bars = daily.slice(-756)
  const turns: number[] = []
  for (let i = side; i < bars.length - side; i++) {
    let top = true
    let bottom = true
    for (let j = i - side; j <= i + side && (top || bottom); j++) {
      top &&= bars[j].high <= bars[i].high
      bottom &&= bars[j].low >= bars[i].low
    }
    if (top) turns.push(bars[i].high)
    if (bottom) turns.push(bars[i].low)
  }
  turns.sort((a, b) => a - b)
  const groups: number[][] = []
  for (const turn of turns) {
    const last = groups.at(-1)
    if (last && turn <= last[0] * 1.015) last.push(turn)
    else groups.push([turn])
  }
  const top = daily.reduce((high, bar) => Math.max(high, bar.high), 0)
  return [
    ...groups.filter((item) => item.length > 1).map((item) => ({ price: item.reduce((a, b) => a + b) / item.length, label: `${item.length} turns` })).filter((level) => Math.abs(level.price / top - 1) > 0.01),
    { price: top, label: 'All-time high' },
  ].sort((a, b) => a.price - b.price)
}

export function openBook(data: Data): Book {
  const series = (frame: Frame, bars: Bar[]): Series => ({ frame, bars, lines: indicators(bars) })
  const known = new Map<string, Level[]>()
  return {
    data, day: series('day', data.daily), week: series('week', group(data.daily, 'week')), month: series('month', group(data.daily, 'month')),
    levels: (before) => {
      if (!known.has(before)) {
        const past = data.daily.filter((bar) => bar.time < before)
        known.set(before, past.length ? findLevels(past) : [])
      }
      return known.get(before)!
    },
  }
}

/** Trend (price and averages) and momentum (stochastic, MACD, candle, volume) have equal weight. Momentum alone is never enough for a clear verdict. */
function verdictOf({ bars, lines }: Series, i: number): Verdict {
  const mean = (values: number[]) => {
    const known = values.filter((value) => value)
    return known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0
  }
  const compare = (a: number, b: number) => (Number.isNaN(a) || Number.isNaN(b) ? 0 : Math.sign(a - b))
  const trend = mean([compare(bars[i].close, lines.ma50[i]), compare(bars[i].close, lines.ma200[i]), compare(lines.ma50[i], lines.ma200[i])])
  const loud = bars[i].volume >= 1.2 * lines.volumeAverage[i] ? Math.sign(move(bars, i)) : 0
  const momentum = mean([compare(lines.k[i], lines.d[i]), compare(lines.macd[i], lines.macdAverage[i]), Math.sign(lines.macd[i]), candle(bars[i]).tone, loud])
  const net = (trend + momentum) / 2
  if (Math.abs(net) < 0.21) return 'Mixed'
  if (net > 0) return net >= 0.5 && trend > 0 ? 'Up' : 'Leaning Up'
  return net <= -0.5 && trend < 0 ? 'Down' : 'Leaning Down'
}
export const sideOf = (verdict: Verdict) => (verdict === 'Mixed' ? 0 : verdict.endsWith('Up') ? 1 : -1)

/** The whole entry: what happened, where price is, momentum, and the next prices to watch. It describes, and does not predict. */
function summary({ frame, bars, lines }: Series, i: number, levels: Level[]): string {
  const bar = bars[i]
  const [close, ma50, ma200] = [bar.close, lines.ma50[i], lines.ma200[i]]
  const change = move(bars, i)
  const shape = candle(bar)
  const share = bar.volume / lines.volumeAverage[i]
  const volume = share >= UNUSUAL_VOLUME ? ` on unusual volume (${share.toFixed(1)} times the average)` : share >= 1.15 ? ' on high volume' : share <= 0.75 ? ' on low volume' : ''
  const result = [`QQQ ${Math.abs(change) < 0.15 ? 'was almost unchanged' : `${change > 0 ? 'rose' : 'fell'} ${Math.abs(change).toFixed(2)}%`} and closed at ${price(close)}${volume}.`]
  if (['hammer', 'shooting star', 'doji'].includes(shape.name)) result.push(`The candle is a ${shape.name}: ${shape.meaning}.`)

  if (!Number.isNaN(ma200)) {
    result.push(close > ma50 === close > ma200 ? `Price is ${close > ma50 ? 'above' : 'below'} the 50 and the 200 averages.`
      : `Price is above the ${close > ma50 ? '50' : '200'} average, but below the ${close > ma50 ? '200' : '50'}.`)
  } else if (!Number.isNaN(ma50)) result.push(`Price is ${close > ma50 ? 'above' : 'below'} the 50 average.`)

  if (!Number.isNaN(lines.d[i])) {
    const up = lines.k[i] > lines.d[i]
    const strong = lines.macd[i] > lines.macdAverage[i]
    const zone = lines.k[i] >= 80 ? ' in the top zone' : lines.k[i] <= 20 ? ' in the bottom zone' : ''
    result.push(`The stochastic points ${up ? 'up' : 'down'}${zone}, ${up === strong ? 'and' : 'but'} the MACD is ${strong ? 'above' : 'below'} its average.`)
  }

  const places = [
    ...levels.map((level) => ({ price: level.price, name: level.label === 'All-time high' ? 'the all-time high' : level.price > close ? 'resistance' : 'support' })),
    { price: ma50, name: `the 50-${frame} average` }, { price: ma200, name: `the 200-${frame} average` },
  ].filter((place) => !Number.isNaN(place.price) && Math.abs(place.price / close - 1) > 0.003).sort((a, b) => a.price - b.price)
  const above = places.find((place) => place.price > close)
  const below = places.findLast((place) => place.price < close)
  const watch = [above && `${price(above.price)} above (${above.name})`, below && `${price(below.price)} below (${below.name})`].filter(Boolean)
  if (watch.length) result.push(`Watch ${watch.join(' and ')}.`)
  return result.join(' ')
}

function part(book: Book, series: Series, index: number, date: string): Part {
  const { frame, bars, lines } = series
  const verdict = verdictOf(series, index)
  const levels = book.levels(bars[index].time)
  const signals = [...indicatorSignals(frame, bars, lines, index), ...lineSignals(frame, bars, index, levels)].sort((a, b) => a.rank - b.rank)
  const text = [summary(series, index, levels), frame === 'day' ? fear(book.data.vix, date) : ''].filter(Boolean).join(' ')
  return { frame, index, change: move(bars, index), verdict, signals, text, levels }
}

/** The VIX is mentioned only when it says something. */
function fear(vix: Bar[], date: string): string {
  const i = vix.findIndex((bar) => bar.time === date)
  if (i < 1) return ''
  const change = move(vix, i)
  const value = vix[i].close
  if (Math.abs(change) < 10 && value < 25) return ''
  return `The VIX ${Math.abs(change) < 10 ? 'is high, at' : change > 0 ? 'jumped to' : 'fell to'} ${value.toFixed(1)}.`
}

function titleOf(book: Book, day: Part): string {
  if (day.signals.length) return day.signals[0].title
  const { bars, lines } = book.day
  const bar = bars[day.index]
  const shape = candle(bar).name
  const start = shape === 'hammer' ? 'A Hammer' : shape === 'shooting star' ? 'A Shooting Star' : shape === 'doji' ? 'A Doji'
    : Math.abs(day.change) < 0.4 ? 'A Quiet Day' : Math.abs(day.change) > 1.5 ? `A Strong ${day.change > 0 ? 'Green' : 'Red'} Day` : `A ${day.change > 0 ? 'Green' : 'Red'} Day`
  const over = [lines.ma50[day.index], lines.ma200[day.index]].map((value) => bar.close > value)
  return `${start} ${over[0] && over[1] ? 'Above Both Averages' : over[0] || over[1] ? 'Between the Averages' : 'Below Both Averages'}`
}

/** One day of the journal. The week and the month appear only on their last session. */
export function writeEntry(book: Book, index: number): Entry {
  const { bars } = book.day
  const date = bars[index].time
  const next = bars[index + 1]?.time
  const larger = (series: Series, frame: 'week' | 'month') => {
    const done = next ? periodOf(next, frame) !== periodOf(date, frame) : periodClosed(date, frame)
    return done ? part(book, series, series.bars.findLastIndex((bar) => bar.time === periodOf(date, frame)), date) : null
  }
  const day = part(book, book.day, index, date)
  return {
    date, index, close: bars[index].close, change: day.change, title: titleOf(book, day), verdict: day.verdict,
    day, week: larger(book.week, 'week'), month: larger(book.month, 'month'),
  }
}
