import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CandlestickSeries, ColorType, createChart, HistogramSeries, LineSeries, LineStyle, type IChartApi, type LineWidth, type Time } from 'lightweight-charts'
import type { Series } from './engine/journal.ts'
import { cut, type Line } from './engine/indicators.ts'
import { lineAt, trendLine, type Level } from './engine/signals.ts'

// The colors of the user's TC2000 chart, sampled from a screenshot. They are not the page colors on purpose.
const UP = '#00ff00'
const DOWN = '#ff0000'
const MA50 = '#00e600'
const MA200 = '#dc0000'
const K = '#00a800'
const D = '#b00000'
const MACD = '#00f0f0'
const WHITE = '#ffffff'
const GRID = '#212121'
const EDGE = '#393939'
const VISIBLE = { month: 120, week: 104, day: 95 }
/** Heights of price, stochastic, MACD and volume. Close to the user's TC2000, with a taller stochastic and a shorter volume. */
const PANES = [480, 88, 96, 108]
const NAME = { month: 'Monthly', week: 'Weekly', day: 'Daily' }
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

/** The chart as it was at the candle `index`. Nothing after it is drawn. */
export function Chart({ series, index, levels }: { series: Series; index: number; levels: Level[] }) {
  const { frame } = series
  const bars = useMemo(() => series.bars.slice(0, index + 1), [series, index])
  const lines = useMemo(() => cut(series.lines, index + 1), [series, index])
  const box = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [tops, setTops] = useState<number[]>([])
  const [narrow, setNarrow] = useState(false)

  useEffect(() => {
    const element = box.current!
    const chart: IChartApi = createChart(element, {
      width: element.clientWidth,
      height: element.clientHeight,
      layout: { background: { type: ColorType.Solid, color: '#000000' }, textColor: WHITE, fontSize: element.clientWidth < 600 ? 14 : 16, panes: { separatorColor: EDGE, separatorHoverColor: EDGE, enableResize: false } },
      grid: { vertLines: { color: GRID }, horzLines: { color: GRID } },
      rightPriceScale: { borderColor: EDGE, minimumWidth: 74 },
      timeScale: { borderColor: EDGE, minBarSpacing: 0.05, rightOffset: 3, lockVisibleTimeRangeOnResize: true },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      crosshair: { vertLine: { color: '#6e7681' }, horzLine: { color: '#6e7681' } },
    })
    const time = (i: number) => bars[i].time as Time
    const candles = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, lastValueVisible: false, priceLineVisible: false })
    candles.setData(bars.map(({ open, high, low, close }, i) => ({ time: time(i), open, high, low, close })))
    const line = (values: Line, color: string, pane = 0, lineWidth: LineWidth = 2) => {
      const item = chart.addSeries(LineSeries, { color, lineWidth, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, pane)
      item.setData(values.flatMap((value, i) => (Number.isNaN(value) ? [] : [{ time: time(i), value }])))
      return item
    }
    line(lines.ma50, MA50)
    line(lines.ma200, MA200)

    const last = bars.length - 1
    for (const kind of ['resistance', 'support'] as const) {
      const trend = trendLine(bars, frame, kind)
      if (trend) chart.addSeries(LineSeries, { color: WHITE, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null })
        .setData([{ time: time(trend.from), value: trend.start }, { time: time(last), value: lineAt(trend, last) }])
    }
    const close = bars[last].close
    candles.createPriceLine({ price: close, color: WHITE, lineVisible: false, axisLabelVisible: true, axisLabelColor: WHITE, axisLabelTextColor: '#000000', title: '' })
    for (const level of [levels.findLast((item) => item.price <= close), levels.find((item) => item.price > close)]) {
      if (level) candles.createPriceLine({ price: level.price, color: WHITE, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, axisLabelColor: EDGE, axisLabelTextColor: WHITE, title: '' })
    }

    const limit = (item: ReturnType<typeof line>, price: number, color: string, label = false) => item.createPriceLine({ price, color, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: label, axisLabelColor: '#000000', axisLabelTextColor: color, title: '' })
    const stochastic = line(lines.k, K, 1)
    stochastic.applyOptions({ priceFormat: { type: 'custom', minMove: 0.01, formatter: (value: number) => (Math.abs(value - 50) === 30 ? value.toFixed(0) : '') }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) })
    line(lines.d, D, 1)
    limit(stochastic, 80, UP, true)
    limit(stochastic, 20, DOWN, true)
    const macd = line(lines.macd, MACD, 2)
    line(lines.macdAverage, WHITE, 2, 1)
    limit(macd, 0, WHITE)
    chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }, 3).setData(bars.map((bar, i) => ({
      time: time(i), value: bar.volume, color: bar.close >= (bars[i - 1]?.close ?? bar.open) ? UP : DOWN,
    })))
    line(lines.volumeAverage, WHITE, 3, 1)

    // The label of a pane has its own row above the lines, as in TC2000.
    const share = (height: number) => {
      const total = Math.max(1, height - 28)
      const sizes = PANES.map((part) => (part / PANES.reduce((sum, item) => sum + item)) * total)
      const missing = Math.max(0, 74 - sizes[1])
      sizes[1] += missing
      sizes[0] -= missing
      chart.panes().forEach((pane, i) => {
        pane.setStretchFactor(sizes[i])
        pane.priceScale('right').applyOptions({ textColor: [UP, UP, MACD, DOWN][i], scaleMargins: { top: Math.min(0.55, 28 / sizes[i]), bottom: i === 3 ? 0 : 0.06 } })
      })
    }
    share(element.clientHeight)
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - Math.round(VISIBLE[frame] * Math.min(1, element.clientWidth / 480))), to: bars.length + 2 })
    const candleAt = (logical?: number) => (logical != null && logical >= 0 && logical < bars.length ? logical : null)
    let numbers = true
    chart.subscribeCrosshairMove((event) => {
      setHover(candleAt(event.logical))
      // No numbers on the scale while the mouse is over the stochastic or the MACD.
      const next = event.paneIndex !== 1 && event.paneIndex !== 2
      if (next !== numbers) chart.applyOptions({ crosshair: { horzLine: { labelVisible: (numbers = next) } } })
    })
    // A click shows the stochastic and MACD numbers of that candle, and a second click hides them.
    chart.subscribeClick((event) => setPicked((old) => { const now = candleAt(event.logical); return now === old ? null : now }))
    let alive = true
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (!width || !height) return
      chart.applyOptions({ width, height })
      share(height)
      setNarrow(width < 600)
      requestAnimationFrame(() => {
        if (!alive) return
        let top = 0
        setTops(chart.panes().map((pane) => { const start = top; top += pane.getHeight() + 1; return start }))
      })
    })
    observer.observe(element)
    return () => { alive = false; observer.disconnect(); chart.remove() }
  }, [bars, lines, frame, levels])

  const inside = (index: number | null) => (index != null && index < bars.length ? index : null)
  const click = inside(picked)
  const at = inside(hover) ?? click ?? bars.length - 1
  const bar = bars[at]
  const show = (values: Line, index: number | null = at) => (index == null ? '' : Number.isNaN(values[index]) ? 'N/A' : values[index].toFixed(2))
  const pair = (first: string, a: string, color: string, second: string, b: string, other: string) => <><span style={{ color }}>{first} {a}</span> <span style={{ color: other }}>{second} {b}</span></>
  const average = narrow ? 'MA' : 'Moving Average'
  // Label text uses the full strength of the line color, because dark red and green are hard to read.
  const labels: ReactNode[] = [
    <>{at !== bars.length - 1 && `${bar.time} · ${bar.close.toFixed(2)} · `}{pair(`${average} 50`, show(lines.ma50), MA50, `${average} 200`, show(lines.ma200), DOWN)}</>,
    pair(narrow ? 'Stochastics %K' : 'Stochastics 12 %K 3', show(lines.k, click), MA50, narrow ? '%D' : '%D 5', show(lines.d, click), DOWN),
    pair(narrow ? 'MACD' : 'MACD Histogram 12 26 9', show(lines.macd, click), MACD, narrow ? 'EMA 9' : 'Exp Moving Average 9', show(lines.macdAverage, click), WHITE),
    pair('Volume', compact.format(bar.volume), DOWN, `${average} 50`, Number.isNaN(lines.volumeAverage[at]) ? 'N/A' : compact.format(lines.volumeAverage[at]), WHITE),
  ]
  return (
    <figure className="chart">
      <figcaption>{NAME[frame]}</figcaption>
      <div className="chart-frame">
        <div className="canvas" ref={box} role="img" aria-label={`${NAME[frame]} chart of QQQ`} />
        {tops.map((top, i) => <div className="pane-label" key={i} style={{ top: top + 4 }}><span>{labels[i]}</span></div>)}
      </div>
    </figure>
  )
}
