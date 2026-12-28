export interface Bar { time: string; open: number; high: number; low: number; close: number; volume: number }
export type Frame = 'month' | 'week' | 'day'

export function parseCsv(text: string): Bar[] {
  return text.trim().split(/\r?\n/).slice(1).map((line) => {
    const [time, ...numbers] = line.split(',')
    const [open, high, low, close, volume] = numbers.map(Number)
    return { time, open, high, low, close, volume }
  })
}

export function toCsv(bars: Bar[]): string {
  const rows = bars.map((bar) => [bar.time, ...[bar.open, bar.high, bar.low, bar.close].map((value) => value.toFixed(2)), Math.round(bar.volume)].join(','))
  return ['time,open,high,low,close,volume', ...rows].join('\n') + '\n'
}

const day = (date: string) => new Date(`${date}T00:00:00Z`)
const text = (date: Date) => date.toISOString().slice(0, 10)
function shift(date: string, days: number): string {
  const result = day(date)
  result.setUTCDate(result.getUTCDate() + days)
  return text(result)
}

export const monday = (date: string) => shift(date, -((day(date).getUTCDay() + 6) % 7))
export const periodOf = (date: string, frame: Frame) => (frame === 'day' ? date : frame === 'week' ? monday(date) : `${date.slice(0, 7)}-01`)

/** Weekly or monthly candles. The time of a candle is the first day of its period. */
export function group(daily: Bar[], frame: 'week' | 'month'): Bar[] {
  const result: Bar[] = []
  for (const bar of daily) {
    const time = periodOf(bar.time, frame)
    const last = result.at(-1)
    if (last?.time === time) {
      last.high = Math.max(last.high, bar.high)
      last.low = Math.min(last.low, bar.low)
      last.close = bar.close
      last.volume += bar.volume
    } else result.push({ ...bar, time })
  }
  return result
}

function goodFriday(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const total = h + l - 7 * m + 114
  return shift(`${year}-${String(Math.floor(total / 31)).padStart(2, '0')}-${String((total % 31) + 1).padStart(2, '0')}`, -2)
}

/** Only the holidays that can end a week or a month early. The other holidays fall on days that do not matter here. */
function closedDay(date: string): boolean {
  const weekday = day(date).getUTCDay()
  if (weekday % 6 === 0 || date === goodFriday(Number(date.slice(0, 4)))) return true
  if (weekday === 1 && date.endsWith('-05-31')) return true
  // The exchange closes on June 19 since 2022.
  const fixed = ['01-01', ...(date >= '2022' ? ['06-19'] : []), '07-04', '12-25']
  // A holiday on Sunday moves to Monday, and one on Saturday to Friday. New Year does not move back.
  return fixed.includes(date.slice(5)) || (weekday === 1 && fixed.includes(shift(date, -1).slice(5))) || (weekday === 5 && fixed.slice(1).includes(shift(date, 1).slice(5)))
}

/** True when this is the last session of its week or month. */
export function periodClosed(date: string, frame: 'week' | 'month'): boolean {
  let next = shift(date, 1)
  while (closedDay(next)) next = shift(next, 1)
  return periodOf(next, frame) !== periodOf(date, frame)
}
