"use client";

import { useEffect, useState } from "react";
import InfoTip from "@/components/InfoTip";
import FvgChart, { COLOR, zoneStyle, type Layers } from "@/components/fvg/FvgChart";
import FvgSummary, { FVG_TIPS, inr, zoneName } from "@/components/fvg/FvgSummary";
import { fvgAnalysis } from "@/lib/api";
import type { FvgAnalysis as FvgResult, FvgTimeframe, ZoneType } from "@/lib/types";

/**
 * FVG Analysis panel for one stock: a map of fair value gaps, inverse FVGs, order
 * blocks and the latest CISD on the chosen timeframe. It shows where price moved fast
 * and where traders watch; it gives no buy/sell plan (see docs/FVG_RESEARCH.md).
 */

const TIMEFRAMES: { key: FvgTimeframe; label: string }[] = [
  { key: "15m", label: "15 min" },
  { key: "30m", label: "30 min" },
  { key: "1h", label: "1 hour" },
  { key: "1d", label: "Daily" },
];
const TF_WORD: Record<string, string> = { "15m": "15-minute", "30m": "30-minute", "1h": "1-hour", "1d": "daily" };

const LAYERS: { key: ZoneType | "CISD"; label: string; tip: string }[] = [
  { key: "FVG", label: "Fair value gaps", tip: FVG_TIPS.fvg },
  { key: "IFVG", label: "Inverse FVGs", tip: FVG_TIPS.ifvg },
  { key: "OB", label: "Order blocks", tip: FVG_TIPS.ob },
  { key: "CISD", label: "CISD", tip: FVG_TIPS.cisd },
];

