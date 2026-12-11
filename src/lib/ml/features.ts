import type { Vitals } from "@/lib/clinical";

// ---------------------------------------------------------------------------
// Feature engineering: converts a raw reading + short patient history into the
// fixed-length numeric vector consumed by the ML models (Weeks 4–5 pipeline).
// ---------------------------------------------------------------------------

export const FEATURE_NAMES = [
  "heart_rate", "spo2", "systolic_bp", "diastolic_bp", "temperature", "glucose",
  "miss_hr", "miss_spo2", "miss_bp", "miss_temp", "miss_glucose",
  "mean_arterial_pressure", "pulse_pressure", "shock_index", "temp_deviation",
  "delta_hr_vs_baseline", "delta_spo2_vs_baseline", "delta_systolic_vs_baseline", "delta_temp_vs_baseline",
  "slope_hr_per_min", "slope_spo2_per_min", "slope_temp_per_min",
  "risk_low", "risk_medium", "risk_high",
] as const;

export const N_FEATURES = FEATURE_NAMES.length; // 25

export interface Baseline {
  hr: number;
  spo2: number;
  sys: number;
  dia: number;
  temp: number;
  glu: number;
}

export interface FeatureInput {
  current: Vitals;
  baseline: Baseline;
  /** recent samples for this patient, oldest → newest (max ~10 min) */
  history: { vitals: Vitals; at: number }[];
  nowMs: number;
  riskCategory: "LOW" | "MEDIUM" | "HIGH";
  diabetic: boolean;
}

const clampSlope = (x: number, lim: number) => Math.max(-lim, Math.min(lim, x));

export function buildFeatures(inp: FeatureInput): number[] {
  const { current: c, baseline: b } = inp;
  const num = (x: number | null | undefined) => (typeof x === "number" && !Number.isNaN(x) ? x : null);

  const hr = num(c.heartRate) ?? b.hr;
  const spo2 = num(c.spo2) ?? b.spo2;
  const sys = num(c.systolic) ?? b.sys;
  const dia = num(c.diastolic) ?? b.dia;
  const temp = num(c.temperature) ?? b.temp;
  const glu = inp.diabetic ? (num(c.glucose) ?? b.glu) : b.glu;

  const missHr = num(c.heartRate) === null ? 1 : 0;
  const missSpo2 = num(c.spo2) === null ? 1 : 0;
  const missBp = num(c.systolic) === null || num(c.diastolic) === null ? 1 : 0;
  const missTemp = num(c.temperature) === null ? 1 : 0;
  const missGlu = !inp.diabetic || num(c.glucose) === null ? 1 : 0;

  const map = dia + (sys - dia) / 3;
  const pp = sys - dia;
  const si = sys > 0 ? hr / sys : 0;
  const tempDev = temp - 37.0;

  // deltas vs the patient's personal resting baseline
  const dHr = hr - b.hr;
  const dSpo2 = spo2 - b.spo2;
  const dSys = sys - b.sys;
  const dTemp = temp - b.temp;

  // slopes over the recent history window (per minute), clamped for stability
  const hist = inp.history.slice(-6);
  const spanMin = hist.length >= 2 ? Math.max(1, (hist[hist.length - 1].at - hist[0].at) / 60000) : 0;
  const slope = (pick: (v: Vitals) => number | null, fallback: number, lim: number) => {
    if (spanMin < 1 || hist.length < 3) return 0;
    const first = pick(hist[0].vitals) ?? fallback;
    const last = pick(hist[hist.length - 1].vitals) ?? fallback;
    return clampSlope((last - first) / spanMin, lim);
  };
  const sHr = slope((v) => v.heartRate ?? null, hr, 8);
  const sSpo2 = slope((v) => v.spo2 ?? null, spo2, 2);
  const sTemp = slope((v) => v.temperature ?? null, temp, 0.4);

  const riskLow = inp.riskCategory === "LOW" ? 1 : 0;
  const riskMed = inp.riskCategory === "MEDIUM" ? 1 : 0;
  const riskHigh = inp.riskCategory === "HIGH" ? 1 : 0;

  return [
    hr, spo2, sys, dia, temp, glu,
    missHr, missSpo2, missBp, missTemp, missGlu,
    map, pp, si, tempDev,
    dHr, dSpo2, dSys, dTemp,
    sHr, sSpo2, sTemp,
    riskLow, riskMed, riskHigh,
  ];
}

export const EMPTY_BASELINE: Baseline = { hr: 72, spo2: 97, sys: 122, dia: 76, temp: 36.6, glu: 105 };
