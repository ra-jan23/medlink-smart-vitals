// ---------------------------------------------------------------------------
// Clinical decision support: thresholds (NEWS2-inspired), rule-based
// classification, and sensor data-quality assessment.
// Reference: Royal College of Physicians (2017) National Early Warning Score
// (NEWS) 2, London: RCP. Adapted for this prototype — see in-app documentation.
// ---------------------------------------------------------------------------

export type Label = "NORMAL" | "WARNING" | "CRITICAL";

export interface Vitals {
  heartRate?: number | null;
  spo2?: number | null;
  systolic?: number | null;
  diastolic?: number | null;
  temperature?: number | null;
  glucose?: number | null;
}

/** Clinician-configurable per-patient warning limits (null = use default). */
export interface Thresholds {
  hrMin: number | null;
  hrMax: number | null;
  spo2Min: number | null;
  sysMin: number | null;
  sysMax: number | null;
  diasMax: number | null;
  tempMin: number | null;
  tempMax: number | null;
  glucoseMin: number | null;
  glucoseMax: number | null;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  hrMin: 50, hrMax: 110,
  spo2Min: 93,
  sysMin: 100, sysMax: 160,
  diasMax: 95,
  tempMin: 36.0, tempMax: 38.0,
  glucoseMin: 70, glucoseMax: 180,
};

/** Fixed clinical CRITICAL limits (not configurable — safety floor/ceiling). */
export const CRITICAL_LIMITS = {
  hrLow: 40, hrHigh: 130,
  spo2Low: 91,
  sysLow: 90, sysHigh: 180,
  diasHigh: 110,
  tempLow: 35.0, tempHigh: 39.0,
  glucoseLow: 54, glucoseHigh: 250,
} as const;

export type VitalKey = "heartRate" | "spo2" | "systolic" | "diastolic" | "temperature" | "glucose";

export interface Breach {
  vital: VitalKey;
  level: "WARNING" | "CRITICAL";
  kind: "LOW" | "HIGH";
  value: number;
  limit: number;
}

export interface RuleResult {
  label: Label;
  breaches: Breach[];
  /** summary of per-vital states for UI */
  states: Partial<Record<VitalKey, "NORMAL" | "WARNING" | "CRITICAL">>;
}

export function effectiveThresholds(t: Partial<Thresholds> | null | undefined): Thresholds {
  return { ...DEFAULT_THRESHOLDS, ...(t || {}) } as Thresholds;
}

/** Evaluate a single reading against two-tier clinical bands. */
export function evaluateVitals(v: Vitals, th: Thresholds, diabetic = false): RuleResult {
  const breaches: Breach[] = [];
  const states: RuleResult["states"] = {};
  const add = (
    vital: VitalKey, value: number | null | undefined,
    warnLow: number | null, critLow: number | null,
    warnHigh: number | null, critHigh: number | null,
  ) => {
    if (value === null || value === undefined || Number.isNaN(value)) return;
    let state: "NORMAL" | "WARNING" | "CRITICAL" = "NORMAL";
    if (critLow !== null && value < critLow) {
      state = "CRITICAL"; breaches.push({ vital, level: "CRITICAL", kind: "LOW", value, limit: critLow });
    } else if (critHigh !== null && value > critHigh) {
      state = "CRITICAL"; breaches.push({ vital, level: "CRITICAL", kind: "HIGH", value, limit: critHigh });
    } else if (warnLow !== null && value < warnLow) {
      state = "WARNING"; breaches.push({ vital, level: "WARNING", kind: "LOW", value, limit: warnLow });
    } else if (warnHigh !== null && value > warnHigh) {
      state = "WARNING"; breaches.push({ vital, level: "WARNING", kind: "HIGH", value, limit: warnHigh });
    }
    states[vital] = state;
  };

  add("heartRate", v.heartRate, th.hrMin, CRITICAL_LIMITS.hrLow, th.hrMax, CRITICAL_LIMITS.hrHigh);
  add("spo2", v.spo2, th.spo2Min, CRITICAL_LIMITS.spo2Low, null, null);
  add("systolic", v.systolic, th.sysMin, CRITICAL_LIMITS.sysLow, th.sysMax, CRITICAL_LIMITS.sysHigh);
  add("diastolic", v.diastolic, null, null, th.diasMax, CRITICAL_LIMITS.diasHigh);
  add("temperature", v.temperature, th.tempMin, CRITICAL_LIMITS.tempLow, th.tempMax, CRITICAL_LIMITS.tempHigh);
  if (diabetic) {
    add("glucose", v.glucose, th.glucoseMin, CRITICAL_LIMITS.glucoseLow, th.glucoseMax, CRITICAL_LIMITS.glucoseHigh);
  }

  const warnings = breaches.filter((b) => b.level === "WARNING").length;
  const criticals = breaches.some((b) => b.level === "CRITICAL");
  let label: Label = "NORMAL";
  if (criticals || warnings >= 3) label = "CRITICAL";
  else if (warnings > 0) label = "WARNING";
  return { label, breaches, states };
}

