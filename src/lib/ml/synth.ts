import { DEFAULT_THRESHOLDS, evaluateVitals, effectiveThresholds, type Vitals, type Label } from "@/lib/clinical";
import { buildFeatures, type Baseline } from "@/lib/ml/features";
import { mulberry32, gaussian, clamp } from "@/lib/ml/rng";

// ---------------------------------------------------------------------------
// Synthetic training-data generator (no real patient data — UK GDPR / brief NB2).
// Simulates 12-minute "episodes" per virtual patient: stable periods, chronic
// borderline states and acute deterioration events. Ground-truth labels come
// from clinical bands PLUS trend escalation, so a single-reading rule baseline
// cannot capture everything the ML models can learn (slopes vs baseline).
// ---------------------------------------------------------------------------

export interface Sample {
  vitals: Vitals;       // observed (noisy) values
  trueVitals: Vitals;   // underlying physiologic values
  label: Label;         // ground truth (0=NORMAL,1=WARNING,2=CRITICAL)
  features: number[];
  risk: "LOW" | "MEDIUM" | "HIGH";
  diabetic: boolean;
  episodeId: number;
  patientId: number;    // virtual patient identity — used for the patient-wise split
}

interface Profile {
  baseline: Baseline;
  risk: "LOW" | "MEDIUM" | "HIGH";
  diabetic: boolean;
}

type ScenarioKey =
  | "stable" | "chronic_borderline" | "tachycardia" | "bradycardia"
  | "desaturation" | "mild_desat" | "htn_crisis" | "hypotension"
  | "fever" | "low_fever" | "hypoglycemia" | "hyperglycemia" | "multi_deterioration";

const SCENARIOS: { key: ScenarioKey; w: number; d: Partial<Record<"hr" | "spo2" | "sys" | "dia" | "temp" | "glu", number>> }[] = [
  { key: "stable", w: 0.34, d: {} },
  { key: "chronic_borderline", w: 0.16, d: { hr: 9, sys: 14, dia: 7 } },
  { key: "tachycardia", w: 0.09, d: { hr: 62 } },
  { key: "bradycardia", w: 0.05, d: { hr: -20 } },
  { key: "desaturation", w: 0.07, d: { spo2: -10 } },
  { key: "mild_desat", w: 0.06, d: { spo2: -5 } },
  { key: "htn_crisis", w: 0.06, d: { sys: 58, dia: 24 } },
  { key: "hypotension", w: 0.05, d: { sys: -40, dia: -20 } },
  { key: "fever", w: 0.05, d: { temp: 2.5, hr: 12 } },
  { key: "low_fever", w: 0.06, d: { temp: 1.5, hr: 8 } },
  { key: "hypoglycemia", w: 0.04, d: { glu: -75 } },
  { key: "hyperglycemia", w: 0.05, d: { glu: 155 } },
  { key: "multi_deterioration", w: 0.06, d: { hr: 36, spo2: -5.5, temp: 1.3 } },
];

function pickScenario(rand: () => number, diabetic: boolean): typeof SCENARIOS[number] {
  const pool = SCENARIOS.filter((s) => diabetic || (s.key !== "hypoglycemia" && s.key !== "hyperglycemia"));
  const total = pool.reduce((a, s) => a + s.w, 0);
  let r = rand() * total;
  for (const s of pool) { r -= s.w; if (r <= 0) return s; }
  return pool[0];
}

function randomProfile(rand: () => number): Profile {
  const diabetic = rand() < 0.35;
  const riskRoll = rand();
  const risk = riskRoll < 0.3 ? "LOW" : riskRoll < 0.72 ? "MEDIUM" : "HIGH";
  const sys = clamp(gaussian(rand, 127, 13), 106, 158);
  return {
    baseline: {
      hr: clamp(gaussian(rand, 73, 9), 56, 94),
      spo2: clamp(gaussian(rand, 97, 1.1), 94.4, 99),
      sys,
      dia: clamp(sys * 0.62 + gaussian(rand, 0, 4), 64, 95),
      temp: clamp(gaussian(rand, 36.6, 0.22), 36.3, 36.95),
      glu: diabetic ? clamp(gaussian(rand, 132, 32), 88, 205) : clamp(gaussian(rand, 105, 12), 82, 132),
    },
    risk,
    diabetic,
  };
}

/** Ground-truth label: clinical bands on TRUE values + trend escalation. */
function labelTruth(trueVitals: Vitals, slopes: { hr: number; spo2: number; temp: number }): Label {
  const rule = evaluateVitals(trueVitals, DEFAULT_THRESHOLDS, true);
  const deteriorating = slopes.hr > 3.5 || slopes.spo2 < -0.7 || slopes.temp > 0.11;
  if (rule.label === "CRITICAL") return "CRITICAL";
  if (rule.label === "WARNING") return deteriorating ? "CRITICAL" : "WARNING";
  return deteriorating ? "WARNING" : "NORMAL";
}

export interface DatasetOptions {
  episodes?: number;
  seed?: number;
}

export interface Dataset {
  samples: Sample[];
  train: Sample[];  // patient-wise split: no patient appears in both sides
  test: Sample[];
  split: {
    kind: "patient-wise";
    patientsTotal: number;
    patientsTrain: number;
    patientsTest: number;
  };
}

