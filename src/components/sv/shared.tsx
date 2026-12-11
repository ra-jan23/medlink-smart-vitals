"use client";

import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { Activity, BatteryMedium, BatteryLow, Droplets, Flame, Gauge, HeartPulse, Thermometer, Wind } from "lucide-react";
import type { Label, PatientSummary, Risk } from "@/components/sv/types";

// ---------------------------------------------------------------------------
// Small shared UI atoms for the Smart Vitals interface.
// Status palette (no blues/indigos): teal = primary, emerald = normal,
// amber = warning, rose = critical, slate = info/offline.
// ---------------------------------------------------------------------------

export const LABEL_STYLES: Record<Label, string> = {
  NORMAL: "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  WARNING: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  CRITICAL: "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
};

export const LABEL_DOT: Record<Label, string> = {
  NORMAL: "bg-emerald-500",
  WARNING: "bg-amber-500",
  CRITICAL: "bg-rose-500",
};

export const SEVERITY_STYLES: Record<string, string> = {
  CRITICAL: LABEL_STYLES.CRITICAL,
  WARNING: LABEL_STYLES.WARNING,
  INFO: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
};

export function LabelPill({ label, className, small }: { label: Label | string | null | undefined; className?: string; small?: boolean }) {
  if (!label) return <span className={cn("inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400", small ? "text-[10px] px-1.5" : "text-xs", className)}>—</span>;
  const key = (["NORMAL", "WARNING", "CRITICAL"].includes(label) ? label : "NORMAL") as Label;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border font-medium", LABEL_STYLES[key], small ? "text-[10px] px-1.5 py-0" : "text-xs px-2 py-0.5", className)}>
      <span className={cn("size-1.5 rounded-full", LABEL_DOT[key])} />
      {key}
    </span>
  );
}

export function RiskBadge({ risk }: { risk: Risk | string }) {
  const styles: Record<string, string> = {
    LOW: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
    MEDIUM: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    HIGH: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
  };
  return (
    <span className={cn("inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide", styles[risk] ?? styles.LOW)}>
      {risk} risk
    </span>
  );
}

export function DeviceDot({ status }: { status: string }) {
  const map: Record<string, { c: string; title: string }> = {
    ONLINE: { c: "bg-emerald-500", title: "Device online" },
    STALE: { c: "bg-amber-500", title: "Device stale — readings delayed" },
    OFFLINE: { c: "bg-rose-500", title: "Device offline — sensor dropout" },
  };
  const s = map[status] ?? map.OFFLINE;
  return <span title={s.title} className={cn("inline-block size-2 rounded-full", s.c, status === "ONLINE" && "sv-live-dot")} />;
}

export function StatCard({ label, value, sub, icon, tone = "default" }: {
  label: string; value: string | number; sub?: string; icon?: React.ReactNode; tone?: "default" | "warn" | "danger" | "good";
}) {
  const tones = {
    default: "text-teal-700 dark:text-teal-300",
    good: "text-emerald-700 dark:text-emerald-300",
    warn: "text-amber-700 dark:text-amber-300",
    danger: "text-rose-700 dark:text-rose-300",
  };
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {icon ? <span className={cn("[&>svg]:size-4", tones[tone])}>{icon}</span> : null}
      </div>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", tones[tone])}>{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

export const VITAL_META = {
  hr: { name: "Heart rate", unit: "bpm", icon: HeartPulse },
  spo2: { name: "SpO₂", unit: "%", icon: Wind },
  sys: { name: "Blood pressure", unit: "mmHg", icon: Gauge },
  temp: { name: "Temperature", unit: "°C", icon: Thermometer },
  glu: { name: "Glucose", unit: "mg/dL", icon: Droplets },
} as const;

export type VitalKey = keyof typeof VITAL_META;

export function fmt(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined) return "—";
  return v.toFixed(digits);
}

export function timeAgo(iso: string | number | null | undefined): string {
  if (!iso) return "never";
  const t = typeof iso === "number" ? iso : new Date(iso).getTime();
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function clockTime(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function PatientVitals({ p }: { p: PatientSummary }) {
  const l = p.latest;
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
      <VitalChip icon={<HeartPulse className="size-3.5" />} name="HR" value={fmt(l?.hr)} unit="bpm" warn={l?.hr !== null && l?.hr !== undefined && (l.hr > 110 || l.hr < 50)} />
      <VitalChip icon={<Wind className="size-3.5" />} name="SpO₂" value={fmt(l?.spo2)} unit="%" warn={l?.spo2 !== null && l?.spo2 !== undefined && l.spo2 < 93} />
      <VitalChip icon={<Gauge className="size-3.5" />} name="BP" value={`${fmt(l?.sys)}/${fmt(l?.dia)}`} unit="mmHg" warn={l?.sys !== null && l?.sys !== undefined && (l.sys > 160 || l.sys < 100)} />
      <VitalChip icon={<Thermometer className="size-3.5" />} name="Temp" value={fmt(l?.temp, 1)} unit="°C" warn={l?.temp !== null && l?.temp !== undefined && (l.temp > 38 || l.temp < 36)} />
      {p.diabetic ? (
        <VitalChip icon={<Droplets className="size-3.5" />} name="Gluc" value={fmt(l?.glu)} unit="mg/dL" warn={l?.glu !== null && l?.glu !== undefined && (l.glu > 180 || l.glu < 70)} />
      ) : (
        <VitalChip icon={<Flame className="size-3.5" />} name="Gluc" value="—" unit="n/a" />
      )}
      <VitalChip icon={p.deviceBattery !== undefined && p.deviceBattery < 20 ? <BatteryLow className="size-3.5" /> : <BatteryMedium className="size-3.5" />} name="Batt" value={p.deviceBattery !== undefined ? String(p.deviceBattery) : "—"} unit="%" />
    </div>
  );
}

function VitalChip({ icon, name, value, unit, warn }: { icon: React.ReactNode; name: string; value: string; unit: string; warn?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className={cn("flex size-6 items-center justify-center rounded-md [&>svg]:size-3.5", warn ? "bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-300" : "bg-teal-50 text-teal-600 dark:bg-teal-950 dark:text-teal-300")}>{icon}</span>
      <div className="leading-tight">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{name}</p>
        <p className={cn("text-sm font-semibold tabular-nums", warn && "text-rose-600 dark:text-rose-400")}>
          {value} <span className="text-[10px] font-normal text-muted-foreground">{unit}</span>
        </p>
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, hint }: { icon?: React.ReactNode; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-10 text-center">
      {icon ? <span className="text-muted-foreground [&>svg]:size-8">{icon}</span> : null}
      <p className="text-sm font-medium text-muted-foreground">{title}</p>
      {hint ? <p className="max-w-sm text-xs text-muted-foreground/80">{hint}</p> : null}
    </div>
  );
}

export function Sparkline({ data, color = "#0d9488", height = 34 }: { data: (number | null)[]; color?: string; height?: number }) {
  const path = useMemo(() => {
    const pts = data.filter((x): x is number => x !== null && x !== undefined && !Number.isNaN(x));
    if (pts.length < 2) return null;
    const min = Math.min(...pts), max = Math.max(...pts);
    const range = max - min || 1;
    const w = 100, h = height;
    const step = w / (pts.length - 1);
    return pts.map((v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(2)},${(h - 3 - ((v - min) / range) * (h - 6)).toFixed(2)}`).join(" ");
  }, [data, height]);
  if (!path) return <div style={{ height }} className="flex items-center justify-center text-[10px] text-muted-foreground">no data</div>;
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }}>
      <path d={path} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function ActivityIcon() {
  return <Activity className="size-4" />;
}
