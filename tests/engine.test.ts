import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { group, monday, parseCsv, periodClosed, toCsv, type Bar } from '../src/engine/bars.ts'
import { candle, findLevels, openBook, writeEntry } from '../src/engine/journal.ts'
import { messageOf } from '../src/engine/message.ts'
import { indicators } from '../src/engine/indicators.ts'
import { indicatorSignals, lineAt, lineSignals, trendLine } from '../src/engine/signals.ts'

const read = (name: string) => parseCsv(readFileSync(new URL(`../public/data/${name}.csv`, import.meta.url), 'utf8'))
const data = { daily: read('daily'), vix: read('vix') }
const book = openBook(data)
const find = (date: string) => data.daily.findIndex((bar) => bar.time === date)
const near = (value: number, expected: number, margin: number) => assert.ok(Math.abs(value - expected) <= margin, `${value} is not ${expected}`)
const bar = (open: number, high: number, low: number, close: number, time = '2026-01-05', volume = 1): Bar => ({ time, open, high, low, close, volume })

test('values match TC2000 on 2026-12-28', () => {
  const i = find('2026-12-28')
  near(book.day.lines.k[i], 93.03, 0.02)
  near(book.day.lines.macd[i], 5.54, 0.01)
})

test('weekly and monthly candles keep every session', () => {
  assert.equal(monday('2026-12-27'), '2026-12-21')
  for (const frame of ['week', 'month'] as const) {
    const bars = group(data.daily, frame)
    near(bars.reduce((sum, item) => sum + item.volume, 0) / data.daily.reduce((sum, item) => sum + item.volume, 0), 1, 1e-9)
    assert.equal(bars.at(-1)!.close, data.daily.at(-1)!.close)
  }
})

test('the last session of a week or month is known on the same day, also before a holiday', () => {
  assert.equal(periodClosed('2026-12-24', 'week'), true) // Christmas on Friday
  assert.equal(periodClosed('2026-12-28', 'week'), false)
  assert.equal(periodClosed('2026-12-31', 'week'), true) // New Year on Friday
  assert.equal(periodClosed('2026-12-31', 'month'), true)
  assert.equal(periodClosed('2026-04-02', 'week'), true) // Good Friday
  // The rule must agree with the real sessions.
  let wrong = 0
  for (let i = find('2010-01-04'); i < data.daily.length - 1; i++) for (const frame of ['week', 'month'] as const) {
    const real = group([data.daily[i], data.daily[i + 1]], frame).length === 2
    if (real !== periodClosed(data.daily[i].time, frame)) wrong++
  }
  assert.ok(wrong === 0, `${wrong} days`)
})

test('the week and the month appear only when they are complete', () => {
  const parts = (date: string) => { const entry = writeEntry(book, find(date)); return [!!entry.week, !!entry.month] }
  assert.deepEqual(parts('2026-12-23'), [false, false])
  assert.deepEqual(parts('2026-12-24'), [true, false])
  assert.deepEqual(parts('2026-11-30'), [false, true])
})

test('an entry of a past day does not use later prices', () => {
  for (const date of ['2025-04-04', '2026-11-30']) {
    const past = openBook({ daily: data.daily.filter((item) => item.time <= date), vix: data.vix.filter((item) => item.time <= date) })
    assert.deepEqual(writeEntry(book, find(date)), writeEntry(past, find(date)))
  }
})

test('entries are short and complete', () => {
  for (let i = data.daily.length - 756; i < data.daily.length; i += 5) {
    const entry = writeEntry(book, i)
    for (const part of [entry.day, entry.week, entry.month]) if (part) {
      assert.doesNotMatch(JSON.stringify([part.text, part.signals]), /NaN|undefined|null|Infinity/, entry.date)
      assert.ok(part.text.split(/\s+/).length <= 85, `${entry.date}: ${part.text}`)
    }
  }
})

test('the crash of April 2025 reads as weak and the summer of 2025 as strong', () => {
  assert.equal(writeEntry(book, find('2025-04-04')).verdict, 'Down')
  assert.equal(writeEntry(book, find('2025-06-27')).verdict, 'Up')
})

test('candle shapes', () => {
  assert.equal(candle(bar(10, 10.2, 7, 10.1)).name, 'hammer')
  assert.equal(candle(bar(10, 13, 9.9, 10.1)).name, 'shooting star')
  assert.equal(candle(bar(10, 12, 8, 10.1)).name, 'doji')
  assert.equal(candle(bar(10, 14, 10, 14)).name, 'full green candle')
  assert.equal(candle(bar(10, 10, 10, 10)).tone, 0)
})

test('signals of averages and unusual volume', () => {
  const titles = (date: string, closed = true) => indicatorSignals('day', data.daily, book.day.lines, find(date), closed).map((signal) => signal.title)
  assert.ok(titles('2026-12-15').includes('The 50 Average Crosses Below the 200 Average'))
  assert.ok(titles('2026-12-23').includes('Price Crosses Above the 50 Average'))
  assert.ok(titles('2025-04-07').includes('Unusual Volume on a Green Day'))
  assert.ok(!titles('2025-04-07', false).some((title) => title.startsWith('Unusual')))
})

test('signals of a level and of a trend line', () => {
  const flat = Array.from({ length: 40 }, () => bar(100, 101, 99, 100))
  const run = (last: Bar) => lineSignals('day', [...flat, last], 40, [{ price: 105, label: '3 turns' }]).filter((signal) => signal.kind === 'level').map((signal) => signal.title)
  assert.deepEqual(run(bar(100, 107, 100, 106)), ['Price Breaks Above Resistance'])
  assert.deepEqual(run(bar(100, 105, 100, 102)), ['Price Touches Resistance'])
  assert.deepEqual(run(bar(100, 102, 100, 101)), [])

  const falling = Array.from({ length: 60 }, (_, i) => { const middle = 200 - i + 6 * Math.sin((i / 10) * Math.PI); return bar(middle, middle + 1, middle - 1, middle) })
  const line = trendLine(falling, 'day', 'resistance')!
  assert.ok(line.end < line.start && line.touches >= 2)
  const next = lineAt(line, 60)
  const broken = lineSignals('day', [...falling, bar(next, next + 12, next, next + 10)], 60, [])
  assert.ok(broken.some((signal) => signal.title === 'Price Breaks the Upper Trend Line' && signal.up))
})

test('levels and files', () => {
  assert.ok(findLevels(data.daily.slice(0, find('2026-12-28') + 1)).some((level) => Math.abs(level.price - 636) < 5))
  assert.deepEqual(parseCsv(toCsv(data.daily.slice(-3))), data.daily.slice(-3))
  assert.equal(indicators(data.daily.slice(-300)).closes.length, 300)
})

test('the Telegram message has the signals, and the month only when it ends', () => {
  const november = messageOf(writeEntry(book, find('2026-11-30')))
  assert.match(november, /Monday, November 30, 2026\n🟢 \+1\.10%, closed at 658\.15/)
  assert.match(november, /Signal: MACD Crosses Above Zero/)
  assert.match(november, /Month: Mixed/)
  assert.doesNotMatch(messageOf(writeEntry(book, find('2026-12-23'))), /Week:|Month:/)
})
