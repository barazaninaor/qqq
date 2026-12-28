import { group, periodClosed, type Bar, type Frame } from './bars.ts'
import { recentSignals, trendLine, type Level, type Signal, type TrendLine } from './signals.ts'
import { indicators, sma, vwapAnchor, type Indicators, type Line } from './indicators.ts'

export type Tone = 'up' | 'down' | 'flat'
export interface Check { id: string; title: string; tone: Tone; detail: string }
export interface FrameAnalysis {
  frame: Frame; bars: Bar[]; lines: Indicators; verdict: Verdict; checks: Check[]; cautions: string[]; story: string[]; closed: boolean; trend: number; momentum: number
  signals: Signal[]; trendLines: TrendLine[]
}
export type Verdict = 'Bullish' | 'Leaning Up' | 'Mixed' | 'Leaning Down' | 'Bearish'

export const RULES = {
  overbought: 80, oversold: 30, stochasticHigh: 80, stochasticLow: 20,
  /** The distance from the 10 average is unusual when it is in the outer 5% of the history. */
  stretchedShare: 0.05,
  recentCross: 5, highVolume: 1.2, vixCalm: 20, vixFear: 30,
}

export const UNIT: Record<Frame, string> = { month: 'month', week: 'week', day: 'day', hour: 'hour' }
export const price = (value: number) => value.toFixed(2)
const plural = (count: number, frame: Frame) => `${count} ${UNIT[frame]}${count === 1 ? '' : 's'}`
const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`

/** The last time that line a moved to the other side of line b. */
export function lastCross(a: Line, b: Line): { ago: number; up: boolean } | null {
  for (let i = a.length - 1; i > 0; i--) {
    const now = a[i] - b[i]
    const before = a[i - 1] - b[i - 1]
    if (Number.isNaN(now) || Number.isNaN(before)) return null
    if (now > 0 !== before > 0) return { ago: a.length - 1 - i, up: now > 0 }
  }
  return null
}

export function candle(bar: Bar): { name: string; tone: Tone; meaning: string } {
  const spread = bar.high - bar.low
  const body = Math.abs(bar.close - bar.open)
  const upper = bar.high - Math.max(bar.open, bar.close)
  const lower = Math.min(bar.open, bar.close) - bar.low
  const green = bar.close >= bar.open
  if (spread <= 0) return { name: 'flat candle', tone: 'flat', meaning: 'nothing moved' }
  if (lower >= 2 * body && upper <= Math.max(body, spread * 0.15)) return { name: 'hammer', tone: 'up', meaning: 'sellers pushed down and buyers took it back' }
  if (upper >= 2 * body && lower <= Math.max(body, spread * 0.15)) return { name: 'shooting star', tone: 'down', meaning: 'buyers could not hold the high' }
  if (body <= spread * 0.1) return { name: 'doji', tone: 'flat', meaning: 'buyers and sellers ended in balance' }
  if (body >= spread * 0.7) return { name: `full ${green ? 'green' : 'red'} candle`, tone: green ? 'up' : 'down', meaning: `${green ? 'buyers' : 'sellers'} were in control to the close` }
  return { name: `regular ${green ? 'green' : 'red'} candle`, tone: 'flat', meaning: 'no strong message' }
}

/** Prices where QQQ turned at least twice in the last three years, plus the all-time high. */
export function levels(daily: Bar[]): Level[] {
  const side = 10
  const bars = daily.slice(-756)
  const turns: number[] = []
  for (let i = side; i < bars.length - side; i++) {
    const part = bars.slice(i - side, i + side + 1)
    if (part.every((bar) => bar.high <= bars[i].high)) turns.push(bars[i].high)
    if (part.every((bar) => bar.low >= bars[i].low)) turns.push(bars[i].low)
  }
  turns.sort((a, b) => a - b)
  const groups: number[][] = []
  for (const turn of turns) {
    const last = groups.at(-1)
    if (last && turn <= last[0] * 1.015) last.push(turn)
    else groups.push([turn])
  }
  const close = daily.at(-1)!.close
  const found = groups.filter((item) => item.length > 1).map((item) => {
    const value = item.reduce((a, b) => a + b) / item.length
    return { price: value, label: `${value > close ? 'Resistance' : 'Support'}, ${item.length} turns` }
  })
  const top = Math.max(...daily.map((bar) => bar.high))
  return [...found.filter((level) => Math.abs(level.price / top - 1) > 0.01), { price: top, label: 'All-time high' }].sort((a, b) => a.price - b.price)
}

function compare(id: string, title: string, a: Line, b: Line, frame: Frame, names: [string, string], digits = 2): Check {
  const [x, y] = [a.at(-1)!, b.at(-1)!]
  if (Number.isNaN(x) || Number.isNaN(y)) return { id, title, tone: 'flat', detail: 'Not enough history.' }
  const cross = lastCross(a, b)
  const when = !cross || cross.ago > 60 ? '' : cross.ago === 0 ? ` Crossed this ${UNIT[frame]}.` : ` Crossed ${plural(cross.ago, frame)} ago.`
  return { id, title, tone: x > y ? 'up' : 'down', detail: `${names[0]} ${x.toFixed(digits)} is ${x > y ? 'above' : 'below'} ${names[1]} ${y.toFixed(digits)}.${when}` }
}

const TREND = ['ma50', 'ma200', 'trend', 'short']

/** From -1 (all checks point down) to 1 (all point up). */
function score(checks: Check[]): number {
  const up = checks.filter((check) => check.tone === 'up').length
  const down = checks.filter((check) => check.tone === 'down').length
  return up + down ? (up - down) / (up + down) : 0
}

/** Trend and momentum have equal weight. Momentum alone is never enough for Bullish or Bearish. */
function verdictOf(trend: number, momentum: number): Verdict {
  const net = (trend + momentum) / 2
  if (Math.abs(net) < 0.21) return 'Mixed'
  if (net > 0) return net >= 0.5 && trend > 0 ? 'Bullish' : 'Leaning Up'
  return net <= -0.5 && trend < 0 ? 'Bearish' : 'Leaning Down'
}

function averagesStory(close: number, lines: Indicators, frame: Frame): string {
  const [ma50, ma200] = [lines.ma50.at(-1)!, lines.ma200.at(-1)!]
  const unit = UNIT[frame]
  if (Number.isNaN(ma50)) return `There is not enough history for the 50-${unit} average.`
  if (Number.isNaN(ma200)) return `Price is ${close > ma50 ? 'above' : 'below'} the 50-${unit} average (${price(ma50)}).`
  const over50 = close > ma50
  const over200 = close > ma200
  const place = over50 === over200
    ? `Price is ${over50 ? 'above' : 'below'} both the 50 average (${price(ma50)}) and the 200 average (${price(ma200)})`
    : `Price is between the 50 average (${price(ma50)}) and the 200 average (${price(ma200)})`
  const cross = lastCross(lines.ma50, lines.ma200)
  const news = cross && cross.ago <= 30
    ? ` The 50 crossed ${cross.up ? 'above' : 'below'} the 200 ${cross.ago ? `${plural(cross.ago, frame)} ago` : `this ${unit}`}, which is a ${cross.up ? 'strong' : 'weak'} sign for the longer trend.`
    : ` The 50 is ${ma50 > ma200 ? 'above' : 'below'} the 200, so the longer trend still points ${ma50 > ma200 ? 'up' : 'down'}.`
  return `${place}.${news}`
}

function momentumStory(lines: Indicators, frame: Frame): string {
  const { k, d } = lines.stochastic
  const { histogram, average } = lines.macd
  const parts = [
    { name: 'the stochastic', up: k.at(-1)! > d.at(-1)!, cross: lastCross(k, d) },
    { name: 'the MACD', up: histogram.at(-1)! > average.at(-1)!, cross: lastCross(histogram, average) },
    { name: 'the RSI', up: lines.rsi.at(-1)! > lines.rsiAverage.at(-1)!, cross: lastCross(lines.rsi, lines.rsiAverage) },
  ]
  const join = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0])
  const upper = (text: string) => text[0].toUpperCase() + text.slice(1)
  const up = parts.filter((part) => part.up)
  const down = parts.filter((part) => !part.up)
  const verb = (list: unknown[]) => (list.length > 1 ? 'are' : 'is')
  const line = !down.length ? 'The stochastic, the MACD and the RSI are all above their averages, so momentum is up'
    : !up.length ? 'The stochastic, the MACD and the RSI are all below their averages, so momentum is down'
      : `Momentum is split: ${join(up.map((part) => part.name))} ${verb(up)} above ${up.length > 1 ? 'their averages' : 'its average'}, and ${join(down.map((part) => part.name))} ${verb(down)} below`
  const fresh = parts.filter((part) => part.cross && part.cross.ago <= 1)
  const news = fresh.map((part) => `${upper(part.name)} crossed ${part.cross!.up ? 'up' : 'down'} ${part.cross!.ago ? `one ${UNIT[frame]} ago` : `this ${UNIT[frame]}`}.`)
  return [`${line}.`, ...news].join(' ')
}

export function analyzeFrame(frame: Frame, bars: Bar[], closed: boolean, levelsBefore: (date: string) => Level[]): FrameAnalysis {
  const lines = indicators(bars, frame)
  const bar = bars.at(-1)!
  const closes = bars.map((item) => item.close)
  const zero = closes.map(() => 0)
  const unit = UNIT[frame]
  const shape = candle(bar)
  const volume = bar.volume / lines.volumeAverage.at(-1)!
  const green = bar.close >= (bars.at(-2)?.close ?? bar.open)
  // The volume of an unfinished week or month cannot be compared with full ones.
  const loud = closed && volume >= RULES.highVolume

  const checks = [
    compare('ma50', 'Price and the 50 Average', closes, lines.ma50, frame, ['Price', 'the average']),
    compare('ma200', 'Price and the 200 Average', closes, lines.ma200, frame, ['Price', 'the average']),
    compare('trend', 'The 50 and the 200 Averages', lines.ma50, lines.ma200, frame, ['The 50', 'the 200']),
    compare('short', 'The 10 and the 20 Averages', lines.ma10, lines.ma20, frame, ['The 10', 'the 20']),
    compare('stochastic', 'Stochastic', lines.stochastic.k, lines.stochastic.d, frame, ['%K', '%D'], 1),
    compare('macd', 'MACD and Its Average', lines.macd.histogram, lines.macd.average, frame, ['MACD', 'its average']),
    compare('macdZero', 'MACD and Zero', lines.macd.histogram, zero, frame, ['MACD', 'zero,'], 2),
    compare('rsi', 'RSI and Its 5 Average', lines.rsi, lines.rsiAverage, frame, ['RSI', 'its average'], 1),
  ].map((check) => (check.id === 'macdZero' ? { ...check, detail: check.detail.replace('zero, 0.00', 'zero') } : check))
  if (frame === 'day' || frame === 'hour') checks.push(compare('vwap', 'Price and VWAP', closes, lines.vwap, frame, ['Price', 'the VWAP']))
  checks.push(
    { id: 'candle', title: 'Last Candle', tone: shape.tone, detail: `${shape.name[0].toUpperCase()}${shape.name.slice(1)}: ${shape.meaning}.` },
    {
      id: 'volume', title: 'Volume', tone: loud ? (green ? 'up' : 'down') : 'flat',
      detail: !closed ? `The ${unit} is not over, so its volume is not compared yet.` : Number.isNaN(volume) ? 'Not enough history.'
        : `${volume.toFixed(2)} times the average${loud ? `, on a ${green ? 'rising' : 'falling'} ${unit}` : ', no strong message'}.`,
    },
  )

  const cautions: string[] = []
  const strength = lines.rsi.at(-1)!
  if (strength >= RULES.overbought) cautions.push(`RSI is ${strength.toFixed(0)}, which is overbought.`)
  if (strength <= RULES.oversold) cautions.push(`RSI is ${strength.toFixed(0)}, which is oversold.`)
  const { k, d } = lines.stochastic
  if (k.at(-1)! >= RULES.stochasticHigh) cautions.push(`The stochastic is in the top zone (${k.at(-1)!.toFixed(0)}). A fall below 80 is the sign to watch.`)
  if (k.at(-1)! <= RULES.stochasticLow) cautions.push(`The stochastic is in the bottom zone (${k.at(-1)!.toFixed(0)}). ${k.at(-1)! > d.at(-1)! ? 'It has started to turn up.' : 'It has not turned up yet.'}`)
  if (bar.high >= lines.bollinger.upper.at(-1)!) cautions.push(`Price touched the upper Bollinger band (${price(lines.bollinger.upper.at(-1)!)}).`)
  if (bar.low <= lines.bollinger.lower.at(-1)!) cautions.push(`Price touched the lower Bollinger band (${price(lines.bollinger.lower.at(-1)!)}).`)
  const distance = closes.map((close, index) => close / lines.ma10[index] - 1).filter((value) => !Number.isNaN(value))
  const far = distance.at(-1)!
  const share = distance.filter((value) => value <= far).length / distance.length
  if (distance.length > 100 && (share >= 1 - RULES.stretchedShare || share <= RULES.stretchedShare)) {
    cautions.push(`Price is ${Math.abs(far * 100).toFixed(1)}% ${far > 0 ? 'above' : 'below'} the 10 average (${price(lines.ma10.at(-1)!)}), farther than on 95% of past ${unit}s.`)
  }
  const deep = frame === 'month' ? lines.ma50.at(-1)! : frame === 'week' ? lines.ma200.at(-1)! : NaN
  if (!Number.isNaN(deep)) {
    const away = (deep / bar.close - 1) * 100
    cautions.push(`The ${frame === 'month' ? '50-month' : '200-week'} average, the support in deep falls, is at ${price(deep)} (${signed(away)}% from here).`)
  }

  const before = bars.at(-2)
  const change = before ? (bar.close / before.close - 1) * 100 : 0
  const story = [
    `${closed ? `The ${unit} closed` : `The ${unit} is not over yet. So far it is`} at ${price(bar.close)} (${signed(change)}%) with a ${shape.name}: ${shape.meaning}.${loud ? ` Volume was high, ${volume.toFixed(1)} times the average.` : ''}`,
    averagesStory(bar.close, lines, frame),
    momentumStory(lines, frame),
  ]
  const trend = score(checks.filter((check) => TREND.includes(check.id)))
  const momentum = score(checks.filter((check) => !TREND.includes(check.id)))
  const signals = recentSignals(frame, bars, lines, closed, levelsBefore)
  const trendLines = (['resistance', 'support'] as const).flatMap((kind) => trendLine(bars, frame, kind) ?? [])
  return { frame, bars, lines, checks, cautions, story, closed, trend, momentum, signals, trendLines, verdict: verdictOf(trend, momentum) }
}

export interface Watch { up: Level[]; down: Level[] }
export interface Analysis {
  date: string; direction: 'good' | 'mixed' | 'bad'; close: number; change: number; headline: string; summary: string[]; watch: Watch
  frames: Partial<Record<Frame, FrameAnalysis>>; levels: Level[]; vix: { value: number; text: string } | null; anchor: string
}
export interface Data { daily: Bar[]; hourly: Bar[]; vix: Bar[] }

function frameSet(data: Data, date: string) {
  const daily = data.daily.filter((bar) => bar.time <= date)
  const hourly = data.hourly.filter((bar) => bar.time.slice(0, 10) <= date)
  const followed = data.daily.some((bar) => bar.time > date)
  const nextDay = data.daily[daily.length]?.time
  const closed = (frame: 'week' | 'month') => (followed && nextDay
    ? group([daily.at(-1)!, { ...daily.at(-1)!, time: nextDay }], frame).length === 2
    : periodClosed(date, frame))
  const known = new Map<string, Level[]>()
  const levelsBefore = (before: string) => {
    if (!known.has(before)) {
      const past = daily.filter((bar) => bar.time < before)
      known.set(before, past.length ? levels(past) : [])
    }
    return known.get(before)!
  }
  const frames: Partial<Record<Frame, FrameAnalysis>> = {
    month: analyzeFrame('month', group(daily, 'month'), closed('month'), levelsBefore),
    week: analyzeFrame('week', group(daily, 'week'), closed('week'), levelsBefore),
    day: analyzeFrame('day', daily, true, levelsBefore),
  }
  if (hourly.length >= 200 && hourly.at(-1)!.time.startsWith(daily.at(-1)!.time)) frames.hour = analyzeFrame('hour', hourly, true, levelsBefore)
  return { daily, frames }
}

function watchList(close: number, frames: Analysis['frames'], found: Level[]): Watch {
  const all: Level[] = [...found]
  const add = (frame: Frame, key: 'ma10' | 'ma50' | 'ma200' | 'vwap', label: string) => {
    const value = frames[frame]?.lines[key].at(-1)
    if (value && !Number.isNaN(value)) all.push({ price: value, label })
  }
  add('day', 'ma50', '50-day average'); add('day', 'ma200', '200-day average'); add('day', 'vwap', 'Daily VWAP')
  add('week', 'ma10', '10-week average'); add('week', 'ma50', '50-week average'); add('week', 'ma200', '200-week average')
  add('month', 'ma10', '10-month average')
  const nearest = (list: Level[]) => {
    const picked: Level[] = []
    for (const level of list.sort((a, b) => Math.abs(a.price - close) - Math.abs(b.price - close))) {
      const twin = picked.find((item) => Math.abs(item.price / level.price - 1) < 0.004)
      if (twin) twin.label += ` and ${level.label[0].toLowerCase()}${level.label.slice(1)}`
      else picked.push({ ...level })
    }
    return picked.slice(0, 3)
  }
  return { up: nearest(all.filter((level) => level.price > close)), down: nearest(all.filter((level) => level.price <= close)) }
}

function vixText(vix: Bar[], date: string): Analysis['vix'] {
  const bars = vix.filter((bar) => bar.time <= date)
  const last = bars.at(-1)
  if (!last || !bars.at(-2)) return null
  const change = (last.close / bars.at(-2)!.close - 1) * 100
  const mood = last.close < RULES.vixCalm ? 'There is no fear in the market' : last.close < RULES.vixFear ? 'The market is nervous' : 'There is real fear in the market'
  const average = sma(bars.map((bar) => bar.close), 20).at(-1)!
  return { value: last.close, text: `VIX is ${last.close.toFixed(1)} (${signed(change)}%). ${mood}, and it is ${last.close > average ? 'above' : 'below'} its 20-day average.` }
}

const DIRECTION: Record<Verdict, number> = { Bullish: 1, 'Leaning Up': 1, Mixed: 0, 'Leaning Down': -1, Bearish: -1 }

function headlineOf(frames: Analysis['frames']): string {
  const names: [Frame, string][] = [['month', 'Monthly'], ['week', 'Weekly'], ['day', 'Daily']]
  const pick = (side: number) => names.filter(([frame]) => DIRECTION[frames[frame]!.verdict] === side).map(([, name]) => name)
  const [up, down, mixed] = [pick(1), pick(-1), pick(0)]
  if (up.length === 3) return 'All Three Charts Point Up'
  if (down.length === 3) return 'All Three Charts Point Down'
  if (mixed.length === 3) return 'All Three Charts Are Mixed'
  const say = (list: string[], one: string, many: string) => (list.length ? [`${list.join(' and ')} ${list.length > 1 ? many : one}`] : [])
  return [...say(up, 'Points Up', 'Point Up'), ...say(down, 'Points Down', 'Point Down'), ...say(mixed, 'Is Mixed', 'Are Mixed')].join(', ')
}

function summaryOf(frames: Analysis['frames']): string[] {
  const [month, week, day] = [frames.month!, frames.week!, frames.day!]
  const long = DIRECTION[month.verdict] + DIRECTION[week.verdict]
  const short = DIRECTION[day.verdict]
  const main = long > 0 && short > 0 ? 'The bigger trend and the last days both point up.'
    : long > 0 && short < 0 ? 'The bigger trend is up, and the daily chart is falling. This fits a correction inside a rising trend.'
      : long < 0 && short > 0 ? 'The daily chart is rising against a weak bigger trend. This can be a short rebound, until the weekly chart turns up too.'
        : long < 0 && short < 0 ? 'The bigger trend and the last days both point down.'
          : long === 0 && short ? `The daily chart points ${short > 0 ? 'up' : 'down'}, but the bigger charts do not confirm it.`
            : long ? `The bigger trend points ${long > 0 ? 'up' : 'down'}, and the daily chart has no clear direction.` : 'There is no clear direction right now.'
  const over = day.checks.find((check) => check.id === 'ma200')!.tone
  if (short > 0 && over === 'down') return [main, `Price is still below the 200-day average (${price(day.lines.ma200.at(-1)!)}), so the recovery is not confirmed.`]
  if (short < 0 && over === 'up') return [main, `Price is still above the 200-day average (${price(day.lines.ma200.at(-1)!)}), so the long trend is not broken.`]
  return [main]
}

export function analyze(data: Data, date: string): Analysis {
  const { daily, frames } = frameSet(data, date)
  const bar = daily.at(-1)!
  const previous = daily.at(-2)!
  const found = levels(daily)
  const anchor = vwapAnchor(daily)
  const sides = [frames.month!, frames.week!, frames.day!].map((frame) => DIRECTION[frame.verdict])
  const total = sides.reduce((a, b) => a + b, 0)
  const over = frames.day!.checks.find((check) => check.id === 'ma200')!.tone
  // A clear color needs two charts of three, none against them, and the right side of the 200-day average.
  const direction = total >= 2 && over === 'up' ? 'good' : total <= -2 && over === 'down' ? 'bad' : 'mixed'
  return {
    date: bar.time, direction, close: bar.close, change: (bar.close / previous.close - 1) * 100, frames, levels: found,
    headline: headlineOf(frames), summary: summaryOf(frames), watch: watchList(bar.close, frames, found), vix: vixText(data.vix, bar.time),
    anchor: `the ${anchor.kind === 'high' ? 'high' : 'low'} of ${daily[anchor.index].time}`,
  }
}