export const BREACH_CODES: Record<VitalKey, { LOW: string; HIGH: string }> = {
  heartRate: { LOW: "BRADYCARDIA", HIGH: "TACHYCARDIA" },
  spo2: { LOW: "DESATURATION", HIGH: "SPO2_HIGH" },
  systolic: { LOW: "HYPOTENSION", HIGH: "HYPERTENSIVE_CRISIS" },
  diastolic: { LOW: "DIASTOLIC_LOW", HIGH: "DIASTOLIC_HIGH" },
  temperature: { LOW: "HYPOTHERMIA", HIGH: "FEVER" },
  glucose: { LOW: "HYPOGLYCEMIA", HIGH: "HYPERGLYCEMIA" },
};

export function primaryBreachCode(b: Breach): string {
  return BREACH_CODES[b.vital][b.kind];
}

// ---------------------------------------------------------------------------
// Data quality gate — requirement 9: handle missing, delayed or anomalous
// sensor readings gracefully without generating false alerts.
// ---------------------------------------------------------------------------

export type Quality = "GOOD" | "SUSPECT" | "BAD";

const PHYSIO_BOUNDS: Record<VitalKey, [number, number]> = {
  heartRate: [25, 240],
  spo2: [50, 100],
  systolic: [40, 260],
  diastolic: [20, 160],
  temperature: [30, 43],
  glucose: [20, 560],
};

export interface QualityResult {
  quality: Quality;
  note: string | null;
}

/**
 * Assesses a reading (with up to ~10 recent prior readings of the same
 * patient) for plausibility, flatline sensors and missing core data.
 */
export function assessQuality(current: Vitals, recent: Vitals[]): QualityResult {
  const notes: string[] = [];

  // 1. Physiological plausibility — an impossible value must never trigger an alert.
  for (const [key, [lo, hi]] of Object.entries(PHYSIO_BOUNDS) as [VitalKey, [number, number]][]) {
    const val = current[key];
    if (val !== null && val !== undefined && !Number.isNaN(val) && (val < lo || val > hi)) {
      return { quality: "BAD", note: `Implausible ${key} value (${val}) — sensor fault suspected` };
    }
  }

  // 2. Flatline detection: identical repeated value over >=4 consecutive samples.
  for (const key of Object.keys(PHYSIO_BOUNDS) as VitalKey[]) {
    const series = [...recent.slice(-3), current]
      .map((s) => s[key])
      .filter((x): x is number => x !== null && x !== undefined && !Number.isNaN(x));
    if (series.length >= 4 && series.every((x) => Math.abs(x - series[0]) < 1e-9)) {
      notes.push(`Flatline signal on ${key}`);
      break;
    }
  }

  // 3. Missing core vitals.
  const hasHr = present(current.heartRate);
  const hasSp = present(current.spo2);
  if (!hasHr && !hasSp) {
    return { quality: "BAD", note: "No core vitals present (heart rate and SpO2 both missing)" };
  }
  const missing: string[] = [];
  if (!hasHr) missing.push("heart rate");
  if (!hasSp) missing.push("SpO2");
  if (!present(current.systolic)) missing.push("blood pressure");
  if (!present(current.temperature)) missing.push("temperature");
  if (missing.length > 0) notes.push(`Partial data (missing: ${missing.join(", ")})`);

  if (notes.length > 0) return { quality: "SUSPECT", note: notes.join("; ") };
  return { quality: "GOOD", note: null };
}

function present(x: number | null | undefined): boolean {
  return x !== null && x !== undefined && !Number.isNaN(x);
}

export function formatVitals(v: Vitals, diabetic = false): string {
  const parts: string[] = [];
  if (present(v.heartRate)) parts.push(`HR ${Math.round(v.heartRate!)} bpm`);
  if (present(v.spo2)) parts.push(`SpO2 ${Math.round(v.spo2!)}%`);
  if (present(v.systolic) && present(v.diastolic)) parts.push(`BP ${Math.round(v.systolic!)}/${Math.round(v.diastolic!)} mmHg`);
  if (present(v.temperature)) parts.push(`Temp ${v.temperature!.toFixed(1)}°C`);
  if (diabetic && present(v.glucose)) parts.push(`Glucose ${Math.round(v.glucose!)} mg/dL`);
  return parts.join(", ") || "no vitals recorded";
}
