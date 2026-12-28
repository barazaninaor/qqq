// Downloads the QQQ and VIX candles into public/data. Only completed sessions are kept.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseCsv, toCsv, type Bar } from '../src/engine/bars.ts'
import { badDays, repair } from '../src/engine/clean.ts'

const HOURS_KEPT = 2000
const folder = new URL('../public/data/', import.meta.url)
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York', dateStyle: 'short', timeStyle: 'short' })
const newYork = (seconds: number) => clock.format(new Date(seconds * 1000)).replace(' ', 'T')

const now = newYork(Date.now() / 1000)
const sessionOpen = (date: string) => date === now.slice(0, 10) && now.slice(11) < '16:05'

async function download(symbol: string, query: string): Promise<Bar[]> {
  let problem: unknown
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const host = attempt % 2 ? 'query2' : 'query1'
      const response = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${query}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000),
      })
      if (!response.ok) throw new Error(`${symbol}: HTTP ${response.status}`)
      const result = (await response.json()).chart.result[0]
      const quote = result.indicators.quote[0]
      return (result.timestamp as number[]).flatMap((seconds, i) => {
        const [open, high, low, close] = [quote.open[i], quote.high[i], quote.low[i], quote.close[i]]
        if ([open, high, low, close].some((value) => !(value > 0))) return []
        return [{ time: newYork(seconds), open, high, low, close, volume: quote.volume[i] ?? 0 }]
      }).filter((bar) => !sessionOpen(bar.time.slice(0, 10)))
    } catch (error) {
      problem = error
      await new Promise((done) => setTimeout(done, 3000 * (attempt + 1)))
    }
  }
  throw problem
}

function save(name: string, bars: Bar[], minimum: number) {
  const file = new URL(name, folder)
  const old = existsSync(file) ? parseCsv(readFileSync(file, 'utf8')) : []
  const ordered = bars.every((bar, i) => !i || bar.time > bars[i - 1].time)
  // A partial answer must never replace good data.
  if (!ordered || bars.length < minimum || (old.length && bars.at(-1)!.time < old.at(-1)!.time)) throw new Error(`${name}: the downloaded data is not complete`)
  writeFileSync(file, toCsv(bars))
  console.log(`${name}: ${bars.length} candles, last ${bars.at(-1)!.time}`)
}

const dates = (bars: Bar[]) => bars.map((bar) => ({ ...bar, time: bar.time.slice(0, 10) }))
const all = `interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000)}`
const [daily, vix] = await Promise.all([download('QQQ', all).then(dates), download('^VIX', all).then(dates)])

// TC2000 starts its hours on the clock (9:30, 10:00, 11:00), and Yahoo at 9:30, 10:30.
// Half hours give the right candles for the last 60 sessions. Before them the Yahoo hours are used.
async function hourly(): Promise<Bar[]> {
  const [hours, halves] = await Promise.all([download('QQQ', 'interval=1h&range=730d'), download('QQQ', 'interval=30m&range=60d')])
  const recent: Bar[] = []
  for (const half of halves.filter((bar) => bar.volume > 0)) {
    const time = `${half.time.slice(0, 13)}:00`
    const last = recent.at(-1)
    if (last?.time === time) {
      last.high = Math.max(last.high, half.high)
      last.low = Math.min(last.low, half.low)
      last.close = half.close
      last.volume += half.volume
    } else recent.push({ ...half, time })
  }
  return [...hours.filter((bar) => bar.volume > 0 && bar.time.slice(0, 10) < recent[0].time.slice(0, 10)), ...recent].slice(-HOURS_KEPT)
}

let hours = await hourly()
for (let attempt = 0; attempt < 2 && badDays(hours, daily).length; attempt++) {
  console.log(`Impossible hourly volume on ${badDays(hours, daily).join(', ')}. Trying again.`)
  await new Promise((done) => setTimeout(done, 15_000))
  hours = await hourly()
}
const file = new URL('hourly.csv', folder)
hours = repair(hours, existsSync(file) ? parseCsv(readFileSync(file, 'utf8')) : [], daily)

save('daily.csv', daily, 6900)
save('vix.csv', vix.filter((bar) => bar.time >= '1999-01-01'), 6900)
save('hourly.csv', hours, 1000)
