"use client";

import { useState } from "react";
import InfoTip from "@/components/InfoTip";
import type { FibAnalysis } from "@/lib/types";

/**
 * The right-hand side of Fibonacci Analysis, kept calm on purpose:
 * one headline, a three-step progress line, a simple meter, the plan as a short list,
 * and the checks (reasons hidden until asked for). Sections are separated by thin
 * lines, not boxes.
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

const DIRECTION: Record<string, { word: string; dot: string; text: string }> = {
  BULLISH: { word: "Bullish", dot: "bg-up", text: "text-up" },
  BEARISH: { word: "Bearish", dot: "bg-down", text: "text-down" },
  MIXED: { word: "Mixed · against the bigger trend", dot: "bg-amber-400", text: "text-amber-300" },
  NEUTRAL: { word: "No trade", dot: "bg-slate-500", text: "text-slate-300" },
};

const TITLE: Record<string, string> = {
  WAIT_PULLBACK: "Wait for a pullback",
  IN_ZONE: "In the zone · wait for confirmation",
  CONFIRMED: "Setup confirmed",
  MOVED_AWAY: "The bounce has already started",
  FAILED: "The setup failed",
};

const STEPS = ["Pullback", "In zone", "Confirmed"];
const STEP_AT: Record<string, number> = { WAIT_PULLBACK: 0, IN_ZONE: 1, CONFIRMED: 2 };

export default function FibVerdict({ data }: { data: FibAnalysis }) {
  const { verdict, plan, retracement: rt } = data;
  const dir = DIRECTION[verdict.direction] ?? DIRECTION.NEUTRAL;
  const step = STEP_AT[verdict.status];

  return (
    <div className="space-y-6">
      {/* Row 1: the verdict + where price is */}
      <div className="grid gap-6 lg:grid-cols-2">
      {/* Headline */}
      <div>
        <p className={`flex items-center gap-2 text-xs font-medium ${dir.text}`}>
          <span className={`h-2 w-2 rounded-full ${dir.dot}`} />
          {dir.word}
        </p>
        <h3 className="mt-1.5 text-lg font-semibold text-slate-100">{TITLE[verdict.status]}</h3>
        <p className="mt-1 text-sm leading-relaxed text-slate-400">{verdict.statusText}</p>
        {step != null && <Progress at={step} />}
      </div>

      {/* Where price is */}
      <div className="lg:border-l lg:border-slate-800/80 lg:pl-6">
        <Label tip={TIPS.retracement}>Where price is</Label>
        <Meter now={rt.now} />
        <p className="mt-2 text-sm text-slate-400">
          <span className="text-slate-200">{Math.max(0, Math.round(rt.now * 100))}%</span> of the move given back
          {rt.deepest - rt.now > 0.05 && <> (deepest {Math.round(rt.deepest * 100)}%)</>}.
        </p>
      </div>

      </div>

      {/* Row 2: the plan and the checks, side by side on wide screens */}
      <div className="grid gap-6 border-t border-slate-800/80 pt-5 md:grid-cols-2 md:gap-0 md:divide-x md:divide-slate-800/80">
      {/* Plan */}
      <div className="md:pr-6">
        <Label tip={TIPS.stop}>{plan ? `Plan · ${plan.side === "BUY" ? "buy" : "sell"}` : "Plan"}</Label>
        {plan ? (
          <dl className="space-y-3 text-sm">
            <Row label="Entry" value={inr(plan.entry)} note={entryNote(plan.entryType, plan.side)} />
            <Row label="Stop-loss" value={inr(plan.stop)}
              note={plan.riskPct != null ? `${plan.riskPct}% risk` : undefined} />
            <div className="flex items-start justify-between gap-4">
              <dt className="flex items-center text-slate-500">Targets<InfoTip text={TIPS.rr} align="left" /></dt>
              <dd className="space-y-1 text-right">
                {plan.targets.map((t) => (
                  <div key={t.label} className="tabular-nums">
                    <span className="text-slate-100">{inr(t.price)}</span>
                    <span className={`ml-2 inline-block w-10 text-xs ${t.rr != null && t.rr < 1 ? "text-amber-300" : "text-slate-500"}`}>
                      {t.rr != null ? `${t.rr.toFixed(1)}×` : ""}
                    </span>
                  </div>
                ))}
              </dd>
            </div>
            {plan.notes.map((n) => <p key={n} className="text-xs leading-relaxed text-amber-200/90">{n}</p>)}
          </dl>
        ) : (
          <p className="text-sm text-slate-400">No trade right now.</p>
        )}
      </div>

      {/* Checks */}
      <Checks data={data} />
      </div>
    </div>
  );
}

