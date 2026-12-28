import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CandlestickSeries, ColorType, createChart, HistogramSeries, LineSeries, LineStyle, type IChartApi, type LineWidth, type Time } from 'lightweight-charts'
import type { Series } from './engine/journal.ts'
import { cut, type Line } from './engine/indicators.ts'
import { lineAt, trendLine, UNUSUAL_VOLUME, type Level } from './engine/signals.ts'

// The page colors: blue and white lines, gray helpers, green and red candles.
const BLUE = '#58a6ff'
const WHITE = '#f7f8f8'
const GRAY = '#6e7681'
const UP = '#3fb950'
const DOWN = '#ff6a62'
const VISIBLE = { month: 120, week: 104, day: 110 }
const NAME = { month: 'Monthly', week: 'Weekly', day: 'Daily' }
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

/** The chart as it was at the candle `index`. Nothing after it is drawn. */
export function Chart({ series, index, levels }: { series: Series; index: number; levels: Level[] }) {
  const { frame } = series
  const bars = useMemo(() => series.bars.slice(0, index + 1), [series, index])
  const lines = useMemo(() => cut(series.lines, index + 1), [series, index])
  const box = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [tops, setTops] = useState<number[]>([])

  useEffect(() => {
    const element = box.current!
    const chart: IChartApi = createChart(element, {
      width: element.clientWidth,
      height: element.clientHeight,
      layout: { background: { type: ColorType.Solid, color: '#0d1117' }, textColor: '#94a3b8', fontSize: 11, panes: { separatorColor: '#30363d', separatorHoverColor: '#30363d', enableResize: false } },
      grid: { vertLines: { color: '#1a2029' }, horzLines: { color: '#1a2029' } },
      rightPriceScale: { borderColor: '#30363d', minimumWidth: 56 },
      timeScale: { borderColor: '#30363d', minBarSpacing: 0.05, rightOffset: 3 },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      crosshair: { vertLine: { color: '#6e7681' }, horzLine: { color: '#6e7681' } },
    })
    const time = (i: number) => bars[i].time as Time
    const candles = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN })
    candles.setData(bars.map(({ open, high, low, close }, i) => ({ time: time(i), open, high, low, close })))
    const line = (values: Line, color: string, pane = 0, lineWidth: LineWidth = 2) => {
      const item = chart.addSeries(LineSeries, { color, lineWidth, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, pane)
      item.setData(values.flatMap((value, i) => (Number.isNaN(value) ? [] : [{ time: time(i), value }])))
      return item
    }
    line(lines.ma50, BLUE)
    line(lines.ma200, WHITE)

    const last = bars.length - 1
    for (const kind of ['resistance', 'support'] as const) {
      const trend = trendLine(bars, frame, kind)
      if (trend) chart.addSeries(LineSeries, { color: GRAY, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null })
        .setData([{ time: time(trend.from), value: trend.start }, { time: time(last), value: lineAt(trend, last) }])
    }
    const close = bars[last].close
    for (const level of [levels.findLast((item) => item.price <= close), levels.find((item) => item.price > close)]) {
      if (level) candles.createPriceLine({ price: level.price, color: GRAY, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '' })
    }

    const limit = (item: ReturnType<typeof line>, price: number) => item.createPriceLine({ price, color: '#30363d', lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: false, title: '' })
    const stochastic = line(lines.k, BLUE, 1)
    stochastic.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) })
    line(lines.d, WHITE, 1, 1)
    limit(stochastic, 80)
    limit(stochastic, 20)
    const macd = line(lines.macd, BLUE, 2)
    line(lines.macdAverage, WHITE, 2, 1)
    limit(macd, 0)
    // An unusual volume is drawn in full color.
    chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }, 3).setData(bars.map((bar, i) => ({
      time: time(i), value: bar.volume, color: (bar.close >= (bars[i - 1]?.close ?? bar.open) ? UP : DOWN) + (bar.volume >= UNUSUAL_VOLUME * lines.volumeAverage[i] ? '' : '70'),
    })))
    line(lines.volumeAverage, WHITE, 3, 1)

    chart.panes().forEach((pane, i) => {
      pane.setStretchFactor(i ? 1 : 3.6)
      pane.priceScale('right').applyOptions({ scaleMargins: { top: i ? 0.32 : 0.12, bottom: i === 3 ? 0 : 0.06 } })
    })
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - Math.round(VISIBLE[frame] * Math.min(1, element.clientWidth / 480))), to: bars.length + 2 })
    chart.subscribeCrosshairMove((event) => setHover(event.logical != null && event.logical >= 0 && event.logical < bars.length ? event.logical : null))
    let alive = true
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (!width || !height) return
      chart.applyOptions({ width, height })
      requestAnimationFrame(() => {
        if (!alive) return
        let top = 0
        setTops(chart.panes().map((pane) => { const start = top; top += pane.getHeight() + 1; return start }))
      })
    })
    observer.observe(element)
    return () => { alive = false; observer.disconnect(); chart.remove() }
  }, [bars, lines, frame, levels])

  const at = hover != null && hover < bars.length ? hover : bars.length - 1
  const bar = bars[at]
  const show = (values: Line, digits = 2) => (Number.isNaN(values[at]) ? 'N/A' : values[at].toFixed(digits))
  const pair = (first: string, a: string, second: string, b: string) => <><span style={{ color: BLUE }}>{first} {a}</span> <span style={{ color: WHITE }}>{second} {b}</span></>
  const labels: ReactNode[] = [
    <>{hover != null && `${bar.time} · ${bar.close.toFixed(2)} · `}{pair('MA 50', show(lines.ma50), 'MA 200', show(lines.ma200))}</>,
    <>Stochastics {pair('%K', show(lines.k), '%D', show(lines.d))}</>,
    <>MACD Histogram {pair('', show(lines.macd), 'Average', show(lines.macdAverage))}</>,
    <>Volume {compact.format(bar.volume)} <span style={{ color: WHITE }}>MA 50 {Number.isNaN(lines.volumeAverage[at]) ? 'N/A' : compact.format(lines.volumeAverage[at])}</span></>,
  ]
  return (
    <figure className="chart">
      <figcaption>{NAME[frame]}</figcaption>
      <div className="chart-frame">
        <div className="canvas" ref={box} role="img" aria-label={`${NAME[frame]} chart of QQQ`} />
        {tops.map((top, i) => <div className="pane-label" key={i} style={{ top: top + 4 }}>{labels[i]}</div>)}
      </div>
    </figure>
  )
}
