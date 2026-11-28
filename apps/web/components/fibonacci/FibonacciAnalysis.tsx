"use client";

import { useEffect, useState } from "react";
import InfoTip from "@/components/InfoTip";
import FibSnapshotChart from "@/components/fibonacci/FibSnapshotChart";
import FibVerdict, { TIPS } from "@/components/fibonacci/FibVerdict";
import { fibonacciAnalysis } from "@/lib/api";
import type { FibAnalysis, FibAnchors, FibTimeframe } from "@/lib/types";

/**
 * Fibonacci Analysis panel for one stock.
 *
 *   1. Pick a timeframe (15 min / 30 min / 1 hour) and press Run.
 *   2. A frozen snapshot chart shows the swing, the Fibonacci lines and the plan.
 *   3. The verdict (direction, status, plan, checklist) sits beside it; the
 *      plain-English explanation below.
 *   4. Drag the swing handles (or move them to a candle): the server re-runs the
 *      analysis on the SAME snapshot with your swing.
 */

const TIMEFRAMES: { key: FibTimeframe; label: string }[] = [
  { key: "15m", label: "15 min" },
  { key: "30m", label: "30 min" },
  { key: "1h", label: "1 hour" },
];
const TF_WORD: Record<string, string> = { "15m": "15-minute", "30m": "30-minute", "1h": "1-hour" };

export default function FibonacciAnalysis({ token }: { token: string }) {
  const [tf, setTf] = useState<FibTimeframe>("1h");
  const [result, setResult] = useState<FibAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => { setResult(null); setError(null); setNotice(null); }, [token]);

  async function run(timeframe = tf) {
    setLoading(true); setError(null); setNotice(null);
    try {
      const r = await fibonacciAnalysis(token, timeframe);
      setResult(r);
      if (r.error) setError(r.error);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fibonacci Analysis failed");
    } finally {
      setLoading(false);
    }
  }

  /** Re-run on the same snapshot: with the user's swing, or (anchors = null) back to auto. */
  async function rerun(anchors: FibAnchors | null) {
    if (!result) return;
    setBusy(true); setNotice(null);
    try {
      const r = await fibonacciAnalysis(token, tf, { snapshotId: result.snapshotId, anchors });
      if (r.error) setNotice(r.error);          // keep the last good drawing
      else setResult(r);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Couldn't update the analysis");
    } finally {
      setBusy(false);
    }
  }

  function pickTf(next: FibTimeframe) {
    setTf(next);
    if (result) run(next);
  }

  const ok = result && !result.error && result.levels;

  return (
    <section className="min-w-0 rounded-lg border border-slate-800">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-3 py-2">
        <h2 className="flex items-center text-sm font-semibold text-slate-100">
          Fibonacci Analysis
          <InfoTip align="left" text="Finds the latest clear swing, draws the Fibonacci retracement levels on it, and tells you whether the pullback is a place to join the move, with a plan (entry, stop, targets)." />
        </h2>
        <div role="radiogroup" aria-label="Timeframe" className="flex rounded-md bg-slate-900 p-0.5">
          {TIMEFRAMES.map((t) => (
            <button key={t.key} role="radio" aria-checked={tf === t.key} onClick={() => pickTf(t.key)}
              disabled={loading}
              className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                tf === t.key ? "bg-brand text-black" : "text-slate-400 hover:text-slate-200"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <button onClick={() => run()} disabled={loading}
          className="ml-auto rounded bg-brand px-3 py-1.5 text-xs font-semibold text-black hover:bg-brand-dark disabled:opacity-50">
          {loading ? "Analysing…" : result ? "Run again" : "Run Fibonacci Analysis"}
        </button>
      </div>

      <div className="p-3">
        {!result && !loading && !error && <EmptyState />}
        {loading && !result && <p className="py-10 text-center text-sm text-slate-400">Loading {TF_WORD[tf]} candles and finding the swing…</p>}
        {error && <p className="rounded border border-down/40 bg-down/10 p-3 text-sm text-down">{error}</p>}

        {ok && (
          <div className={`space-y-4 ${loading ? "opacity-60" : ""}`}>
            {notice && <p className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">{notice}</p>}

            <div className="grid gap-4 lg:grid-cols-5">
              <div className="flex min-w-0 flex-col lg:col-span-3">
                <FibSnapshotChart data={result} anchors={{ start: result.impulse.start, end: result.impulse.end }}
                  onAnchorsChange={(a) => rerun(a)} onReset={() => rerun(null)} busy={busy} />
              </div>
              <div className="min-w-0 lg:col-span-2">
                <FibVerdict data={result} />
              </div>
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
              snapshot {istTime(result.snapshotAt)} IST · last candle {istTime(result.asOf)}
              {result.lastBarForming ? " (still forming, not used for confirmation)" : ""} ·
              swing {result.impulse.source === "user" ? "drawn by you" : "found automatically"}.
              Not investment advice.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function EmptyState() {
  const steps = [
    ["1", "Pick a timeframe", "15 min and 30 min for intraday, 1 hour for trades that last a few days."],
    ["2", "Run the analysis", "The app finds the latest clear swing and draws the Fibonacci levels on a frozen copy of the chart."],
    ["3", "Read the verdict", "Direction, whether it's time to act, and a plan with entry, stop and targets."],
    ["4", "Adjust if you like", "Drag the swing handles or move them to another candle; everything recalculates."],
  ];
  return (
    <div className="grid gap-2 py-2 sm:grid-cols-4">
      {steps.map(([n, title, text]) => (
        <div key={n} className="rounded-lg border border-slate-800 p-3">
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-200">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-slate-800 text-[10px]">{n}</span>{title}
          </div>
          <p className="text-xs leading-relaxed text-slate-400">{text}</p>
        </div>
      ))}
      <p className="text-[11px] text-slate-500 sm:col-span-4">
        New to this? Key ideas: swing <InfoTip text={TIPS.swing} align="left" /> · golden zone <InfoTip text={TIPS.golden} align="left" /> ·
        extension <InfoTip text={TIPS.extension} align="left" /> · confirmation <InfoTip text={TIPS.confirmation} align="left" />
      </p>
    </div>
  );
}

function istTime(ts: string) {
  return new Date(ts).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}
