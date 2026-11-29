"use client";

import InfoTip from "@/components/InfoTip";
import { COLOR, zoneStyle } from "@/components/fvg/FvgChart";
import type { FvgAnalysis, FvgZone } from "@/lib/types";

/**
 * The right-hand side of FVG Analysis: where price is, a small "ladder" with the
 * nearest resistance above and support below, the latest CISD, recent pressure, and
 * how reliable these zones were in our test. Calm: dividers, no boxes, no buy/sell.
 */

export const FVG_TIPS = {
  fvg: "Fair value gap: a fast move that left an empty space between candle 1 and candle 3. Green (bullish) gaps are watched as support, red (bearish) as resistance.",
  ifvg: "Inverse FVG: a gap that failed (a candle closed right through it). Traders flip its meaning: a failed green gap becomes red resistance, and the other way round.",
  ob: "Order block: the last opposite-coloured candle before a strong move that broke the recent high or low. Traders expect price to react when it comes back.",
  cisd: "CISD (change in state of delivery): after a run of candles one way, a candle closes back past the open of that run. A quick sign the short-term direction flipped.",
  pressure: "Counts the fair value gaps made in the last 50 candles. More green gaps = buyers moved price fast more often; more red = sellers did.",
  reliability: "Measured on NSE data: when price came back to these zones, how often a trade reached 2× its risk, compared with random zones of the same size. You need 33% to break even.",
} as const;

const TONE: Record<string, { dot: string; text: string; word: string }> = {
  BULLISH: { dot: "bg-up", text: "text-up", word: "Inside a support zone" },
  BEARISH: { dot: "bg-down", text: "text-down", word: "Inside a resistance zone" },
  NEUTRAL: { dot: "bg-slate-500", text: "text-slate-400", word: "Between zones" },
};

