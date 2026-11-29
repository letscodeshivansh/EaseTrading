"use client";

import { useEffect, useRef } from "react";
import {
  createChart,
  ColorType,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { FvgAnalysis, FvgZone, ZoneType } from "@/lib/types";

/**
 * FVG Analysis chart: candles with the active zones drawn as boxes that start where
 * the zone formed and run to the right edge.
 *
 *   green = bullish (possible support) · red = bearish (possible resistance)
 *   filled box = fair value gap · dashed box = inverse FVG · bar on the left = order block
 *   arrow + dotted line = the latest CISD
 *
 * Boxes are HTML on top of the chart, re-positioned every frame so they follow
 * scrolling and zooming.
 */

export type Layers = Record<ZoneType | "CISD", boolean>;

const IST_OFFSET = 19800;
const toTime = (ts: string) => (Math.floor(new Date(ts).getTime() / 1000) + IST_OFFSET) as UTCTimestamp;

export const COLOR = { BULLISH: "34,197,94", BEARISH: "239,68,68" } as const;

export function zoneStyle(z: Pick<FvgZone, "type" | "direction">, strong = false): React.CSSProperties {
  const c = COLOR[z.direction];
  if (z.type === "FVG") {
    return { background: `rgba(${c},${strong ? 0.28 : 0.16})`, borderTop: `1px solid rgba(${c},0.55)`, borderBottom: `1px solid rgba(${c},0.55)` };
  }
  if (z.type === "IFVG") {
    return { background: `rgba(${c},${strong ? 0.18 : 0.06})`, border: `1px dashed rgba(${c},0.85)` };
  }
  return { background: `rgba(${c},${strong ? 0.24 : 0.11})`, borderLeft: `3px solid rgba(${c},0.95)` };
}

const SHORT: Record<ZoneType, string> = { FVG: "FVG", IFVG: "Inverse FVG", OB: "Order block" };

export default function FvgChart({ data, layers, highlight }: {
  data: FvgAnalysis;
  layers: Layers;
  highlight: string | null;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const cisdLineRef = useRef<IPriceLine | null>(null);
  const zoneEls = useRef<Map<string, HTMLDivElement>>(new Map());
  const startIdx = useRef<Map<string, number>>(new Map());
  const visibleRef = useRef<FvgZone[]>([]);
  const highlightRef = useRef<string | null>(null);
  highlightRef.current = highlight;

  const visible = data.zones.filter((z) => layers[z.type]);
  visibleRef.current = visible;

  // ---- Build once per answer ----
  useEffect(() => {
    if (!boxRef.current) return;
    const intraday = data.timeframe !== "1d";
    const chart = createChart(boxRef.current, {
      layout: { background: { type: ColorType.Solid, color: "#000000" }, textColor: "#a3a3a3" },
      grid: { vertLines: { color: "#111111" }, horzLines: { color: "#111111" } },
      timeScale: { borderColor: "#1f1f1f", timeVisible: intraday, secondsVisible: false, rightOffset: 4 },
      rightPriceScale: { borderColor: "#1f1f1f", scaleMargins: { top: 0.08, bottom: 0.08 } },
      crosshair: { horzLine: { color: "#525252" }, vertLine: { color: "#525252" } },
      autoSize: true,
    });
    const series = chart.addCandlestickSeries({
      upColor: "#22C55E", downColor: "#EF4444", borderVisible: false,
      wickUpColor: "#22C55E", wickDownColor: "#EF4444", priceLineVisible: false,
      // Keep the drawn zones inside the price scale.
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const r = original();
        const zs = visibleRef.current;
        if (!r || zs.length === 0) return r;
        return { ...r, priceRange: {
          minValue: Math.min(r.priceRange.minValue, ...zs.map((z) => z.bottom)),
          maxValue: Math.max(r.priceRange.maxValue, ...zs.map((z) => z.top)),
        } };
      },
    });
    const times = data.candles.map((c) => toTime(c.ts));
    series.setData(data.candles.map((c, i) => ({ time: times[i], open: c.open, high: c.high, low: c.low, close: c.close })));

    // Where each zone starts, as a bar index (for the box's left edge).
    const idx = new Map<string, number>();
    for (const z of data.zones) {
      const t = toTime(z.startTs);
      const i = times.findIndex((x) => x >= t);
      idx.set(z.id, i < 0 ? times.length - 1 : i);
    }
    startIdx.current = idx;

    chartRef.current = chart;
    seriesRef.current = series;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, times.length - 120), to: times.length + 3 });

    let raf = 0;
    const tick = () => { place(); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      cisdLineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.snapshotAt, data.timeframe, data.symbol]);

  // ---- CISD marker + line, and a nudge to re-fit the price scale when layers change ----
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    if (cisdLineRef.current) { series.removePriceLine(cisdLineRef.current); cisdLineRef.current = null; }
    const c = data.cisd;
    if (layers.CISD && c) {
      const bull = c.direction === "BULLISH";
      series.setMarkers([{ time: toTime(c.ts), position: bull ? "belowBar" : "aboveBar",
        color: bull ? "#22C55E" : "#EF4444", shape: bull ? "arrowUp" : "arrowDown" }]);   // the price line already says "CISD"
      cisdLineRef.current = series.createPriceLine({ price: c.level, color: bull ? "#22C55E" : "#EF4444",
        lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "CISD" });
    } else {
      series.setMarkers([]);
    }
    chartRef.current?.priceScale("right").applyOptions({ autoScale: true });
  }, [data, layers]);

  /** Put every zone box where its prices and start bar are on screen right now. */
  function place() {
    const chart = chartRef.current, series = seriesRef.current, box = boxRef.current;
    if (!chart || !series || !box) return;
    const paneW = box.clientWidth - chart.priceScale("right").width();
    zoneEls.current.forEach((el, id) => {
      const z = visibleRef.current.find((v) => v.id === id);
      const i = startIdx.current.get(id);
      if (!z || i == null) { el.style.display = "none"; return; }
      const x = chart.timeScale().logicalToCoordinate(i as never);
      const y1 = series.priceToCoordinate(z.top), y2 = series.priceToCoordinate(z.bottom);
      if (x == null || y1 == null || y2 == null || x > paneW) { el.style.display = "none"; return; }
      const left = Math.max(0, x);
      el.style.display = "block";
      el.style.left = `${left}px`;
      el.style.width = `${Math.max(0, paneW - left)}px`;
      el.style.top = `${Math.min(y1, y2)}px`;
      el.style.height = `${Math.max(2, Math.abs(y2 - y1))}px`;
    });
    hideOverlappingLabels();
  }

  /**
   * Zones that start near each other would print their labels on top of one another.
   * Show a label only if it doesn't collide with one already shown (the highlighted
   * zone wins, then top to bottom). Every zone is still listed in the panel below.
   */
  function hideOverlappingLabels() {
    const shown: { x: number; y: number; w: number }[] = [];
    const items = [...zoneEls.current.entries()]
      .filter(([, el]) => el.style.display !== "none")
      .map(([id, el]) => ({ id, el, x: parseFloat(el.style.left), y: parseFloat(el.style.top) }))
      .sort((a, b) => (a.id === highlightRef.current ? -1 : b.id === highlightRef.current ? 1 : a.y - b.y));
    for (const it of items) {
      const label = it.el.firstElementChild as HTMLElement | null;
      if (!label) continue;
      const w = label.offsetWidth + 6;
      const clash = shown.some((s) => Math.abs(s.y - it.y) < 13 && it.x < s.x + s.w && s.x < it.x + w);
      label.style.visibility = clash ? "hidden" : "visible";
      if (!clash) shown.push({ x: it.x, y: it.y, w });
    }
  }

  return (
    <div className="relative h-[420px] overflow-hidden rounded-lg border border-slate-800 sm:h-[520px] lg:h-[600px]">
      <div ref={boxRef} className="absolute inset-0 z-0" />
      {visible.map((z) => {
        const c = COLOR[z.direction];
        const on = highlight === z.id;
        return (
          <div key={z.id}
            ref={(el) => { if (el) zoneEls.current.set(z.id, el); else zoneEls.current.delete(z.id); }}
            className="pointer-events-none absolute transition-[background-color]"
            style={{ display: "none", ...zoneStyle(z, on), ...(on ? { boxShadow: `0 0 0 1px rgba(${c},0.9)` } : {}) }}>
            <span className="absolute left-1.5 top-0.5 whitespace-nowrap text-[10px] font-medium leading-none"
              style={{ color: `rgb(${c})` }}>
              {SHORT[z.type]}
            </span>
          </div>
        );
      })}
    </div>
  );
}
