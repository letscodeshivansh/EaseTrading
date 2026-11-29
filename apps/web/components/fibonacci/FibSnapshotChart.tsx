"use client";

import { useEffect, useRef, useState } from "react";
import {
  createChart,
  ColorType,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { FibAnalysis, FibAnchors } from "@/lib/types";

/**
 * The Fibonacci Analysis snapshot chart: the candles of the chosen timeframe, frozen
 * at the moment the analysis ran, with the swing, the Fibonacci levels, the golden
 * zone band, the extension targets and the plan's entry / stop drawn on it.
 *
 * The user can MOVE the lines:
 *   - drag the "Swing start" / "Swing end" handles up or down (price), or
 *   - "Move start / end to a candle", then click a candle (time + its high/low).
 * While dragging, the levels move instantly here; on release, onAnchorsChange()
 * asks the server to redo the whole analysis on the new swing.
 */

const IST_OFFSET = 19800; // the chart shows UTC; shift by +5:30 so the axis reads India time
export const toTime = (ts: string) => (Math.floor(new Date(ts).getTime() / 1000) + IST_OFFSET) as UTCTimestamp;

const RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const EXTENSIONS = [1.272, 1.618];
const COLORS = {
  swing: "#E5E5E5",
  level: "#737373",
  golden: "#F59E0B",
  stopZone: "#EF4444",
  target: "#38BDF8",
  entry: "#FFFFFF",
  zigzag: "#525252",
};

/** Same formulas as the Python engine: 0% at the swing end, 100% at the swing start. */
export function levelsFor(a: FibAnchors) {
  const move = a.end.price - a.start.price;
  return {
    up: move > 0,
    levels: RATIOS.map((r) => ({ ratio: r, price: a.end.price - r * move })),
    extensions: EXTENSIONS.map((x) => ({ ratio: x, price: a.start.price + x * move })),
  };
}

export type PickMode = null | "start" | "end";

export default function FibSnapshotChart({
  data, anchors, onAnchorsChange, onReset, busy,
}: {
  data: FibAnalysis;
  anchors: FibAnchors;
  onAnchorsChange: (a: FibAnchors) => void;
  onReset: () => void;
  busy: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const handleRefs = { start: useRef<HTMLDivElement>(null), end: useRef<HTMLDivElement>(null) };
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const impulseRef = useRef<ISeriesApi<"Line"> | null>(null);
  const linesRef = useRef<IPriceLine[]>([]);
  const liveRef = useRef<FibAnchors>(anchors);       // anchors as drawn right now (moves while dragging)
  const dragRef = useRef<"start" | "end" | null>(null);
  const pickRef = useRef<PickMode>(null);
  const rangeRef = useRef({ min: Infinity, max: -Infinity });
  const [pick, setPick] = useState<PickMode>(null);
  const [dragging, setDragging] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the "Adjust lines" menu on any click outside it.
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  pickRef.current = pick;

  // ---- Build the chart once per snapshot. ----
  useEffect(() => {
    if (!boxRef.current) return;
    const chart = createChart(boxRef.current, {
      layout: { background: { type: ColorType.Solid, color: "#000000" }, textColor: "#d4d4d4" },
      grid: { vertLines: { color: "#161616" }, horzLines: { color: "#161616" } },
      timeScale: { borderColor: "#2e2e2e", timeVisible: true, secondsVisible: false, rightOffset: 6 },
      rightPriceScale: { borderColor: "#2e2e2e", scaleMargins: { top: 0.08, bottom: 0.08 } },
      autoSize: true,
    });
    const series = chart.addCandlestickSeries({
      upColor: "#22C55E", downColor: "#EF4444", borderVisible: false,
      wickUpColor: "#22C55E", wickDownColor: "#EF4444",
      // Keep the swing and the first target on screen even when they're outside the candles.
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const r = original();
        if (!r || !isFinite(rangeRef.current.min)) return r;
        return { ...r, priceRange: {
          minValue: Math.min(r.priceRange.minValue, rangeRef.current.min),
          maxValue: Math.max(r.priceRange.maxValue, rangeRef.current.max),
        } };
      },
    });
    series.setData(data.candles.map((c) => ({
      time: toTime(c.ts), open: c.open, high: c.high, low: c.low, close: c.close,
    })));

    // The zigzag: every swing the engine found, joined by a thin line.
    const zig = chart.addLineSeries({
      color: COLORS.zigzag, lineWidth: 1, lastValueVisible: false, priceLineVisible: false,
      crosshairMarkerVisible: false,
    });
    zig.setData(uniqueSorted(data.swings.map((s) => ({ time: toTime(s.ts), value: s.price }))));

    // The swing being measured: a bold dashed line from start to end.
    impulseRef.current = chart.addLineSeries({
      color: COLORS.swing, lineWidth: 2, lineStyle: LineStyle.Dashed, lastValueVisible: false,
      priceLineVisible: false, crosshairMarkerVisible: false,
    });

    chartRef.current = chart;
    seriesRef.current = series;

    // Show the swing start (minus some context) up to the last candle.
    const startIdx = data.candles.findIndex((c) => c.ts >= data.impulse.start.ts);
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, startIdx - 30), to: data.candles.length + 4,
    });

    // "Move to a candle" mode: the next click on a candle sets that end of the swing.
    const onClick = (p: MouseEventParams<Time>) => {
      const which = pickRef.current;
      if (!which || p.time == null) return;
      const c = data.candles.find((k) => toTime(k.ts) === p.time);
      if (!c) return;
      const cur = liveRef.current;
      const up = cur.end.price > cur.start.price;
      const useLow = which === "start" ? up : !up;
      const next = { ...cur, [which]: { ts: c.ts, price: useLow ? c.low : c.high } };
      setPick(null);
      onAnchorsChange(next);
    };
    chart.subscribeClick(onClick);

    // Keep the golden-zone band and the drag handles glued to their prices.
    let raf = 0;
    const tick = () => { placeOverlay(); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      chart.unsubscribeClick(onClick);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      linesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.snapshotId]);

  // ---- Redraw the lines whenever the server answer (or the anchors) change. ----
  useEffect(() => {
    liveRef.current = anchors;
    draw(anchors, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, anchors]);

  /** Draw every line for these anchors. withPlan=false while dragging (the plan is stale). */
  function draw(a: FibAnchors, withPlan: boolean) {
    const series = seriesRef.current;
    if (!series) return;
    linesRef.current.forEach((l) => series.removePriceLine(l));
    linesRef.current = [];
    const { up, levels, extensions } = levelsFor(a);
    const add = (price: number, color: string, title: string, style: LineStyle, width: 1 | 2 = 1, axis = true) =>
      linesRef.current.push(series.createPriceLine({ price, color, lineWidth: width, lineStyle: style,
        axisLabelVisible: axis, title }));

    for (const l of levels) {
      // Swing start / end: no title (the drag handles already name them), price on the axis.
      if (l.ratio === 0 || l.ratio === 1) add(l.price, COLORS.swing, "", LineStyle.Solid, 2);
      else if (l.ratio === 0.5 || l.ratio === 0.618) add(l.price, COLORS.golden, pctLabel(l.ratio), LineStyle.Dashed);
      else if (l.ratio === 0.786) add(l.price, COLORS.stopZone, "78.6%", LineStyle.Dashed);
      else add(l.price, COLORS.level, pctLabel(l.ratio), LineStyle.Dotted, 1, false); // minor levels: no axis tag
    }
    extensions.forEach((x, i) => add(x.price, COLORS.target, `T${i + 2}`, LineStyle.Dotted));
    if (withPlan && data.plan) {
      add(data.plan.entry, COLORS.entry, data.plan.entryType === "ZONE" ? "Planned entry" : "Entry", LineStyle.LargeDashed);
      add(data.plan.stop, COLORS.stopZone, "Stop", LineStyle.Solid);
    }

    const all = [...levels.map((l) => l.price), extensions[0].price];
    rangeRef.current = { min: Math.min(...all), max: Math.max(...all) };

    impulseRef.current?.setData(uniqueSorted([
      { time: toTime(a.start.ts), value: a.start.price },
      { time: toTime(a.end.ts), value: a.end.price },
    ]));

    const markers: SeriesMarker<Time>[] = [
      { time: toTime(a.start.ts), position: up ? "belowBar" : "aboveBar", color: COLORS.swing, shape: "circle", text: "Start" },
      { time: toTime(a.end.ts), position: up ? "aboveBar" : "belowBar", color: COLORS.swing, shape: "circle", text: "End" },
    ];
    if (withPlan && data.confirmation && data.verdict.status === "CONFIRMED") {
      markers.push({ time: toTime(data.confirmation.ts), position: up ? "belowBar" : "aboveBar",
        color: up ? "#22C55E" : "#EF4444", shape: up ? "arrowUp" : "arrowDown", text: "Confirmation" });
    }
    series.setMarkers(markers.sort((m, n) => (m.time as number) - (n.time as number)));
  }

  /** Position the golden-zone band and the two drag handles (runs every frame). */
  function placeOverlay() {
    const series = seriesRef.current, chart = chartRef.current;
    if (!series || !chart) return;
    const a = liveRef.current;
    const { levels } = levelsFor(a);
    const g1 = series.priceToCoordinate(levels[3].price), g2 = series.priceToCoordinate(levels[4].price);
    const paneWidth = (boxRef.current?.clientWidth ?? 0) - chart.priceScale("right").width();
    const band = bandRef.current;
    if (band) {
      if (g1 == null || g2 == null) band.style.display = "none";
      else {
        band.style.display = "block";
        band.style.top = `${Math.min(g1, g2)}px`;
        band.style.height = `${Math.max(1, Math.abs(g2 - g1))}px`;
        band.style.width = `${Math.max(0, paneWidth)}px`;
      }
    }
    for (const which of ["start", "end"] as const) {
      const el = handleRefs[which].current;
      const y = series.priceToCoordinate(a[which].price);
      if (!el) continue;
      if (y == null) { el.style.display = "none"; continue; }
      el.style.display = "flex";
      el.style.top = `${y - 11}px`;
      const label = el.querySelector("[data-price]");
      if (label) label.textContent = inr(a[which].price);
    }
  }

  // ---- Dragging a handle ----
  function onPointerDown(which: "start" | "end", e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = which;
    setDragging(true);
    chartRef.current?.applyOptions({ handleScroll: false, handleScale: false });
    chartRef.current?.priceScale("right").applyOptions({ autoScale: false }); // hold the scale still
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const which = dragRef.current;
    const series = seriesRef.current, box = boxRef.current;
    if (!which || !series || !box) return;
    const price = series.coordinateToPrice(e.clientY - box.getBoundingClientRect().top);
    if (price == null) return;
    liveRef.current = { ...liveRef.current, [which]: { ...liveRef.current[which], price: Math.round(price * 100) / 100 } };
    draw(liveRef.current, false);
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    dragRef.current = null;
    setDragging(false);
    chartRef.current?.applyOptions({ handleScroll: true, handleScale: true });
    chartRef.current?.priceScale("right").applyOptions({ autoScale: true });
    const a = liveRef.current;
    if (a.start.price === a.end.price) { draw(anchors, true); return; }
    onAnchorsChange(a);
  }

  function saveImage() {
    const chart = chartRef.current;
    if (!chart) return;
    const link = document.createElement("a");
    link.href = chart.takeScreenshot().toDataURL("image/png");
    link.download = `${data.symbol}_fibonacci_${data.timeframe}.png`;
    link.click();
  }

  const up = liveRef.current.end.price > liveRef.current.start.price;
  const userLines = data.impulse.source === "user";

  return (
    <div className="flex flex-1 flex-col gap-2">
      {/* Toolbar: one quiet line */}
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span className="min-w-0 truncate">
          {userLines
            ? <>Your lines · <button onClick={onReset} disabled={busy}
                className="text-slate-300 hover:text-white disabled:opacity-50">reset to auto</button></>
            : "Lines found automatically · drag the handles to adjust"}
        </span>
        <div className="ml-auto flex shrink-0 items-center">
          <div ref={menuRef} className="relative">
            <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu}
              className="rounded px-2 py-1 text-slate-300 hover:bg-slate-800">
              Adjust lines <span className="text-slate-500">▾</span>
            </button>
            {menu && (
              <div role="menu" className="absolute right-0 top-8 z-20 w-56 rounded-lg border border-slate-800 bg-slate-900 py-1 shadow-card">
                <MenuItem onClick={() => { setPick("start"); setMenu(false); }}>Move swing start to a candle</MenuItem>
                <MenuItem onClick={() => { setPick("end"); setMenu(false); }}>Move swing end to a candle</MenuItem>
                <MenuItem disabled={!userLines || busy} onClick={() => { onReset(); setMenu(false); }}>Reset to auto</MenuItem>
              </div>
            )}
          </div>
          <button type="button" onClick={saveImage} className="rounded px-2 py-1 text-slate-300 hover:bg-slate-800">
            Save image
          </button>
        </div>
      </div>
      {pick && (
        <p className="flex items-center gap-2 border-l-2 border-amber-400/70 pl-2 text-xs text-slate-300">
          Click the candle for the swing {pick}. Its {(pick === "start") === up ? "low" : "high"} is used.
          <button className="text-slate-500 hover:text-slate-300" onClick={() => setPick(null)}>Cancel</button>
        </p>
      )}

      {/* Chart + overlay */}
      <div ref={wrapRef} className={`relative min-h-[380px] flex-1 overflow-hidden rounded-lg border border-slate-800 sm:min-h-[460px] ${pick ? "cursor-crosshair" : ""}`}>
        <div ref={boxRef} className="absolute inset-0 z-0" />
        <div ref={bandRef} className="pointer-events-none absolute left-0 bg-amber-500/10" style={{ display: "none" }} />
        {(["start", "end"] as const).map((which) => {
          const isHigh = (which === "end") === up;
          return (
            <div key={which} ref={handleRefs[which]}
              onPointerDown={(e) => onPointerDown(which, e)} onPointerMove={onPointerMove}
              onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
              title="Drag up or down to move this end of the swing"
              aria-label={`Swing ${which} (${isHigh ? "high" : "low"}), drag to move`}
              className="absolute left-2 z-10 hidden h-[22px] cursor-ns-resize touch-none select-none items-center gap-1.5 rounded-full border border-slate-600 bg-slate-900/90 px-2 text-[11px] text-slate-200 hover:border-slate-400">
              <span aria-hidden className="text-slate-500">⇕</span>
              {which === "start" ? "Start" : "End"} <span data-price className="tabular-nums">{inr(liveRef.current[which].price)}</span>
            </div>
          );
        })}
        {(busy || dragging) && (
          <div className="pointer-events-none absolute right-16 top-2 rounded bg-slate-900/90 px-2 py-0.5 text-[11px] text-slate-300">
            {dragging ? "Release to re-run the analysis" : "Updating…"}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <Legend color={COLORS.swing} label="Swing" solid />
        <Legend color={COLORS.golden} label="Golden zone" band />
        <Legend color={COLORS.target} label="Targets" />
        <Legend color={COLORS.stopZone} label="Stop" solid />
      </div>
    </div>
  );
}

function MenuItem({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} disabled={disabled}
      className="block w-full px-3 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:text-slate-600 disabled:hover:bg-transparent">
      {children}
    </button>
  );
}

function Legend({ color, label, solid, band }: { color: string; label: string; solid?: boolean; band?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {band
        ? <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: `${color}33`, border: `1px dashed ${color}` }} />
        : <span className="inline-block w-4" style={{ borderTop: `2px ${solid ? "solid" : "dashed"} ${color}` }} />}
      {label}
    </span>
  );
}

function pctLabel(r: number) {
  return `${(r * 100).toFixed(1).replace(/\.0$/, "")}%`;
}

function inr(v: number) {
  return `₹${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function uniqueSorted(points: { time: UTCTimestamp; value: number }[]) {
  const byTime = new Map<number, { time: UTCTimestamp; value: number }>();
  points.forEach((p) => byTime.set(p.time, p));
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}
