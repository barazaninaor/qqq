// Downloads the QQQ and VIX candles into public/data. Only completed sessions are kept.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseCsv, toCsv, type Bar } from '../src/engine/bars.ts'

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

save('daily.csv', daily, 6900)
save('vix.csv', vix.filter((bar) => bar.time >= '1999-01-01'), 6900)