export default function FvgAnalysis({ token }: { token: string }) {
  const [tf, setTf] = useState<FvgTimeframe>("1h");
  const [result, setResult] = useState<FvgResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [layers, setLayers] = useState<Layers>({ FVG: true, IFVG: true, OB: true, CISD: true });
  const [hover, setHover] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => { setResult(null); setError(null); }, [token]);

  async function run(timeframe = tf) {
    setLoading(true); setError(null);
    try {
      const r = await fvgAnalysis(token, timeframe);
      setResult(r);
      if (r.error) setError(r.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : "FVG Analysis failed");
    } finally {
      setLoading(false);
    }
  }

  function pickTf(next: FvgTimeframe) {
    setTf(next);
    if (result) run(next);
  }

  const ok = result && !result.error && result.zones;

  return (
    <section className="min-w-0 rounded-lg border border-slate-800">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-3 py-2">
        <h2 className="flex items-center text-sm font-semibold text-slate-100">
          FVG Analysis
          <InfoTip align="left" text="Marks the places where price moved fast (fair value gaps), gaps that failed and flipped (inverse FVGs), the candles before big moves (order blocks), and the latest quick change of direction (CISD). It's a map, not a buy/sell signal." />
        </h2>
        <div role="radiogroup" aria-label="Timeframe" className="flex rounded-md bg-slate-900 p-0.5">
          {TIMEFRAMES.map((t) => (
            <button key={t.key} role="radio" aria-checked={tf === t.key} onClick={() => pickTf(t.key)} disabled={loading}
              className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                tf === t.key ? "bg-brand text-black" : "text-slate-400 hover:text-slate-200"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <button onClick={() => run()} disabled={loading}
          className="ml-auto rounded bg-brand px-3 py-1.5 text-xs font-semibold text-black hover:bg-brand-dark disabled:opacity-50">
          {loading ? "Analysing…" : result ? "Run again" : "Run FVG Analysis"}
        </button>
      </div>

      <div className="p-3">
        {!result && !loading && !error && <EmptyState />}
        {loading && !result && <p className="py-10 text-center text-sm text-slate-400">Loading {TF_WORD[tf]} candles and finding the zones…</p>}
        {error && <p className="rounded border border-down/40 bg-down/10 p-3 text-sm text-down">{error}</p>}

        {ok && (
          <div className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
            <div className="grid gap-4 lg:grid-cols-5">
              {/* Chart column */}
              <div className="flex min-w-0 flex-col gap-2 lg:col-span-3">
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Layers">
                  <span className="mr-1 text-xs text-slate-500">Show</span>
                  {LAYERS.map((l) => (
                    <button key={l.key} type="button" aria-pressed={layers[l.key]}
                      onClick={() => setLayers({ ...layers, [l.key]: !layers[l.key] })}
                      className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
                        layers[l.key] ? "border-slate-700 text-slate-200" : "border-slate-800 text-slate-600 line-through"}`}>
                      <Swatch kind={l.key} dim={!layers[l.key]} />
                      {l.label}
                    </button>
                  ))}
                </div>
                <FvgChart data={result} layers={layers} highlight={hover} />
                <Legend />
              </div>

              {/* Summary column */}
              <div className="min-w-0 lg:col-span-2">
                <FvgSummary data={result} onHover={setHover} />
              </div>
            </div>

            {/* All zones on the chart */}
            <div className="border-t border-slate-800/80 pt-3">
              <button onClick={() => setShowAll(!showAll)} className="text-xs text-slate-400 hover:text-slate-200">
                {showAll ? "Hide" : "Show"} all zones on the chart ({result.zones.length}) {showAll ? "▴" : "▾"}
              </button>
              {showAll && <ZoneTable data={result} onHover={setHover} />}
            </div>

            {/* Plain-English explanation */}
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">What this means</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {result.explanation.map((e) => (
                  <div key={e.title} className="rounded-lg border border-slate-800 bg-slate-900/40 p-3">
                    <h4 className="mb-1 text-xs font-semibold text-slate-200">{e.title}</h4>
                    <p className="text-sm leading-relaxed text-slate-300">{e.text}</p>
                  </div>
                ))}
              </div>
            </div>

            <p className="rounded-lg border border-slate-800 p-3 text-xs leading-relaxed text-slate-400">
              <span className="font-semibold text-slate-300">ⓘ </span>{result.reliabilityNote}
            </p>

            <p className="text-[11px] text-slate-500">
              {result.methodName} {result.version} · {TF_WORD[result.timeframe]} candles from {result.source} ·
              last candle {istTime(result.asOf, result.timeframe)}
              {result.lastBarForming ? " (still forming, not used for zones)" : ""} ·
              active zones: {result.counts.activeFvg} FVG, {result.counts.activeIfvg} inverse, {result.counts.activeOb} order blocks
              (nearest {result.counts.shown} shown). Not investment advice.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

/** Small sample of how each layer is drawn: half green (bullish), half red (bearish). */
function Swatch({ kind, dim }: { kind: ZoneType | "CISD"; dim?: boolean }) {
  if (kind === "CISD") {
    return <span className={`text-[10px] leading-none ${dim ? "opacity-40" : ""}`}><span className="text-up">▲</span><span className="text-down">▼</span></span>;
  }
  return (
    <span className={`flex gap-px ${dim ? "opacity-40" : ""}`}>
      <span className="h-2.5 w-2 rounded-[1px]" style={zoneStyle({ type: kind, direction: "BULLISH" }, true)} />
      <span className="h-2.5 w-2 rounded-[1px]" style={zoneStyle({ type: kind, direction: "BEARISH" }, true)} />
    </span>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
      <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: `rgb(${COLOR.BULLISH})` }} />Bullish · possible support</span>
      <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: `rgb(${COLOR.BEARISH})` }} />Bearish · possible resistance</span>
      <span className="text-slate-600">Boxes start where the zone formed</span>
    </div>
  );
}

function ZoneTable({ data, onHover }: { data: FvgResult; onHover: (id: string | null) => void }) {
  const rows = [...data.zones].sort((a, b) => b.top - a.top);
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[520px] text-xs">
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-wider text-slate-600">
            <th className="py-1.5 font-medium">Zone</th>
            <th className="py-1.5 font-medium">Range</th>
            <th className="py-1.5 font-medium">From price</th>
            <th className="py-1.5 font-medium">Formed</th>
            <th className="py-1.5 font-medium">Status</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((z) => (
            <tr key={z.id} className="border-t border-slate-900 text-slate-400 hover:bg-slate-900/60"
              onMouseEnter={() => onHover(z.id)} onMouseLeave={() => onHover(null)}>
              <td className="py-1.5">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-4 rounded-[2px]" style={zoneStyle(z, true)} />
                  <span style={{ color: `rgb(${COLOR[z.direction]})` }}>
                    {zoneName(z)}
                  </span>
                </span>
              </td>
              <td className="py-1.5 text-slate-200">{inr(z.bottom)}–{inr(z.top, true)}</td>
              <td className="py-1.5">{z.side === "INSIDE" ? "Price is inside" : `${z.distancePct.toFixed(1)}% ${z.side === "ABOVE" ? "above" : "below"}`}</td>
              <td className="py-1.5">{istTime(z.createdTs, data.timeframe)}</td>
              <td className="py-1.5">{z.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EmptyState() {
  const items: [string, string, ZoneType | "CISD"][] = [
    ["Fair value gap", "A fast move left an empty space. Traders watch it as support (green) or resistance (red).", "FVG"],
    ["Inverse FVG", "A gap that price closed through. Its meaning flips: old support becomes resistance.", "IFVG"],
    ["Order block", "The last opposite candle before a strong move. Price often reacts when it returns.", "OB"],
    ["CISD", "A candle closes back past the start of the last run: a quick sign the direction flipped.", "CISD"],
  ];
  return (
    <div className="space-y-3 py-2">
      <p className="text-sm text-slate-400">
        Pick a timeframe and press <span className="text-slate-200">Run FVG Analysis</span>. The app marks these zones on the chart
        and tells you where the price sits between them.
      </p>
      <div className="grid gap-2 sm:grid-cols-4">
        {items.map(([title, text, kind]) => (
          <div key={title} className="rounded-lg border border-slate-800 p-3">
            <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-200"><Swatch kind={kind} />{title}</div>
            <p className="text-xs leading-relaxed text-slate-400">{text}</p>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">
        Green = bullish (possible support) · Red = bearish (possible resistance). A map of where traders look, not a buy or sell signal.
      </p>
    </div>
  );
}

function istTime(ts: string, tf: string) {
  return new Date(ts).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short",
    ...(tf === "1d" ? { year: "numeric" } : { hour: "2-digit", minute: "2-digit", hour12: false }),
  });
}
