import { sideOf, type Entry } from './journal.ts'

const NAMES = { day: 'Day', week: 'Week', month: 'Month' }

/** The summary of a session as plain text, for Telegram. */
export function messageOf(entry: Entry): string {
  const date = new Date(`${entry.date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const parts = [entry.day, entry.week, entry.month].filter((part) => part !== null)
  return [
    `📅 QQQ, ${date}\n${entry.change < 0 ? '🔴' : '🟢'} ${entry.change > 0 ? '+' : ''}${entry.change.toFixed(2)}%, closed at ${entry.close.toFixed(2)}`,
    ...parts.map((part) => {
      const side = sideOf(part.verdict)
      const signals = part.signals.map((signal) => `${signal.up ? '🟢 ▲' : '🔴 ▼'} Signal: ${signal.title}`)
      return [`${side > 0 ? '🟢' : side < 0 ? '🔴' : '⚪'} ${NAMES[part.frame]}: ${part.verdict}`, part.text, ...signals].join('\n')
    }),
    'https://barazaninaor.github.io/qqq/',
  ].join('\n\n')
}
