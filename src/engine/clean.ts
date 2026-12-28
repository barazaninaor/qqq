import type { Bar } from './bars.ts'

/** The hours of a day can never trade more than the whole day. Yahoo rounds a little, so a small excess is allowed. */
const EXCESS = 1.15
const days = (bars: Bar[]) => Map.groupBy(bars, (bar) => bar.time.slice(0, 10))
const total = (bars: Bar[]) => bars.reduce((sum, bar) => sum + bar.volume, 0)

/** Days whose hours have an impossible volume. Yahoo sometimes answers with such days after the close. */
export function badDays(hours: Bar[], daily: Bar[]): string[] {
  const whole = new Map(daily.map((bar) => [bar.time, bar.volume]))
  return [...days(hours)].filter(([date, bars]) => whole.has(date) && total(bars) > whole.get(date)! * EXCESS).map(([date]) => date)
}

/** Keeps every day that was already saved well, unless its prices changed (after a split). A new bad day keeps its prices and gets the usual volume of each hour. */
export function repair(hours: Bar[], saved: Bar[], daily: Bar[]): Bar[] {
  const bad = new Set(badDays(hours, daily))
  const good = days(saved)
  for (const date of badDays(saved, daily)) good.delete(date)
  const clean = hours.filter((bar) => !bad.has(bar.time.slice(0, 10)))
  return [...days(hours)].flatMap(([date, bars]) => {
    const old = good.get(date)
    if (old && old.length >= bars.length && Math.abs(old.at(-1)!.close / bars.at(-1)!.close - 1) < 0.005) return old
    if (!bad.has(date)) return bars
    return bars.map((bar) => {
      const same = clean.filter((item) => item.time < bar.time && item.time.slice(11) === bar.time.slice(11)).slice(-20).map((item) => item.volume).sort((a, b) => a - b)
      return same.length ? { ...bar, volume: Math.min(bar.volume, same[same.length >> 1]) } : bar
    })
  })
}