export default function FvgSummary({ data, onHover }: { data: FvgAnalysis; onHover: (id: string | null) => void }) {
  const tone = TONE[data.headline.tone];
  const inside = data.zones.filter((z) => data.position.inside.includes(z.id));
  const { support, resistance } = data.position;

  return (
    <div className="space-y-6">
      {/* Row 1: what it means right now + the nearest zones */}
      <div className="grid gap-6 lg:grid-cols-2">
      {/* Headline */}
      <div>
        <p className={`flex items-center gap-2 text-xs font-medium ${tone.text}`}>
          <span className={`h-2 w-2 rounded-full ${tone.dot}`} />{tone.word}
        </p>
        <h3 className="mt-1.5 text-lg font-semibold text-slate-100">{data.headline.title}</h3>
        <p className="mt-1 text-sm leading-relaxed text-slate-400">{data.headline.text}</p>
      </div>

      {/* Ladder: resistance above, price, support below */}
      <div className="lg:border-l lg:border-slate-800/80 lg:pl-6">
        <Label>Nearest zones</Label>
        <div className="space-y-2">
          <LadderRow label="Above" zone={resistance} empty="No resistance zone above" onHover={onHover} />
          {inside.map((z) => <LadderRow key={z.id} label="Inside" zone={z} onHover={onHover} />)}
          <div className="flex items-center gap-2 py-0.5 text-xs">
            <span className="w-12 text-slate-500">Price</span>
            <span className="h-px flex-1 bg-slate-700" />
            <span className="tabular-nums text-slate-100">{inr(data.lastClose)}</span>
          </div>
          <LadderRow label="Below" zone={support} empty="No support zone below" onHover={onHover} />
        </div>
      </div>

      </div>

      {/* Row 2: CISD · pressure · reliability, side by side on wide screens */}
      <div className="grid gap-6 border-t border-slate-800/80 pt-5 md:grid-cols-3 md:gap-0 md:divide-x md:divide-slate-800/80">
      {/* CISD */}
      <div className="md:pr-6">
        <Label tip={FVG_TIPS.cisd}>Latest CISD</Label>
        {data.cisd ? (
          <div className="text-sm">
            <p className={data.cisd.direction === "BULLISH" ? "text-up" : "text-down"}>
              {data.cisd.direction === "BULLISH" ? "▲ Bullish" : "▼ Bearish"}
              <span className="ml-2 text-slate-400">
                {data.cisd.barsAgo === 0 ? "on the last candle" : `${data.cisd.barsAgo} candle${data.cisd.barsAgo === 1 ? "" : "s"} ago`}
              </span>
            </p>
            <p className="mt-1 text-slate-400">
              Closed {data.cisd.direction === "BULLISH" ? "above" : "below"} <span className="tabular-nums text-slate-200">{inr(data.cisd.level)}</span>
              {data.cisd.swept && <span className="text-slate-500"> · right after a liquidity sweep</span>}
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-400">None in the last 40 candles.</p>
        )}
        {data.cisdWatch && (
          <p className="mt-2 text-xs text-slate-500">
            Watching {inr(data.cisdWatch.level)}: a close {data.cisdWatch.direction === "BULLISH" ? "above" : "below"} it would be
            a {data.cisdWatch.direction === "BULLISH" ? "bullish" : "bearish"} CISD.
          </p>
        )}
      </div>

      {/* Pressure */}
      <div className="md:px-6">
        <Label tip={FVG_TIPS.pressure}>Recent pressure</Label>
        <PressureBar bull={data.pressure.bullish} bear={data.pressure.bearish} />
        <p className="mt-2 text-sm text-slate-400">{data.pressure.text}</p>
      </div>

      {/* Reliability */}
      <div className="md:pl-6">
        <Label tip={FVG_TIPS.reliability}>How reliable on this timeframe</Label>
        <p className="mb-3 text-sm text-slate-400">
          Price came back to gaps <span className="text-slate-200">{data.evidence.fillReal}%</span> of the time,
          and to random zones <span className="text-slate-200">{data.evidence.fillRandom}%</span>.
        </p>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wider text-slate-600">
              <th className="pb-1.5 font-medium">Zone</th>
              <th className="pb-1.5 text-right font-medium">Win rate</th>
              <th className="pb-1.5 text-right font-medium">Random</th>
              <th className="pb-1.5 text-right font-medium">After costs</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {data.evidence.rows.map((r) => (
              <tr key={r.key} className="text-slate-400">
                <td className="py-0.5 text-slate-300">{r.label}</td>
                <td className="py-0.5 text-right">{r.realWin.toFixed(1)}%</td>
                <td className="py-0.5 text-right text-slate-500">{r.randomWin.toFixed(1)}%</td>
                <td className={`py-0.5 text-right ${r.netR < 0 ? "text-amber-300/90" : "text-slate-300"}`}>
                  {r.netR > 0 ? "+" : ""}{r.netR.toFixed(2)}R
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-slate-600">Break-even win rate: {data.evidence.breakEvenWin}% (target 2× the risk).</p>
      </div>
      </div>
    </div>
  );
}

function LadderRow({ label, zone, empty, onHover }: {
  label: string; zone: FvgZone | null; empty?: string; onHover: (id: string | null) => void;
}) {
  if (!zone) {
    return (
      <div className="flex items-center gap-2 text-xs">
        <span className="w-12 text-slate-500">{label}</span>
        <span className="text-slate-600">{empty}</span>
      </div>
    );
  }
  return (
    <div className="flex cursor-default items-center gap-2 rounded px-0 py-0.5 text-xs hover:bg-slate-900"
      onMouseEnter={() => onHover(zone.id)} onMouseLeave={() => onHover(null)}>
      <span className="w-12 text-slate-500">{label}</span>
      <span className="h-3 w-4 shrink-0 rounded-[2px]" style={zoneStyle(zone, true)} />
      <span className="min-w-0 flex-1 truncate" style={{ color: `rgb(${COLOR[zone.direction]})` }}>
        {zoneName(zone)}
      </span>
      <span className="text-right tabular-nums">
        <span className="text-slate-200">{inr(zone.bottom)}–{inr(zone.top, true)}</span>
        {zone.side !== "INSIDE" && <span className="block text-[10px] text-slate-500">{zone.distancePct.toFixed(1)}% {zone.side === "ABOVE" ? "above" : "below"}</span>}
      </span>
    </div>
  );
}

function PressureBar({ bull, bear }: { bull: number; bear: number }) {
  const total = bull + bear;
  const pct = total ? (bull / total) * 100 : 50;
  return (
    <div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-800">
        {total > 0 && <>
          <div className="bg-up/70" style={{ width: `${pct}%` }} />
          <div className="bg-down/70" style={{ width: `${100 - pct}%` }} />
        </>}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px]">
        <span className="text-up/90">{bull} bullish gap{bull === 1 ? "" : "s"}</span>
        <span className="text-down/90">{bear} bearish gap{bear === 1 ? "" : "s"}</span>
      </div>
    </div>
  );
}

function Label({ children, tip }: { children: React.ReactNode; tip?: string }) {
  return (
    <h4 className="mb-3 flex items-center text-[11px] font-medium uppercase tracking-wider text-slate-500">
      {children}{tip && <InfoTip text={tip} align="left" />}
    </h4>
  );
}

/** "Bullish fair value gap", "Bearish inverse FVG", "Bullish order block". */
export function zoneName(z: Pick<FvgZone, "type" | "direction">) {
  const kind = { FVG: "fair value gap", IFVG: "inverse FVG", OB: "order block" }[z.type];
  return `${z.direction === "BULLISH" ? "Bullish" : "Bearish"} ${kind}`;
}

export function inr(v: number | null | undefined, bare = false) {
  if (v == null) return "—";
  const s = v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return bare ? s : `₹${s}`;
}
