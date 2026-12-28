import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { group, monday, parseCsv, periodClosed, toCsv, type Bar } from '../src/engine/bars.ts'
import { badDays, repair } from '../src/engine/clean.ts'
import { analyze, candle, lastCross, levels } from '../src/engine/analysis.ts'
import { indicators, vwap } from '../src/engine/indicators.ts'
import { indicatorSignals, lineAt, recentSignals, trendLine } from '../src/engine/signals.ts'
import { trackRecord } from '../src/engine/record.ts'

const read = (name: string) => parseCsv(readFileSync(new URL(`../public/data/${name}.csv`, import.meta.url), 'utf8'))
const data = { daily: read('daily'), hourly: read('hourly'), vix: read('vix') }
const until = (date: string) => data.daily.filter((bar) => bar.time <= date)
const near = (value: number, expected: number, margin: number) => assert.ok(Math.abs(value - expected) <= margin, `${value} is not ${expected}`)

test('daily values match TC2000 on 2026-12-28', () => {
  const lines = indicators(until('2026-12-28'), 'day')
  near(lines.stochastic.k.at(-1)!, 93.03, 0.02)
  near(lines.macd.histogram.at(-1)!, 5.54, 0.01)
})

test('RSI matches the values that TC2000 showed in the past', () => {
  const daily = (date: string) => indicators(until(date), 'day').rsi.at(-1)!
  const weekly = (date: string) => indicators(group(until(date), 'week'), 'week').rsi.at(-1)!
  near(daily('2024-09-26'), 90, 0.5)
  near(daily('2024-09-27'), 84, 0.5)
  near(daily('2024-11-27'), 38, 0.5)
  near(weekly('2025-07-18'), 82.59, 0.02)
  near(weekly('2025-07-21'), 88, 0.5)
})

test('weekly and monthly candles keep every session', () => {
  assert.equal(monday('2026-12-27'), '2026-12-21')
  for (const frame of ['week', 'month'] as const) {
    const bars = group(data.daily, frame)
    near(bars.reduce((sum, bar) => sum + bar.volume, 0) / data.daily.reduce((sum, bar) => sum + bar.volume, 0), 1, 1e-9)
    assert.equal(bars.at(-1)!.close, data.daily.at(-1)!.close)
  }
  assert.equal(periodClosed('2026-12-25', 'week'), true)
  assert.equal(periodClosed('2026-12-28', 'week'), false)
  assert.equal(periodClosed('2026-12-31', 'month'), true)
  assert.equal(periodClosed('2026-10-30', 'month'), true)
})

test('an analysis of a past day does not use later prices', () => {
  const date = '2025-04-08'
  const past = { daily: until(date), hourly: data.hourly.filter((bar) => bar.time.slice(0, 10) <= date), vix: data.vix.filter((bar) => bar.time <= date) }
  assert.deepEqual(analyze(data, date), analyze(past, date))
})

test('every session of the last three years gets a full analysis', () => {
  for (const bar of data.daily.slice(-756).filter((_, i) => i % 9 === 0)) {
    const result = analyze(data, bar.time)
    const text = JSON.stringify([result.headline, result.summary, result.watch, result.vix, Object.values(result.frames).map((item) => [item.story, item.cautions, item.checks, item.signals, item.trendLines])])
    assert.doesNotMatch(text, /NaN|undefined|null|Infinity/, bar.time)
  }
})

test('the crash of April 2025 reads as weak and the summer of 2025 as strong', () => {
  assert.equal(analyze(data, '2025-04-08').frames.day!.verdict, 'Bearish')
  assert.equal(analyze(data, '2025-04-08').frames.week!.verdict, 'Leaning Down')
  assert.equal(analyze(data, '2025-06-27').frames.day!.verdict, 'Bullish')
})

const bar = (open: number, high: number, low: number, close: number, time = '2026-01-05', volume = 1): Bar => ({ time, open, high, low, close, volume })

test('candle shapes', () => {
  assert.equal(candle(bar(10, 10.2, 7, 10.1)).name, 'hammer')
  assert.equal(candle(bar(10, 13, 9.9, 10.1)).name, 'shooting star')
  assert.equal(candle(bar(10, 12, 8, 10.1)).name, 'doji')
  assert.equal(candle(bar(10, 14, 10, 14)).name, 'full green candle')
  assert.equal(candle(bar(10, 10, 10, 10)).tone, 'flat')
})

