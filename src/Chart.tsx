import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CandlestickSeries, ColorType, createChart, createSeriesMarkers, HistogramSeries, LineSeries, LineStyle,
  type IChartApi, type IPriceLine, type ISeriesApi, type LineWidth, type Time,
} from 'lightweight-charts'
import type { FrameAnalysis } from './engine/analysis.ts'
import { indicatorSignals, lineAt, type Kind, type Level } from './engine/signals.ts'
import type { Line } from './engine/indicators.ts'

const FAST = '#00d2ff'
const SLOW = '#fbb315'
const PURPLE = '#a78bfa'
/** Candles shown at the start. */
const VISIBLE = { month: 120, week: 104, day: 252, hour: 260 }
const TITLE = { month: 'Monthly Chart', week: 'Weekly Chart', day: 'Daily Chart', hour: 'Hourly Chart' }

// Hourly candles are drawn in New York time.
const toTime = (time: string) => (time.length > 10 ? Date.parse(`${time}:00Z`) / 1000 : time) as Time
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

export function Chart({ analysis, levels }: { analysis: FrameAnalysis; levels: Level[] }) {
  const { frame, bars, lines, closed, trendLines } = analysis
  const box = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const drawn = useRef<IPriceLine[]>([])
  const drawingRef = useRef(false)
  const [notes, setNotes] = useState(false)
  const [showLevels, setShowLevels] = useState(true)
  const [marks, setMarks] = useState(true)
  const [history, setHistory] = useState(false)
  const [drawing, setDrawing] = useState(false)
  const [count, setCount] = useState(0)
  const [hover, setHover] = useState<number | null>(null)
  const [tops, setTops] = useState<number[]>([])
  const times = useMemo(() => bars.map((bar) => toTime(bar.time)), [bars])
  const hasVwap = frame === 'day' || frame === 'hour'

  useEffect(() => {
    const element = box.current!
    const chart = createChart(element, {
      width: element.clientWidth,
      height: element.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#0d1117' }, textColor: '#94a3b8',
        panes: { separatorColor: '#30363d', separatorHoverColor: '#30363d', enableResize: false },
      },
      grid: { vertLines: { color: '#1a2029' }, horzLines: { color: '#1a2029' } },
      rightPriceScale: { borderColor: '#30363d', minimumWidth: 64 },
      timeScale: { borderColor: '#30363d', timeVisible: frame === 'hour', minBarSpacing: 0.05, rightOffset: 4 },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      crosshair: { vertLine: { color: '#00a3cc' }, horzLine: { color: '#00a3cc' } },
    })
    chartRef.current = chart
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: '#22c55e', downColor: '#ef4444', borderUpColor: '#22c55e', borderDownColor: '#ef4444', wickUpColor: '#22c55e', wickDownColor: '#ef4444',
    })
    seriesRef.current = candles
    candles.setData(bars.map(({ open, high, low, close }, i) => ({ time: times[i], open, high, low, close })))
    const points = (values: Line) => values.flatMap((value, i) => (Number.isNaN(value) ? [] : [{ time: times[i], value }]))
    const line = (values: Line, color: string, pane = 0, options: { lineWidth?: LineWidth; lineStyle?: LineStyle; priceScaleId?: string } = {}) => {
      const series = chart.addSeries(LineSeries, {
        color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...options,
      }, pane)
      series.setData(points(values))
      return series
    }
    const mark = (series: ISeriesApi<'Line'>, price: number) => series.createPriceLine({ price, color: '#4b5563', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' })
    line(lines.ma50, FAST)
    line(lines.ma200, SLOW)
    if (hasVwap) line(lines.vwap, PURPLE, 0, frame === 'hour' ? { lineWidth: 1 } : {})
    if (notes) {
      line(lines.ma10, '#f472b6', 0, { lineWidth: 1 })
      line(lines.ma20, '#e2e8f0', 0, { lineWidth: 1 })
      line(lines.bollinger.upper, '#64748b', 0, { lineWidth: 1, lineStyle: LineStyle.Dashed })
      line(lines.bollinger.lower, '#64748b', 0, { lineWidth: 1, lineStyle: LineStyle.Dashed })
    }
    chart.addSeries(HistogramSeries, { priceScaleId: 'volume', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false })
      .setData(bars.map((bar, i) => ({ time: times[i], value: bar.volume, color: bar.close >= bar.open ? 'rgba(34, 197, 94, .45)' : 'rgba(239, 68, 68, .45)' })))
    line(lines.volumeAverage, '#8b949e', 0, { priceScaleId: 'volume' })
    chart.priceScale('right').applyOptions({ scaleMargins: { top: 0.06, bottom: 0.22 } })
    chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })

    const stochastic = line(lines.stochastic.k, FAST, 1)
    stochastic.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) })
    line(lines.stochastic.d, SLOW, 1)
    mark(stochastic, 80)
    mark(stochastic, 20)
    const macd = line(lines.macd.histogram, FAST, 2)
    line(lines.macd.average, SLOW, 2)
    mark(macd, 0)
    if (notes) {
      const rsi = line(lines.rsi, FAST, 3)
      line(lines.rsiAverage, SLOW, 3)
      mark(rsi, 80)
      mark(rsi, 30)
    }
    if (showLevels) for (const trend of trendLines) {
      const last = bars.length - 1
      chart.addSeries(LineSeries, { color: '#ffffff', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null })
        .setData([{ time: times[trend.from], value: trend.start }, { time: times[last], value: lineAt(trend, last) }])
    }
    if (marks) {
      // Older signals would only cover the candles.
      const first = Math.max(1, bars.length - VISIBLE[frame])
      const signals = bars.slice(first).flatMap((_, i) => indicatorSignals(frame, bars, lines, first + i, closed || first + i < bars.length - 1))
      const mark = (series: ISeriesApi<'Line'> | ISeriesApi<'Candlestick'>, kinds: Kind[]) => createSeriesMarkers<Time>(series, signals.filter((signal) => kinds.includes(signal.kind)).map((signal) => ({
        time: times[signal.index], position: signal.up ? 'belowBar' as const : 'aboveBar' as const, shape: signal.up ? 'arrowUp' as const : 'arrowDown' as const,
        color: signal.up ? '#3fb950' : '#ff6a62', text: signal.short, size: signal.short ? 1 : 0.6,
      })), { autoScale: false })
      mark(candles, ['average', 'volume'])
      mark(stochastic, ['stochastic'])
      mark(macd, ['macd'])
    }
    chart.panes().forEach((pane, i) => { if (i) pane.priceScale('right').applyOptions({ scaleMargins: { top: 0.3, bottom: 0.08 } }) })
    chart.panes().forEach((pane, i) => pane.setStretchFactor(i ? 1 : 4))

    chart.subscribeCrosshairMove((event) => setHover(event.logical != null && event.logical >= 0 && event.logical < bars.length ? event.logical : null))
    chart.subscribeClick((event) => {
      if (!drawingRef.current || !event.point || event.paneIndex) return
      const price = candles.coordinateToPrice(event.point.y)
      if (price == null) return
      drawn.current.push(candles.createPriceLine({ price, color: '#ffffff', lineWidth: 2, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: '' }))
      setCount(drawn.current.length)
    })
    const place = () => {
      let top = 0
      setTops(chart.panes().map((pane) => { const start = top; top += pane.getHeight() + 1; return start }))
    }
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) { chart.applyOptions({ width, height }); requestAnimationFrame(() => chartRef.current === chart && place()) }
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      drawn.current = []
      setCount(0)
      setHover(null)
      chartRef.current = null
      seriesRef.current = null
      chart.remove()
    }
  }, [bars, lines, times, frame, notes, hasVwap, marks, showLevels, closed, trendLines])

  useEffect(() => {
    const scale = chartRef.current!.timeScale()
    if (history) scale.fitContent()
    else scale.setVisibleLogicalRange({ from: Math.max(0, bars.length - Math.round(VISIBLE[frame] * Math.min(1, Math.max(0.35, box.current!.clientWidth / 640)))), to: bars.length + 3 })
  }, [history, bars, frame, notes, marks, showLevels])

  useEffect(() => {
    const series = seriesRef.current!
    if (!showLevels) return
    const close = bars.at(-1)!.close
    const nearest = [levels.filter((level) => level.price <= close).slice(-2), levels.filter((level) => level.price > close).slice(0, 2)].flat()
    const made = nearest.map((level) => series.createPriceLine({
      price: level.price, color: level.price > close ? '#ef4444' : '#22c55e', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: '',
    }))
    // The chart may already be gone, together with its lines.
    return () => { if (seriesRef.current === series) made.forEach((item) => series.removePriceLine(item)) }
  }, [levels, showLevels, bars, lines, notes, marks])

  const at = hover ?? bars.length - 1
  const bar = bars[at] ?? bars.at(-1)!
  const show = (values: Line) => (Number.isNaN(values[at] ?? NaN) ? 'N/A' : values[at].toFixed(2))
  const here = useMemo(() => (marks && at > 0 ? indicatorSignals(frame, bars, lines, at, closed || at < bars.length - 1) : []), [marks, at, frame, bars, lines, closed])
  const labels = [
    <><b>O</b> {bar.open.toFixed(2)} <b>H</b> {bar.high.toFixed(2)} <b>L</b> {bar.low.toFixed(2)} <b>C</b> {bar.close.toFixed(2)} <b>Vol</b> {compact.format(bar.volume)}<br />
      <span style={{ color: FAST }}>MA 50 {show(lines.ma50)}</span> <span style={{ color: SLOW }}>MA 200 {show(lines.ma200)}</span>
      {hasVwap && <> <span style={{ color: PURPLE }}>VWAP {show(lines.vwap)}</span></>}
      {notes && <> <span style={{ color: '#f472b6' }}>MA 10 {show(lines.ma10)}</span> <span style={{ color: '#e2e8f0' }}>MA 20 {show(lines.ma20)}</span></>}
      {hover != null && here.map((signal) => <div key={signal.text} className={signal.up ? 'up' : 'down'}>Signal {signal.up ? 'Up' : 'Down'}: {signal.text}</div>)}</>,
    <>Stochastic 12, 3, 5 <span style={{ color: FAST }}>%K {show(lines.stochastic.k)}</span> <span style={{ color: SLOW }}>%D {show(lines.stochastic.d)}</span></>,
    <>MACD Histogram 12, 26, 9 <span style={{ color: FAST }}>{show(lines.macd.histogram)}</span> <span style={{ color: SLOW }}>Average {show(lines.macd.average)}</span></>,
    <>RSI 14 <span style={{ color: FAST }}>{show(lines.rsi)}</span> <span style={{ color: SLOW }}>Average {show(lines.rsiAverage)}</span></>,
  ]
  const toggle = (label: string, on: boolean, change: () => void) => <button className={`chip ${on ? 'on' : ''}`} type="button" aria-pressed={on} onClick={change}>{label}</button>

  return (
    <div className="chart-content">
      <div className="chips tools">
        {toggle('All History', history, () => setHistory(!history))}
        {toggle('Signals', marks, () => setMarks(!marks))}
        {toggle('Levels and Trend Lines', showLevels, () => setShowLevels(!showLevels))}
        {toggle('RSI, Bollinger, MA 10 and 20', notes, () => setNotes(!notes))}
        {toggle('Draw Line', drawing, () => { drawingRef.current = !drawing; setDrawing(!drawing) })}
        {count > 0 && <button className="chip" type="button" onClick={() => { drawn.current.forEach((item) => seriesRef.current?.removePriceLine(item)); drawn.current = []; setCount(0) }}>Clear Lines</button>}
      </div>
      <div className="chart-frame">
        <div className={`price-chart ${notes ? 'tall' : ''} ${drawing ? 'drawing' : ''}`} ref={box} role="img" aria-label={`${TITLE[frame]} of QQQ`} />
        {tops.map((top, i) => <div className="pane-label" key={i} style={{ top: top + 6 }}>{i === 0 && <strong>{bar.time.replace('T', ' ')} </strong>}{labels[i]}</div>)}
      </div>
    </div>
  )
}