function entryNote(type: string, side: string) {
  if (type === "NOW") return "at about the current price";
  if (type === "TRIGGER") return `only if price breaks the last candle's ${side === "BUY" ? "high" : "low"}`;
  return "if price pulls back to the golden zone";
}

/** Three dots on a line; the current step is white. */
function Progress({ at }: { at: number }) {
  return (
    <div className="mt-4 flex items-center gap-2 text-[11px]">
      {STEPS.map((s, i) => (
        <span key={s} className="flex items-center gap-2">
          <span className={`flex items-center gap-1.5 ${i === at ? "text-slate-100" : i < at ? "text-slate-400" : "text-slate-600"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${i === at ? "bg-white" : i < at ? "bg-slate-400" : "bg-slate-700"}`} />
            {s}
          </span>
          {i < STEPS.length - 1 && <span className="h-px w-5 bg-slate-800" />}
        </span>
      ))}
    </div>
  );
}

/** A thin bar from the swing end (0%) to the swing start (100%); only the golden zone is marked. */
function Meter({ now }: { now: number }) {
  const left = Math.min(100, Math.max(0, now * 100));
  return (
    <div className="mt-3">
      <div className="relative h-1.5 rounded-full bg-slate-800">
        <div className="absolute inset-y-0 rounded-full bg-amber-500/50" style={{ left: "50%", width: "11.8%" }} />
        <div className="absolute -top-[5px] h-4 w-1 -translate-x-1/2 rounded-full bg-white" style={{ left: `${left}%` }} />
      </div>
      <div className="relative mt-1.5 h-3 text-[10px] text-slate-600">
        <span className="absolute left-0">swing end</span>
        <span className="absolute -translate-x-1/2 text-amber-300/80" style={{ left: "55.9%" }}>golden zone</span>
        <span className="absolute right-0">swing start</span>
      </div>
    </div>
  );
}

function Checks({ data }: { data: FibAnalysis }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="md:pl-6">
      <div className="flex items-center justify-between">
        <Label tip="Six things that make a Fibonacci setup stronger. More ticks = a better setup, not a sure thing.">
          Checks · {data.score.passed} of {data.score.total}
        </Label>
        <button onClick={() => setOpen(!open)} className="mb-3 text-xs text-slate-500 hover:text-slate-300">
          {open ? "Hide why" : "Show why"}
        </button>
      </div>
      <ul className="space-y-2 text-sm">
        {data.checklist.map((c) => (
          <li key={c.key} className="flex gap-2.5">
            <span className={`mt-[3px] w-3 shrink-0 text-center text-xs ${c.pass === true ? "text-up" : "text-slate-600"}`}>
              {c.pass === true ? "✓" : "○"}
            </span>
            <span>
              <span className={c.pass === true ? "text-slate-200" : "text-slate-500"}>{c.label}</span>
              {open && <span className="block text-xs text-slate-500">{c.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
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

function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right">
        <div className="tabular-nums text-slate-100">{value}</div>
        {note && <div className="text-xs text-slate-500">{note}</div>}
      </dd>
    </div>
  );
}

export function inr(v: number | null | undefined) {
  if (v == null) return "—";
  return `₹${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
