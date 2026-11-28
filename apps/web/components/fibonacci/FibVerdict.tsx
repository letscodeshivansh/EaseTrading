"use client";

import InfoTip from "@/components/InfoTip";
import type { FibAnalysis } from "@/lib/types";

/**
 * The right-hand side of Fibonacci Analysis: the direction, the status, where price
 * sits in the Fibonacci levels, the trade plan, and the 6-point checklist.
 */

export const TIPS = {
  swing: "A clear move from a low to a high (or a high to a low). The Fibonacci lines are measured on this move.",
  retracement: "How much of the move price has given back. 50% means it has undone half of the rise (or fall).",
  golden: "The 50–61.8% area. Many traders wait here to join the original move, so it's the most-watched Fibonacci zone.",
  extension: "Levels beyond the end of the swing (127.2%, 161.8%), used as profit targets if the move continues.",
  confirmation: "A candle showing buyers (or sellers) stepping in at the level: an engulfing candle, a hammer, or a close back across the line. Never act just because price touched a line.",
  rr: "Reward : risk. 2× means the target is twice as far away as the stop. Below 1× the trade risks more than it can make.",
  higher: "The same stock on a bigger timeframe. Trades that go with the bigger trend work out more often.",
  stop: "The price where the idea is proven wrong. Exit there, so one bad trade stays small.",
} as const;

const DIRECTION_STYLE: Record<string, string> = {
  BULLISH: "border-up/40 bg-up/10 text-up",
  BEARISH: "border-down/40 bg-down/10 text-down",
  MIXED: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  NEUTRAL: "border-slate-600 bg-slate-800/60 text-slate-200",
};
const DIRECTION_WORD: Record<string, string> = {
  BULLISH: "▲ Bullish", BEARISH: "▼ Bearish", MIXED: "◆ Mixed", NEUTRAL: "■ No trade",
};
const STATUS_WORD: Record<string, string> = {
  WAIT_PULLBACK: "Waiting for a pullback",
  IN_ZONE: "In the zone: waiting for confirmation",
  CONFIRMED: "Setup confirmed",
  MOVED_AWAY: "Bounce already started",
  FAILED: "Setup failed",
};
const STEPS = ["WAIT_PULLBACK", "IN_ZONE", "CONFIRMED"] as const;

