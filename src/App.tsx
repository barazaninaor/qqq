import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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

/** The text of a day, and of the week and the month that end on it. Each text can have its own chart right below it. */
function Texts({ book, entry, charts = false }: { book: Book; entry: Entry; charts?: boolean }) {
  const parts = [entry.day, entry.week, entry.month].filter((part) => part !== null)
  return parts.map((part: Part) => (
    <section className="text" key={part.frame}>
      {parts.length > 1 && <h3>{{ day: 'Day', week: 'Week', month: 'Month' }[part.frame]} <Badge verdict={part.verdict} /></h3>}
      <p>{part.text}</p>
      {part.signals.length > 0 && <p className="signals">{part.signals.map((signal) => <span key={signal.title + signal.text} className={signal.up ? 'up' : 'down'} title={signal.text}><b>{signal.up ? '▲' : '▼'} Signal:</b> {signal.title}</span>)}</p>}
      {charts && <Chart series={book[part.frame]} index={part.index} levels={part.levels} />}
    </section>
  ))
}

const Head = ({ entry, title = false }: { entry: Entry; title?: boolean }) => (
  <>
    <span className="date">{dayName(entry.date)}{title && <small>{entry.title}</small>}</span>
    {entry.week && <span className="mark">Week</span>}{entry.month && <span className="mark">Month</span>}
    <span className={`change ${tone(entry.change)}`}>{percent(entry.change)}</span>
    <Badge verdict={entry.verdict} />
  </>
)

/** One day in a window over the page, so only one day is open at a time. */
function DayWindow({ book, entry, close }: { book: Book; entry: Entry; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  // The window must be open before the charts measure their size.
  useLayoutEffect(() => { if (!box.current!.open) box.current!.showModal() }, [])
  return (
    <dialog ref={box} aria-label={dayName(entry.date)} onCancel={(event) => { event.preventDefault(); close() }} onClick={(event) => { if (event.target === box.current) close() }}>
      <div className="window">
        <header><h2><Head entry={entry} /></h2><button className="close" onClick={close}>Close</button></header>
        <div className="window-body"><Texts book={book} entry={entry} charts /></div>
      </div>
    </dialog>
  )
}

const dateInAddress = () => window.location.hash.slice(1)

function Journal({ data }: { data: Data }) {
  const book = useMemo(() => openBook(data), [data])
  const last = data.daily.length - 1
  const dates = useMemo(() => data.daily.slice(FIRST).map((bar) => bar.time), [data])
  const [today, ...days] = useMemo(() => Array.from({ length: DAYS_SHOWN + 1 }, (_, i) => writeEntry(book, last - i)), [book, last])
  const [chosen, setChosen] = useState(dateInAddress)
  const opened = useMemo(() => (dates.includes(chosen) ? writeEntry(book, data.daily.findIndex((bar) => bar.time === chosen)) : null), [book, data, dates, chosen])

  // The open day is in the address, so the Back button closes it and a day can be bookmarked.
  useEffect(() => {
    const read = () => setChosen(dateInAddress())
    window.addEventListener('popstate', read)
    return () => window.removeEventListener('popstate', read)
  }, [])
  const open = (date: string) => { window.history.pushState({ opened: true }, '', `#${date}`); setChosen(date) }
  const close = () => {
    if (window.history.state?.opened) return window.history.back()
    window.history.replaceState(null, '', window.location.pathname)
    setChosen('')
  }
  const late = (Date.now() - Date.parse(today.date)) / 86_400_000 > 5
  const levels = today.day.levels

  return (
    <>
      <div className="charts">
        <Chart series={book.day} index={last} levels={levels} />
        <Chart series={book.week} index={book.week.bars.length - 1} levels={levels} />
        <Chart series={book.month} index={book.month.bars.length - 1} levels={levels} />
      </div>
      <div className="journal">
        <div className="days">
          <article className="card today">
            <h1><Head entry={today} /></h1>
            <Texts book={book} entry={today} />
            {late && <p>There is no newer session here. The daily update may have stopped.</p>}
            <button className="primary" onClick={() => open(today.date)}>Open with Chart</button>
          </article>
          {days.map((entry) => <h2 key={entry.date}><button className="card day" aria-haspopup="dialog" onClick={() => open(entry.date)}><Head entry={entry} title /></button></h2>)}
        </div>
        <Calendar dates={dates} chosen={opened?.date ?? today.date} choose={open} />
      </div>
      {opened && <DayWindow key={opened.date} book={book} entry={opened} close={close} />}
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
