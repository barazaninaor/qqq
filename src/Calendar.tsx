import { useState } from 'react'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** A small month. Days without a session cannot be chosen. */
export function Calendar({ dates, chosen, choose }: { dates: string[]; chosen: string; choose: (date: string) => void }) {
  const [month, setMonth] = useState(chosen.slice(0, 7))
  const [first, last] = [dates[0].slice(0, 7), dates.at(-1)!.slice(0, 7)]
  const [year, number] = month.split('-').map(Number)
  const sessions = new Set(dates.filter((date) => date.startsWith(month)))
  const show = (y: number, m: number) => {
    const next = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 7)
    setMonth(next < first ? first : next > last ? last : next)
  }
  const blank = new Date(Date.UTC(year, number - 1, 1)).getUTCDay()
  const count = new Date(Date.UTC(year, number, 0)).getUTCDate()
  const years = Array.from({ length: Number(last.slice(0, 4)) - Number(first.slice(0, 4)) + 1 }, (_, i) => Number(last.slice(0, 4)) - i)
  return (
    <section className="card calendar" aria-label="Calendar">
      <div className="calendar-head">
        <button aria-label="Earlier Month" disabled={month <= first} onClick={() => show(year, number - 1)}>‹</button>
        <select aria-label="Month" value={number} onChange={(event) => show(year, Number(event.target.value))}>{MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</select>
        <select aria-label="Year" value={year} onChange={(event) => show(Number(event.target.value), number)}>{years.map((item) => <option key={item}>{item}</option>)}</select>
        <button aria-label="Later Month" disabled={month >= last} onClick={() => show(year, number + 1)}>›</button>
      </div>
      <div className="calendar-days">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((name, i) => <span key={i} aria-hidden="true">{name}</span>)}
        {Array.from({ length: blank }, (_, i) => <i key={i} />)}
        {Array.from({ length: count }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`
          return <button key={date} aria-label={date} aria-current={date === chosen ? 'date' : undefined} disabled={!sessions.has(date)} onClick={() => choose(date)}>{i + 1}</button>
        })}
      </div>
    </section>
  )
}