export default function FibVerdict({ data }: { data: FibAnalysis }) {
  const { verdict, plan, retracement: rt, impulse } = data;
  const up = impulse.direction === "UP";

  return (
    <div className="flex flex-col gap-4">
      {/* Direction + status */}
      <div className="space-y-2">
        <div className={`inline-flex rounded-lg border px-3 py-1.5 text-sm font-bold ${DIRECTION_STYLE[verdict.direction]}`}>
          {DIRECTION_WORD[verdict.direction]}
        </div>
        <h3 className="text-base font-semibold leading-snug text-slate-100">{verdict.headline}</h3>
        <p className="text-sm text-slate-400">{verdict.statusText}</p>
        <StatusSteps status={verdict.status} />
      </div>

      {/* Where price is */}
      <Section title="Where price is" tip={TIPS.retracement}>
        <RetraceMeter now={rt.now} deepest={rt.deepest} up={up} />
        <p className="mt-1.5 text-xs text-slate-400">
          Given back <b className="text-slate-200">{Math.max(0, rt.now * 100).toFixed(0)}%</b> of the move ·{" "}
          {rt.zoneText}. Deepest so far {(rt.deepest * 100).toFixed(0)}%.
        </p>
      </Section>

      {/* Plan */}
      <Section title={plan ? `Plan · ${plan.side === "BUY" ? "Buy" : "Sell"}` : "Plan"} tip={TIPS.stop}>
        {plan ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <Cell label={plan.entryType === "NOW" ? "Entry · now" : plan.entryType === "TRIGGER" ? "Entry · on trigger" : "Entry · planned zone"}
                value={inr(plan.entry)} />
              <Cell label="Stop-loss" value={inr(plan.stop)} tone="text-down"
                sub={plan.riskPct != null ? `risk ${plan.riskPct}%` : undefined} />
            </div>
            <div className="space-y-1">
              {plan.targets.map((t) => (
                <div key={t.label} className="flex items-center justify-between rounded border border-slate-800 px-2 py-1 text-xs">
                  <span className="text-slate-400">{t.label}</span>
                  <span className="tabular-nums">
                    <span className="font-semibold text-sky-300">{inr(t.price)}</span>
                    <span className={`ml-2 ${t.rr != null && t.rr >= 1 ? "text-slate-300" : "text-amber-300"}`}>
                      {t.rr != null ? `${t.rr}×` : "—"}
                    </span>
                  </span>
                </div>
              ))}
              <p className="text-[10px] text-slate-500">× = reward : risk <InfoTip text={TIPS.rr} align="left" /></p>
            </div>
            {plan.notes.map((n) => (
              <p key={n} className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">{n}</p>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-400">No trade right now. {verdict.statusText}</p>
        )}
      </Section>

      {/* Checklist */}
      <Section title={`Checklist · ${data.score.passed} of ${data.score.total}`}
        tip="Six checks that make a Fibonacci setup stronger. More ticks = a better setup, not a sure thing.">
        <ul className="space-y-1.5">
          {data.checklist.map((c) => (
            <li key={c.key} className="flex gap-2 text-xs">
              <span className={`mt-px w-3 shrink-0 text-center font-bold ${
                c.pass === true ? "text-up" : c.pass === false ? "text-down" : "text-slate-500"}`}>
                {c.pass === true ? "✓" : c.pass === false ? "✗" : "–"}
              </span>
              <span>
                <span className="text-slate-200">{c.label}</span>
                {c.key === "confirmation" && <InfoTip text={TIPS.confirmation} align="left" />}
                {c.key === "higherTimeframe" && <InfoTip text={TIPS.higher} align="left" />}
                <span className="block text-slate-500">{c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function StatusSteps({ status }: { status: string }) {
  if (status === "FAILED" || status === "MOVED_AWAY") {
    return <span className="inline-block rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">{STATUS_WORD[status]}</span>;
  }
  const at = STEPS.indexOf(status as (typeof STEPS)[number]);
  return (
    <ol className="flex items-center gap-1 text-[10px] uppercase tracking-wide">
      {["Pullback", "In zone", "Confirmed"].map((s, i) => (
        <li key={s} className="flex items-center gap-1">
          <span className={`rounded px-1.5 py-0.5 ${i < at ? "bg-slate-700 text-slate-300" : i === at ? "bg-brand text-black" : "bg-slate-900 text-slate-600"}`}>
            {s}
          </span>
          {i < 2 && <span className="text-slate-700">›</span>}
        </li>
      ))}
    </ol>
  );
}

/** A bar from 0% (swing end) to 100% (swing start) with the zones and a marker for price. */
function RetraceMeter({ now, deepest }: { now: number; deepest: number; up: boolean }) {
  const clamp = (v: number) => Math.min(100, Math.max(0, v * 100));
  return (
    <div>
      <div className="relative h-3 rounded bg-slate-800">
        <div className="absolute inset-y-0 rounded-sm bg-slate-600/50" style={{ left: "38.2%", width: "11.8%" }} />
        <div className="absolute inset-y-0 bg-amber-500/40" style={{ left: "50%", width: "11.8%" }} />
        <div className="absolute inset-y-0 bg-slate-600/50" style={{ left: "61.8%", width: "16.8%" }} />
        <div className="absolute inset-y-0 bg-down/30" style={{ left: "78.6%", right: 0 }} />
        <div className="absolute -top-0.5 h-4 w-px bg-slate-400" style={{ left: `${clamp(deepest)}%` }} title="Deepest pullback" />
        <div className="absolute -top-1 h-5 w-1 -translate-x-1/2 rounded bg-white" style={{ left: `${clamp(now)}%` }} title="Price now" />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
        <span>0% swing end</span><span>38.2</span><span className="text-amber-300">50–61.8</span><span>78.6</span><span>100% start</span>
      </div>
    </div>
  );
}

function Section({ title, tip, children }: { title: string; tip?: string; children: React.ReactNode }) {
  return (
    <section>
      <h4 className="mb-1.5 flex items-center text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        {title}{tip && <InfoTip text={tip} align="left" />}
      </h4>
      {children}
    </section>
  );
}

function Cell({ label, value, tone, sub }: { label: string; value: string; tone?: string; sub?: string }) {
  return (
    <div className="rounded border border-slate-800 px-2 py-1.5">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`tabular-nums font-semibold ${tone ?? "text-slate-100"}`}>{value}</div>
      {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
    </div>
  );
}

export function inr(v: number | null | undefined) {
  if (v == null) return "—";
  return `₹${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
