export interface Bar { time: string; open: number; high: number; low: number; close: number; volume: number }
export type Frame = 'month' | 'week' | 'day' | 'hour'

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

export function monday(date: string): string {
  const day = new Date(`${date}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
  return day.toISOString().slice(0, 10)
}

const period = (date: string, frame: 'week' | 'month') => (frame === 'week' ? monday(date) : `${date.slice(0, 7)}-01`)

/** Weekly or monthly candles. The time of a candle is the first day of its period. */
export function group(daily: Bar[], frame: 'week' | 'month'): Bar[] {
  const result: Bar[] = []
  for (const bar of daily) {
    const time = period(bar.time, frame)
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

/** True when no more sessions are expected in the week or month of this date. */
export function periodClosed(date: string, frame: 'week' | 'month'): boolean {
  const next = new Date(`${date}T00:00:00Z`)
  do next.setUTCDate(next.getUTCDate() + 1); while (next.getUTCDay() % 6 === 0)
  return period(next.toISOString().slice(0, 10), frame) !== period(date, frame)
}
