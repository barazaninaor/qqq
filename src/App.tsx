import { useEffect, useMemo, useState } from 'react'
import { openBook, sideOf, writeEntry, type Book, type Data, type Entry, type Part, type Verdict } from './engine/journal.ts'
import { parseCsv } from './engine/bars.ts'
import { Calendar } from './Calendar.tsx'
import { Chart } from './Chart.tsx'

/** The 200-day average and the weekly averages need some history first. */
const FIRST = 1000
const DAYS_SHOWN = 8
const percent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`
const dayName = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const tone = (value: number) => (value > 0 ? 'up' : value < 0 ? 'down' : 'muted')

async function load(): Promise<Data> {
  const read = async (name: string) => {
    // The hourly part of the address makes the browser ask again after a new session.
    const response = await fetch(`${import.meta.env.BASE_URL}data/${name}.csv?${Math.floor(Date.now() / 3_600_000)}`)
    if (!response.ok) throw new Error(`The file ${name}.csv did not load (${response.status}).`)
    return parseCsv(await response.text())
  }
  const [daily, vix] = await Promise.all([read('daily'), read('vix')])
  return { daily, vix }
}

const Badge = ({ verdict }: { verdict: Verdict }) => <span className={`badge ${tone(sideOf(verdict))}`}>{verdict}</span>

function Text({ part, name }: { part: Part; name?: string }) {
  return (
    <div className="text">
      {name && <h3>{name} <Badge verdict={part.verdict} /></h3>}
      <p>{part.text}</p>
      {part.signals.length > 0 && <p className="signals">{part.signals.map((signal) => <span key={signal.title + signal.text} className={signal.up ? 'up' : 'down'} title={signal.text}><b>{signal.up ? '▲' : '▼'} Signal:</b> {signal.title}</span>)}</p>}
    </div>
  )
}

const Head = ({ entry, title = false }: { entry: Entry; title?: boolean }) => (
  <>
    <span className="date">{dayName(entry.date)}{title && <small>{entry.title}</small>}</span>
    {entry.week && <span className="mark">Week</span>}{entry.month && <span className="mark">Month</span>}
    <span className={`change ${tone(entry.change)}`}>{percent(entry.change)}</span>
    <Badge verdict={entry.verdict} />
  </>
)

function Day({ book, entry, open, toggle }: { book: Book; entry: Entry; open: boolean; toggle: () => void }) {
  const parts = [[entry.day, book.day, 'Day'], [entry.week, book.week, 'Week'], [entry.month, book.month, 'Month']] as const
  const shown = parts.filter(([part]) => part)
  return (
    <article className={`card day ${open ? 'open' : ''}`} id={entry.date}>
      <h2><button className="day-head" aria-expanded={open} onClick={toggle}><Head entry={entry} title /></button></h2>
      {open && (
        <div className="day-body">
          {shown.map(([part, , name]) => <Text key={name} part={part!} name={shown.length > 1 ? name : undefined} />)}
          <div className={`charts count-${shown.length}`}>{shown.map(([part, series, name]) => <Chart key={name} series={series} index={part!.index} levels={part!.levels} />)}</div>
        </div>
      )}
    </article>
  )
}

function Journal({ data }: { data: Data }) {
  const book = useMemo(() => openBook(data), [data])
  const last = data.daily.length - 1
  const dates = useMemo(() => data.daily.slice(FIRST).map((bar) => bar.time), [data])
  const today = useMemo(() => writeEntry(book, last), [book, last])
  const [chosen, setChosen] = useState<string | null>(() => (dates.includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : null))
  const [jump, setJump] = useState(chosen)

  const days = useMemo(() => {
    const recent = Array.from({ length: DAYS_SHOWN }, (_, i) => last - 1 - i)
    const extra = chosen ? data.daily.findIndex((bar) => bar.time === chosen) : last
    return (extra === last || recent.includes(extra) ? recent : [extra, ...recent]).map((index) => writeEntry(book, index))
  }, [book, data, last, chosen])

  const open = (date: string | null) => {
    setChosen(date)
    window.history.replaceState(null, '', date && date !== today.date ? `#${date}` : window.location.pathname)
  }
  useEffect(() => { if (jump) document.getElementById(jump)?.scrollIntoView({ block: 'start' }); setJump(null) }, [jump])
  const late = (Date.now() - Date.parse(today.date)) / 86_400_000 > 5
  const levels = today.day.levels

  return (
    <>
      <div className="charts count-3">
        <Chart series={book.day} index={last} levels={levels} />
        <Chart series={book.week} index={book.week.bars.length - 1} levels={levels} />
        <Chart series={book.month} index={book.month.bars.length - 1} levels={levels} />
      </div>
      <div className="journal">
        <div>
          <article className="card today" id={today.date}>
            <h1><Head entry={today} /></h1>
            <Text part={today.day} name={today.week || today.month ? 'Day' : undefined} />
            {today.week && <Text part={today.week} name="Week" />}
            {today.month && <Text part={today.month} name="Month" />}
            {late && <p className="muted">There is no newer session here. The daily update may have stopped.</p>}
          </article>
          {days.map((entry) => <Day key={entry.date} book={book} entry={entry} open={entry.date === chosen} toggle={() => open(entry.date === chosen ? null : entry.date)} />)}
        </div>
        <Calendar dates={dates} chosen={chosen ?? today.date} choose={(date) => { open(date); setJump(date) }} />
      </div>
    </>
  )
}

export function App() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { load().then(setData).catch((problem: Error) => setError(problem.message)) }, [])
  return (
    <div className="shell">
      <header className="navbar"><a className="brand" href={import.meta.env.BASE_URL}><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" />QQQ Daily</a></header>
      <main>
        {data ? <Journal data={data} /> : error ? <p className="center">{error} Reload the page to try again.</p>
          : <div className="spinner-container"><div className="spinner-ring" /><span>Loading the prices</span></div>}
      </main>
      <footer><span><b>QQQ Daily</b> Written by fixed rules after every US session.</span><span>Not investment advice.</span></footer>
    </div>
  )
}