test('crosses, session VWAP and levels', () => {
  assert.deepEqual(lastCross([1, 3, 4], [2, 2, 2]), { ago: 1, up: true })
  assert.equal(lastCross([3, 3], [2, 2]), null)
  assert.deepEqual(vwap([bar(1, 3, 3, 3, '2026-01-05T09:00'), bar(1, 9, 9, 9, '2026-01-06T09:00')], 'hour'), [3, 9])
  assert.ok(levels(until('2026-12-28')).some((level) => Math.abs(level.price - 636) < 5))
  assert.deepEqual(parseCsv(toCsv(data.daily.slice(-3))), data.daily.slice(-3))
})

test('the track record counts only signals whose result is known', () => {
  const record = trackRecord(data.daily, 'day')
  assert.equal(record.base.times, data.daily.length - 1 - record.ahead)
  assert.ok(record.rows.every((row) => row.times <= record.base.times))
})

test('signals: averages, stochastic, MACD and unusual volume', () => {
  const daily = until('2026-12-28')
  const lines = indicators(daily, 'day')
  const texts = (date: string) => indicatorSignals('day', daily, lines, daily.findIndex((item) => item.time === date)).map((signal) => signal.text)
  assert.ok(texts('2025-04-07').some((text) => text.startsWith('Unusual volume')))
  const recent = recentSignals('day', daily, lines, true, () => [])
  assert.ok(recent.some((signal) => signal.kind === 'average' && signal.up && signal.text.startsWith('The 10 average')))
  // The volume of an open week is never called unusual.
  assert.ok(!indicatorSignals('day', daily, lines, daily.findIndex((item) => item.time === '2025-04-07'), false).some((signal) => signal.kind === 'volume'))
})

test('signals: a level that is broken or touched', () => {
  const flat = Array.from({ length: 40 }, (_, i) => bar(100, 101, 99, 100, `2026-01-${String(i + 1).padStart(2, '0')}`))
  const run = (last: Bar) => {
    const bars = [...flat, last]
    return recentSignals('day', bars, indicators(bars, 'day'), true, () => [{ price: 105, label: 'Resistance, 3 turns' }]).filter((signal) => signal.kind === 'level' && signal.index === 40)
  }
  assert.match(run(bar(100, 107, 100, 106, '2026-02-20'))[0].text, /broke above resistance at 105.00/)
  assert.match(run(bar(100, 105, 100, 102, '2026-02-20'))[0].text, /touched resistance/)
  assert.equal(run(bar(100, 102, 100, 101, '2026-02-20')).length, 0)
})

test('signals: a falling trend line is found, and a break of it', () => {
  const bars = Array.from({ length: 60 }, (_, i) => {
    const middle = 200 - i + 6 * Math.sin((i / 10) * Math.PI)
    return bar(middle, middle + 1, middle - 1, middle, `2026-03-01T${String(i).padStart(3, '0')}`)
  })
  const line = trendLine(bars, 'day', 'resistance')!
  assert.ok(line && line.end < line.start && line.touches >= 2)
  const next = lineAt(line, 60)
  const broken = [...bars, bar(next, next + 12, next, next + 10, '2026-03-02T000')]
  const signals = recentSignals('day', broken, indicators(broken, 'day'), true, () => [])
  assert.ok(signals.some((signal) => signal.kind === 'trendline' && signal.up && signal.index === 60 && signal.text.includes('broke the upper')))
})

test('an impossible hourly volume is replaced, and good days are not touched', () => {
  const hour = (date: string, volume: number) => bar(1, 1, 1, 1, `${date}T13:00`, volume)
  const daily = ['2026-01-05', '2026-01-06', '2026-01-07'].map((date) => bar(1, 1, 1, 1, date, 100))
  const hours = [hour('2026-01-05', 20), hour('2026-01-06', 900), hour('2026-01-07', 95)]
  assert.deepEqual(badDays(hours, daily), ['2026-01-06'])
  assert.deepEqual(repair(hours, [], daily).map((item) => item.volume), [20, 20, 95])
  assert.deepEqual(repair(hours, [hour('2026-01-06', 33)], daily).map((item) => item.volume), [20, 33, 95])
  // A saved good day stays, also when the new answer looks possible.
  assert.equal(repair(hours, [hour('2026-01-05', 18)], daily)[0].volume, 18)
})

test('the saved hourly volume fits the daily volume', () => assert.deepEqual(badDays(data.hourly, data.daily), []))