/**
 * Generates the full dataset and a PATIENT-WISE 75/25 train/test split.
 * A fixed pool of virtual patients is created first; every episode belongs to
 * exactly one patient, and the whole patient (all their episodes) is assigned
 * to train OR test — so the test set contains patients the model never saw.
 * This avoids optimistic, leakage-inflated evaluation scores.
 */
export function generateDataset(opts: DatasetOptions = {}): Dataset {
  const episodes = opts.episodes ?? 1600;
  const patientsTotal = Math.max(40, Math.round(episodes / 32)); // ≈8-13 episodes each
  const rand = mulberry32(opts.seed ?? 20260311);
  const samples: Sample[] = [];

  // stable population of virtual patients (each keeps one physiology profile)
  const patientProfiles: Profile[] = [];
  for (let p = 0; p < patientsTotal; p++) patientProfiles.push(randomProfile(rand));

  for (let ep = 0; ep < episodes; ep++) {
    const patientId = ep % patientsTotal;               // episodes rotate across the cohort
    const profile = patientProfiles[patientId];
    const scenario = pickScenario(rand, profile.diabetic);
    const STEPS = 12; // one reading per minute
    const startStep = 2 + Math.floor(rand() * 4); // ramp begins between min 2–5

    const trueSeries: Vitals[] = [];
    const obsSeries: Vitals[] = [];
    for (let t = 0; t < STEPS; t++) {
      const p = t <= startStep ? 0 : Math.pow((t - startStep) / (STEPS - 1 - startStep), 1.4);
      const d = scenario.d;
      const tv = {
        heartRate: profile.baseline.hr + (d.hr ?? 0) * p,
        spo2: profile.baseline.spo2 + (d.spo2 ?? 0) * p,
        systolic: profile.baseline.sys + (d.sys ?? 0) * p,
        diastolic: profile.baseline.dia + (d.dia ?? 0) * p,
        temperature: profile.baseline.temp + (d.temp ?? 0) * p,
        glucose: profile.baseline.glu + (d.glu ?? 0) * p,
      };
      // measurement noise around true values
      const ov: Vitals = {
        heartRate: tv.heartRate + gaussian(rand, 0, 2.4),
        spo2: clamp(tv.spo2 + gaussian(rand, 0, 0.55), 50, 100),
        systolic: tv.systolic + gaussian(rand, 0, 3),
        diastolic: tv.diastolic + gaussian(rand, 0, 2.4),
        temperature: tv.temperature + gaussian(rand, 0, 0.07),
        glucose: tv.glucose + gaussian(rand, 0, 6),
      };
      trueSeries.push(tv);
      obsSeries.push(ov);
    }

    for (let t = 5; t < STEPS; t++) {
      const trueSlopes = {
        hr: (trueSeries[t].heartRate! - trueSeries[t - 4].heartRate!) / 4,
        spo2: (trueSeries[t].spo2! - trueSeries[t - 4].spo2!) / 4,
        temp: (trueSeries[t].temperature! - trueSeries[t - 4].temperature!) / 4,
      };
      let label = labelTruth(trueSeries[t], trueSlopes);
      // 4% label noise (adjacent class) — annotator disagreement simulation
      if (rand() < 0.04) {
        label = label === "NORMAL" ? "WARNING" : label === "CRITICAL" ? "WARNING" : rand() < 0.5 ? "NORMAL" : "CRITICAL";
      }
      const hist = obsSeries.slice(0, t).map((v, i) => ({ vitals: v, at: (i - t) * 60000 }));
      const features = buildFeatures({
        current: obsSeries[t],
        baseline: profile.baseline,
        history: hist,
        nowMs: 0,
        riskCategory: profile.risk,
        diabetic: profile.diabetic,
      });
      samples.push({
        vitals: obsSeries[t],
        trueVitals: trueSeries[t],
        label,
        features,
        risk: profile.risk,
        diabetic: profile.diabetic,
        episodeId: ep,
        patientId,
      });
    }
  }

  // patient-wise 75/25 split — whole patients (all their episodes) are held out
  const patientIds = Array.from({ length: patientsTotal }, (_, i) => i);
  const shuffled = patientIds.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const testCount = Math.floor(shuffled.length * 0.25);
  const testPatients = new Set(shuffled.slice(0, testCount));
  const train: Sample[] = [];
  const test: Sample[] = [];
  for (const s of samples) (testPatients.has(s.patientId) ? test : train).push(s);

  return {
    samples, train, test,
    split: {
      kind: "patient-wise",
      patientsTotal,
      patientsTrain: patientsTotal - testPatients.size,
      patientsTest: testPatients.size,
    },
  };
}

/** Class distribution summary for the UI. */
export function classDistribution(labels: Label[]): { normal: number; warning: number; critical: number } {
  let normal = 0, warning = 0, critical = 0;
  for (const l of labels) {
    if (l === "NORMAL") normal++;
    else if (l === "WARNING") warning++;
    else critical++;
  }
  return { normal, warning, critical };
}

export function encodeLabel(l: Label): 0 | 1 | 2 {
  return l === "NORMAL" ? 0 : l === "WARNING" ? 1 : 2;
}

export function decodeLabel(i: number): Label {
  return i === 0 ? "NORMAL" : i === 1 ? "WARNING" : "CRITICAL";
}

export { effectiveThresholds };
