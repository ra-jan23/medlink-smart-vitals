"use client";

import {
  CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer,
  Tooltip, XAxis, YAxis, Area, AreaChart,
} from "recharts";
import { clockTime } from "@/components/sv/shared";
import type { ThresholdsDTO } from "@/components/sv/types";

// ---------------------------------------------------------------------------
// Trend chart with personalised threshold bands:
//  rose band  = critical limits (outside = critical)
//  amber band = warning limits
// ---------------------------------------------------------------------------

export interface TrendPoint { t: number; v: number | null }

export function VitalTrend({
  data, unit, warnLow, warnHigh, critLow, critHigh, height = 180, color = "#0d9488",
}: {
  data: TrendPoint[]; unit: string;
  warnLow?: number | null; warnHigh?: number | null;
  critLow?: number | null; critHigh?: number | null;
  height?: number; color?: string;
}) {
  const values = data.map((d) => d.v).filter((v): v is number => v !== null && v !== undefined);
  let min = values.length ? Math.min(...values) : 0;
  let max = values.length ? Math.max(...values) : 1;
  for (const b of [warnLow, warnHigh, critLow, critHigh]) {
    if (typeof b === "number") { min = Math.min(min, b); max = Math.max(max, b); }
  }
  const pad = (max - min) * 0.15 || 1;
  min -= pad; max += pad;

  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 10, left: -14, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-border" />
        <XAxis
          dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]}
          tickFormatter={(t: number) => clockTime(t)}
          tick={{ fontSize: 10 }} stroke="currentColor" className="text-muted-foreground"
        />
        <YAxis
          dataKey="v"
          domain={[min, max]} tickFormatter={(v: number) => (Math.abs(v) >= 100 ? Math.round(v).toString() : v.toFixed(1))}
          tick={{ fontSize: 10 }} width={44}
          stroke="currentColor" className="text-muted-foreground"
          allowDataOverflow
        />
        <Tooltip
          formatter={(v) => [`${Number(v).toFixed(1)} ${unit}`, ""]}
          labelFormatter={(t) => new Date(Number(t)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          contentStyle={{ fontSize: 12, borderRadius: 8 }}
        />
        {typeof critLow === "number" && <ReferenceArea y1={min} y2={critLow} fill="#f43f5e" fillOpacity={0.07} />}
        {typeof critHigh === "number" && <ReferenceArea y1={critHigh} y2={max} fill="#f43f5e" fillOpacity={0.07} />}
        {typeof warnLow === "number" && <ReferenceArea y1={Math.max(min, critLow ?? min)} y2={warnLow} fill="#f59e0b" fillOpacity={0.09} />}
        {typeof warnHigh === "number" && <ReferenceArea y1={warnHigh} y2={Math.min(max, critHigh ?? max)} fill="#f59e0b" fillOpacity={0.09} />}
        {typeof warnLow === "number" && <ReferenceLine y={warnLow} stroke="#f59e0b" strokeDasharray="4 4" strokeWidth={1} />}
        {typeof warnHigh === "number" && <ReferenceLine y={warnHigh} stroke="#f59e0b" strokeDasharray="4 4" strokeWidth={1} />}
        <Line
          type="monotone" dataKey="v" stroke={color} strokeWidth={1.8} dot={false}
          isAnimationActive={false} connectNulls={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function LossChart({ losses, height = 140 }: { losses: number[]; height?: number }) {
  const data = losses.map((v, i) => { return { step: i * 10, loss: v }; });
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-border" />
        <XAxis dataKey="step" tick={{ fontSize: 10 }} stroke="currentColor" className="text-muted-foreground" />
        <YAxis tick={{ fontSize: 10 }} stroke="currentColor" className="text-muted-foreground" />
        <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={(v) => [Number(v).toFixed(4), "cross-entropy"]} />
        <Area type="monotone" dataKey="loss" stroke="#0d9488" fill="#14b8a6" fillOpacity={0.18} strokeWidth={1.6} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function ConfusionMatrix({ cm, compact }: { cm: number[][]; compact?: boolean }) {
  const total = cm.flat().reduce((a, b) => a + b, 0) || 1;
  const maxCell = Math.max(...cm.flat(), 1);
  const labels = ["N", "W", "C"];
  return (
    <div className={compact ? "text-[10px]" : "text-xs"}>
      <div className="mb-1 flex items-center gap-1 text-muted-foreground">
        <span className="w-8" />
        <span className="font-medium">predicted →</span>
      </div>
      <div className="inline-grid gap-0.5" style={{ gridTemplateColumns: `2rem repeat(3, ${compact ? "2.4rem" : "3.6rem"})` }}>
        <span />
        {labels.map((l) => <span key={l} className="text-center font-medium text-muted-foreground">{l}</span>)}
        {cm.map((row, i) => (
          <div key={i} className="contents">
            <span className="flex items-center justify-end pr-1 font-medium text-muted-foreground">{labels[i]}</span>
            {row.map((v, j) => {
              const intensity = v / maxCell;
              const diag = i === j;
              return (
                <span
                  key={j}
                  title={`true ${labels[i]} → pred ${labels[j]}: ${v} (${((v / total) * 100).toFixed(1)}%)`}
                  className={`flex items-center justify-center rounded border tabular-nums ${compact ? "h-7" : "h-9"}`}
                  style={{
                    background: diag ? `rgba(13,148,136,${0.15 + intensity * 0.7})` : v > 0 ? `rgba(244,63,94,${0.1 + intensity * 0.55})` : undefined,
                    color: intensity > 0.55 ? "#fff" : undefined,
                    borderColor: "rgb(0 0 0 / 0.08)",
                  }}
                >
                  {v}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProbBar({ probs, predicted }: { probs: number[]; predicted: number }) {
  const labels = ["NORMAL", "WARNING", "CRITICAL"];
  const colors = ["#10b981", "#f59e0b", "#f43f5e"];
  return (
    <div className="space-y-1.5">
      {probs.map((p, i) => (
        <div key={i} className="flex items-center gap-2 text-xs">
          <span className={`w-16 ${i === predicted ? "font-semibold" : "text-muted-foreground"}`}>{labels[i]}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(2, p * 100)}%`, background: colors[i] }} />
          </div>
          <span className="w-12 text-right tabular-nums text-muted-foreground">{(p * 100).toFixed(1)}%</span>
        </div>
      ))}
    </div>
  );
}

/** Threshold band props for a vital key from a ThresholdsDTO. */
export function bandsFor(key: string, th: ThresholdsDTO | null | undefined): {
  warnLow?: number | null; warnHigh?: number | null; critLow?: number | null; critHigh?: number | null;
} {
  const d = th ?? ({} as ThresholdsDTO);
  switch (key) {
    case "hr": return { warnLow: d.hrMin ?? 50, warnHigh: d.hrMax ?? 110, critLow: 40, critHigh: 130 };
    case "spo2": return { warnLow: d.spo2Min ?? 93, critLow: 91 };
    case "sys": return { warnLow: d.sysMin ?? 100, warnHigh: d.sysMax ?? 160, critLow: 90, critHigh: 180 };
    case "dia": return { warnHigh: d.diasMax ?? 95, critHigh: 110 };
    case "temp": return { warnLow: d.tempMin ?? 36, warnHigh: d.tempMax ?? 38, critLow: 35, critHigh: 39 };
    case "glu": return { warnLow: d.glucoseMin ?? 70, warnHigh: d.glucoseMax ?? 180, critLow: 54, critHigh: 250 };
    default: return {};
  }
}
