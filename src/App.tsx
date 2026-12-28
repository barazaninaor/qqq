import { useEffect, useMemo, useState } from 'react'
import { analyze, price, type Check, type Data, type FrameAnalysis, type Verdict } from './engine/analysis.ts'
import { RECENT, type Level, type Signal } from './engine/signals.ts'
import { group, parseCsv, periodClosed, type Frame } from './engine/bars.ts'
import { AHEAD, trackRecord } from './engine/record.ts'
import { Chart } from './Chart.tsx'

const NAME: Record<Frame, string> = { month: 'Monthly', week: 'Weekly', day: 'Daily', hour: 'Hourly' }
const COLOR: Record<Verdict, string> = { Bullish: 'up', 'Leaning Up': 'up', Mixed: 'even', 'Leaning Down': 'down', Bearish: 'down' }
const ARROW = { up: '▲', down: '▼', flat: '●' }
const TONE = { up: 'Up', down: 'Down', flat: 'Neutral' }
const longDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
const percent = (value: number, digits = 2) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`
const side = (value: number) => (value > 0.2 ? 'Up' : value < -0.2 ? 'Down' : 'Mixed')

const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })

async function load(): Promise<Data> {
  const read = async (name: string) => {
    // The hourly part of the address makes the browser ask again after a new session.
    const response = await fetch(`${import.meta.env.BASE_URL}data/${name}.csv?${Math.floor(Date.now() / 3_600_000)}`)
    if (!response.ok) throw new Error(`The file ${name}.csv did not load (${response.status}).`)
    return parseCsv(await response.text())
  }
  const [daily, hourly, vix] = await Promise.all([read('daily'), read('hourly'), read('vix')])
  return { daily, hourly, vix }
}

function State({ verdict }: { verdict: Verdict }) {
  return <span className={`badge ${COLOR[verdict]}`}>{verdict}</span>
}

function Checks({ checks }: { checks: Check[] }) {
  return (
    <ul className="checks">
      {checks.map((check) => (
        <li key={check.id}><span className={`arrow ${check.tone}`} role="img" aria-label={TONE[check.tone]}>{ARROW[check.tone]}</span><div><strong>{check.title}</strong> {check.detail}</div></li>
      ))}
    </ul>
  )
}

const when = ({ time, frame }: Signal) => (frame === 'hour' ? time.slice(5).replace('T', ' ') : frame === 'week' ? `Week of ${time}` : frame === 'month' ? time.slice(0, 7) : time)

function Signals({ signals, chart = false }: { signals: (Signal & { fresh?: boolean })[]; chart?: boolean }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th scope="col">Signal</th>{chart && <th scope="col">Chart</th>}<th scope="col">When</th><th scope="col">What Happened</th></tr></thead>
        <tbody>{signals.map((signal) => (
          <tr key={`${signal.frame}${signal.time}${signal.text}`}>
            <th scope="row"><span className={`badge signal ${signal.up ? 'up' : 'down'}`}>{signal.up ? '▲ Signal Up' : '▼ Signal Down'}</span>{signal.fresh && <span className="tag">New</span>}</th>
            {chart && <td>{NAME[signal.frame]}</td>}<td className="nowrap">{when(signal)}</td><td>{signal.text}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

function FrameCard({ analysis, levels, note }: { analysis: FrameAnalysis; levels: Level[]; note?: string }) {
  const count = (tone: Check['tone']) => analysis.checks.filter((check) => check.tone === tone).length
  return (
    <section className="card anchor" id={analysis.frame}>
      <header className="frame-head"><h2>{NAME[analysis.frame]}</h2><State verdict={analysis.verdict} /><span className="muted">Trend: {side(analysis.trend)} · Momentum: {side(analysis.momentum)}</span></header>
      <Chart analysis={analysis} levels={levels} />
      <h3>Signals</h3>
      {analysis.signals.length ? <Signals signals={analysis.signals} /> : <p className="muted">No signals on the last {RECENT[analysis.frame]} candles.</p>}
      <h3>Analysis</h3>
      {analysis.story.map((text) => <p key={text}>{text}</p>)}
      {analysis.cautions.length > 0 && <><h3>Worth Noting</h3><ul className="plain">{analysis.cautions.map((text) => <li key={text}>{text}</li>)}</ul></>}
      <details><summary>All Checks: {count('up')} Up, {count('down')} Down, {count('flat')} Neutral</summary><Checks checks={analysis.checks} /></details>
      {note && <p className="muted">{note}</p>}
    </section>
  )
}

function WatchTable({ title, levels, close }: { title: string; levels: Level[]; close: number }) {
  return (
    <div>
      <h3>{title}</h3>
      {levels.length ? (
        <div className="table-wrap"><table><tbody>{levels.map((level) => <tr key={level.price}><th scope="row">{price(level.price)}</th><td>{level.label}</td><td className="number">{percent((level.price / close - 1) * 100, 1)}</td></tr>)}</tbody></table></div>
      ) : <p className="muted">No level on this side.</p>}
    </div>
  )
}

function Record({ data }: { data: Data }) {
  const [frame, setFrame] = useState<keyof typeof AHEAD>('week')
  const record = useMemo(() => {
    const bars = frame === 'day' ? data.daily : group(data.daily, frame)
    const open = frame !== 'day' && !periodClosed(data.daily.at(-1)!.time, frame)
    return trackRecord(open ? bars.slice(0, -1) : bars, frame)
  }, [data, frame])
  const share = (value: number) => `${Math.round(value * 100)}%`
  return (
    <section className="card anchor" id="record">
      <h2>Do These Signals Work</h2>
      <p>What QQQ did after each signal since 1999. Compare every row with the first one, which is every {frame}, with or without a signal. A signal helps only if it is clearly different from it.</p>
      <div className="chips">
        {(['month', 'week', 'day'] as const).map((item) => <button key={item} className={`chip ${item === frame ? 'on' : ''}`} aria-pressed={item === frame} onClick={() => setFrame(item)}>{NAME[item]}</button>)}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">Signal</th><th scope="col">Times</th><th scope="col">Higher After {record.ahead} {frame === 'day' ? 'Days' : frame === 'week' ? 'Weeks' : 'Months'}</th><th scope="col">Average Move</th></tr></thead>
          <tbody>
            <tr className="base"><th scope="row">Any {frame === 'day' ? 'Day' : frame === 'week' ? 'Week' : 'Month'}</th><td>{record.base.times}</td><td>{share(record.base.up)}</td><td>{percent(record.base.average * 100, 1)}</td></tr>
            {record.rows.filter((row) => row.times > 0).map((row) => (
              <tr key={row.signal} className={row.times < 20 ? 'few' : ''}>
                <th scope="row">{row.signal}{row.now && <span className="tag">Now</span>}</th><td>{row.times}</td><td>{share(row.up)}</td><td>{percent(row.average * 100, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">Gray rows happened fewer than 20 times, which is too few to trust. “Now” means the signal started on the last completed {frame}. Trend lines and support or resistance are not in the test. Dividends and trading costs are not included.</p>
    </section>
  )
}

function Report({ data }: { data: Data }) {
  const dates = useMemo(() => data.daily.map((bar) => bar.time), [data])
  // The 200-week average and the comparison need some history before the first date.
  const first = 1000
  const latest = dates.length - 1
  const read = () => {
    const wanted = window.location.hash.slice(1)
    const found = /^\d{4}-\d{2}-\d{2}$/.test(wanted) ? dates.findLastIndex((date) => date <= wanted) : latest
    return Math.max(first, found)
  }
  const [index, setIndex] = useState(read)
  useEffect(() => {
    const sync = () => setIndex(read())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  })
  const go = (next: number) => {
    const target = Math.min(latest, Math.max(first, next))
    setIndex(target)
    window.history.replaceState(null, '', target === latest ? window.location.pathname : `#${dates[target]}`)
  }
  const result = useMemo(() => analyze(data, dates[index]), [data, dates, index])
  const { month, week, day, hour } = result.frames
  const recent = [day, week, month].flatMap((item) => item!.signals.map((signal) => ({ ...signal, fresh: signal.index === item!.bars.length - 1 })))
  const age = (Date.now() - Date.parse(dates[latest])) / 86_400_000

  return (
    <>
      <div className="chips day-bar">
        <button className="chip" onClick={() => go(index - 1)} disabled={index <= first}>‹ Previous Day</button>
        <label><span className="hidden">Date of the Analysis</span><input type="date" value={result.date} min={dates[first]} max={dates[latest]} onChange={(event) => event.target.value && go(dates.findLastIndex((date) => date <= event.target.value))} /></label>
        <button className="chip" onClick={() => go(index + 1)} disabled={index >= latest}>Next Day ›</button>
        {index < latest && <button className="chip" onClick={() => go(latest)}>Latest</button>}
      </div>
      {age > 5 && <p className="caution center">The last data is from {dates[latest]}. The daily update may have stopped.</p>}

      <div className="page-title">
        <h1>QQQ {price(result.close)} <span className={result.change >= 0 ? 'up' : 'down'}>{percent(result.change)}</span></h1>
        <p>{longDate(result.date)}, after the close</p>
      </div>
      <section className={`verdict ${result.direction}`}>
        <h2>{result.headline}</h2>
        {result.summary.map((text) => <p key={text}>{text}</p>)}
        {result.vix && <p>{result.vix.text}</p>}
      </section>
      <div className="grid four">{[month, week, day, hour].map((item) => item && (
        <button key={item.frame} className="card stat" onClick={() => jump(item.frame)}>
          <span className="stat-name">{NAME[item.frame]}</span><strong className={COLOR[item.verdict]}>{item.verdict}</strong>
          <span className="stat-note">Trend: {side(item.trend)} · Momentum: {side(item.momentum)}</span>
        </button>
      ))}</div>
      <section className="card">
        <h2>Latest Signals</h2>
        {recent.length ? <Signals signals={recent} chart /> : <p className="muted">No signals in the last days, weeks and months.</p>}
        <p className="muted">The last 5 days, 2 weeks and 2 months. “New” is the current candle. A signal of an unfinished week or month can still disappear.</p>
      </section>
      <section className="card">
        <div className="columns">
          <WatchTable title="Next Prices Above" levels={result.watch.up} close={result.close} />
          <WatchTable title="Next Prices Below" levels={result.watch.down} close={result.close} />
        </div>
      </section>

      <div className="grid pair">
        <FrameCard analysis={week!} levels={result.levels} />
        <FrameCard analysis={day!} levels={result.levels} note={`The daily VWAP is the average price paid since ${result.anchor}.`} />
      </div>
      <div className="grid pair">
        <FrameCard analysis={month!} levels={result.levels} />
        {hour ? <FrameCard analysis={hour} levels={result.levels} note="The hourly VWAP starts again every session. Times are in New York." />
          : <section className="card"><h2>Hourly</h2><p className="muted">Hourly candles are kept only for about the last year.</p></section>}
      </div>
      <Record data={data} />
    </>
  )
}

export function App() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { load().then(setData).catch((problem: Error) => setError(problem.message)) }, [])
  const link = (id: string, label: string) => <button onClick={() => jump(id)}>{label}</button>
  return (
    <div className="shell">
      <header className="navbar">
        <a className="brand" href={import.meta.env.BASE_URL}><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" />QQQ Daily</a>
        <nav className="menu">{link('week', 'Weekly')}{link('day', 'Daily')}{link('month', 'Monthly')}{link('hour', 'Hourly')}{link('record', 'Track Record')}</nav>
      </header>
      <main>
        {data ? <Report data={data} /> : error ? <p className="center">{error} Reload the page to try again.</p>
          : <div className="spinner-container"><div className="spinner-ring" /><span>Loading the prices</span></div>}
      </main>
      <footer>
        <span><b>QQQ Daily</b> Prices from Yahoo Finance, updated after every US session{data && `. Last session: ${data.daily.at(-1)!.time}`}.</span>
        <span>Fixed rules describe the chart. This is not investment advice.</span>
      </footer>
    </div>
  )
}
