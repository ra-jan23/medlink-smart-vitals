import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { evaluateVitals, effectiveThresholds, DEFAULT_THRESHOLDS, type Thresholds, type Vitals } from "@/lib/clinical";
import { mulberry32, gaussian, clamp } from "@/lib/ml/rng";
import { trainAndEvaluate, evaluateRules, activateRun } from "@/lib/ml/model-store";
import { audit } from "@/lib/bus";
import type { Baseline } from "@/lib/ml/features";

// ---------------------------------------------------------------------------
// Idempotent demo seed: 1 admin + 3 clinicians, 10 synthetic patients with
// personalised thresholds, 24h of historical readings with scripted clinical
// events, historical alerts, and a first model-training pass.
// ---------------------------------------------------------------------------

interface PatientSpec {
  mrn: string; name: string; ageYears: number; sex: "F" | "M";
  riskCategory: "LOW" | "MEDIUM" | "HIGH";
  conditions: string[]; diabetic: boolean;
  clinicianEmail: string;
  baseline: Baseline;
  thresholds?: Partial<Thresholds>;
  portalCode: string;
}

const PATIENTS: PatientSpec[] = [
  { mrn: "SV-1001", name: "Margaret Ellison", ageYears: 74, sex: "F", riskCategory: "HIGH",
    conditions: ["hypertension", "atrial fibrillation", "type 2 diabetes"], diabetic: true,
    clinicianEmail: "a.chen@medlink.nhs.uk",
    baseline: { hr: 78, spo2: 96, sys: 148, dia: 88, temp: 36.6, glu: 138 },
    thresholds: { hrMax: 112, sysMax: 150 }, portalCode: "610234" },
  { mrn: "SV-1002", name: "Reginald Osei", ageYears: 68, sex: "M", riskCategory: "HIGH",
    conditions: ["cardiac arrhythmia", "heart failure (NYHA II)"], diabetic: false,
    clinicianEmail: "a.chen@medlink.nhs.uk",
    baseline: { hr: 84, spo2: 95, sys: 128, dia: 80, temp: 36.5, glu: 100 },
    thresholds: { hrMax: 110, sysMin: 105 }, portalCode: "715508" },
  { mrn: "SV-1003", name: "Dorothy Hale", ageYears: 81, sex: "F", riskCategory: "HIGH",
    conditions: ["hypertension", "chronic kidney disease stage 3"], diabetic: false,
    clinicianEmail: "a.chen@medlink.nhs.uk",
    baseline: { hr: 70, spo2: 96, sys: 152, dia: 86, temp: 36.4, glu: 98 },
    thresholds: { sysMax: 150, diasMax: 90 }, portalCode: "334271" },
  { mrn: "SV-1004", name: "Arthur Pemberton", ageYears: 77, sex: "M", riskCategory: "MEDIUM",
    conditions: ["hypertension", "type 2 diabetes"], diabetic: true,
    clinicianEmail: "a.chen@medlink.nhs.uk",
    baseline: { hr: 68, spo2: 97, sys: 142, dia: 84, temp: 36.5, glu: 128 },
    thresholds: { sysMax: 155 }, portalCode: "908415" },
  { mrn: "SV-1005", name: "Fatima Noor", ageYears: 58, sex: "F", riskCategory: "MEDIUM",
    conditions: ["type 2 diabetes"], diabetic: true,
    clinicianEmail: "j.okafor@medlink.nhs.uk",
    baseline: { hr: 74, spo2: 98, sys: 124, dia: 78, temp: 36.6, glu: 132 },
    thresholds: { glucoseMin: 75, glucoseMax: 170 }, portalCode: "581204" },
  { mrn: "SV-1006", name: "Brian Whitcombe", ageYears: 63, sex: "M", riskCategory: "MEDIUM",
    conditions: ["type 2 diabetes", "obesity"], diabetic: true,
    clinicianEmail: "j.okafor@medlink.nhs.uk",
    baseline: { hr: 76, spo2: 97, sys: 132, dia: 82, temp: 36.6, glu: 148 },
    thresholds: { glucoseMax: 185 }, portalCode: "227719" },
  { mrn: "SV-1007", name: "Grace Adeyemi", ageYears: 46, sex: "F", riskCategory: "LOW",
    conditions: ["prediabetes (diet-managed)"], diabetic: false,
    clinicianEmail: "j.okafor@medlink.nhs.uk",
    baseline: { hr: 66, spo2: 98, sys: 118, dia: 74, temp: 36.6, glu: 96 }, portalCode: "440966" },
  { mrn: "SV-1008", name: "Henry Caldwell", ageYears: 71, sex: "M", riskCategory: "MEDIUM",
    conditions: ["hypertension"], diabetic: false,
    clinicianEmail: "j.okafor@medlink.nhs.uk",
    baseline: { hr: 72, spo2: 96, sys: 138, dia: 82, temp: 36.5, glu: 101 },
    thresholds: { sysMax: 150 }, portalCode: "802153" },
  { mrn: "SV-1009", name: "Ivy Chambers", ageYears: 69, sex: "F", riskCategory: "HIGH",
    conditions: ["COPD (GOLD II)", "hypertension"], diabetic: false,
    clinicianEmail: "s.khan@medlink.nhs.uk",
    baseline: { hr: 80, spo2: 93, sys: 134, dia: 80, temp: 36.6, glu: 99 },
    thresholds: { spo2Min: 90, hrMax: 115 }, portalCode: "663307" },
  { mrn: "SV-1010", name: "Thomas Riley", ageYears: 59, sex: "M", riskCategory: "LOW",
    conditions: ["mild hypertension (well controlled)"], diabetic: false,
    clinicianEmail: "s.khan@medlink.nhs.uk",
    baseline: { hr: 70, spo2: 97, sys: 126, dia: 78, temp: 36.5, glu: 94 }, portalCode: "194582" },
];

interface ScriptedEvent {
  mrn: string;
  hoursAgo: number;      // start
  durationMin: number;
  d: Partial<Record<"hr" | "spo2" | "sys" | "dia" | "temp" | "glu", number>>;
}

const SCRIPTED_EVENTS: ScriptedEvent[] = [
  { mrn: "SV-1001", hoursAgo: 3, durationMin: 36, d: { hr: 55 } },          // AF run → critical tachycardia
  { mrn: "SV-1005", hoursAgo: 8, durationMin: 50, d: { glu: 120 } },        // hyperglycaemia
  { mrn: "SV-1009", hoursAgo: 14, durationMin: 30, d: { spo2: -9, hr: 14 } },// COPD desaturation
  { mrn: "SV-1003", hoursAgo: 20, durationMin: 40, d: { sys: 34, dia: 16 } },// hypertensive surge
];

function circadian(minutesAgo: number): number {
  // subtle day/night modulation (lower at night)
  const h = ((24 - (minutesAgo / 60)) % 24 + 24) % 24;
  return 0.94 + 0.06 * Math.sin(((h - 6) / 24) * 2 * Math.PI);
}

export async function reseed(): Promise<{ patients: number; readings: number; alerts: number }> {
  // wipe (order matters for FK)
  await db.alert.deleteMany();
  await db.thresholdEdit.deleteMany();
  await db.patientThreshold.deleteMany();
  await db.vitalsReading.deleteMany();
  await db.modelRun.deleteMany();
  await db.auditLog.deleteMany();
  await db.patient.deleteMany();
  await db.clinician.deleteMany();

  const admin = await db.clinician.create({
    data: {
      email: "admin@medlink.nhs.uk", name: "Dr Priya Nair", role: "ADMIN",
      specialty: "Digital Health", passwordHash: hashPassword("MedLink#2026"),
    },
  });
  const clins = new Map<string, string>();
  for (const [email, name, specialty] of [
    ["a.chen@medlink.nhs.uk", "Dr Amara Chen", "Cardiology"],
    ["j.okafor@medlink.nhs.uk", "Dr Jonah Okafor", "Endocrinology"],
    ["s.khan@medlink.nhs.uk", "Dr Sofia Khan", "Respiratory Medicine"],
  ] as const) {
    const c = await db.clinician.create({
      data: { email, name, specialty, passwordHash: hashPassword("Demo#2026") },
    });
    clins.set(email, c.id);
  }

  let readingCount = 0;
  let alertCount = 0;
  const seedRng = mulberry32(20260921);

  for (const spec of PATIENTS) {
    const patient = await db.patient.create({
      data: {
        mrn: spec.mrn, name: spec.name, ageYears: spec.ageYears, sex: spec.sex,
        riskCategory: spec.riskCategory, conditions: JSON.stringify(spec.conditions),
        diabetic: spec.diabetic, portalCode: spec.portalCode,
        baseline: JSON.stringify(spec.baseline),
        clinicianId: clins.get(spec.clinicianEmail)!,
        deviceStatus: "ONLINE", lastSeenAt: new Date(),
      },
    });
    await db.patientThreshold.create({
      data: { patientId: patient.id, ...DEFAULT_THRESHOLDS, ...spec.thresholds, updatedById: admin.id },
    });

    // ---- 24h of 5-minute readings --------------------------------------
    const rows: {
      patientId: string; heartRate: number; spo2: number; systolic: number; diastolic: number;
      temperature: number; glucose: number | null; collectedAt: Date; delayMs: number;
      quality: string; label: string; ruleLabel: string; mlLabel: string | null; source: string;
    }[] = [];

    const criticals: { at: Date; vitals: Vitals; label: string; type: string }[] = [];

    for (let i = 0; i < 288; i++) {
      const minutesAgo = (287 - i) * 5;
      const at = new Date(Date.now() - minutesAgo * 60_000);
      const circ = circadian(minutesAgo);

      // scripted event envelope
      let ev: Partial<Record<"hr" | "spo2" | "sys" | "dia" | "temp" | "glu", number>> = {};
      for (const e of SCRIPTED_EVENTS) {
        if (e.mrn !== spec.mrn) continue;
        const evStartMin = e.hoursAgo * 60;
        const evEndMin = evStartMin - e.durationMin;
        if (minutesAgo <= evStartMin && minutesAgo >= evEndMin) {
          const p = Math.min(1, (evStartMin - minutesAgo) / Math.min(18, e.durationMin / 2));
          const tail = (evStartMin - minutesAgo) > e.durationMin * 0.75
            ? (minutesAgo - evEndMin) / (e.durationMin * 0.25) : 0;
          const amp = tail > 0 ? 1 - tail : p;
          ev = Object.fromEntries(Object.entries(e.d).map(([k, v]) => [k, v * clamp(amp, 0, 1)]));
        }
      }

      const vitals: Vitals = {
        heartRate: clamp(spec.baseline.hr * circ + (ev.hr ?? 0) + gaussian(seedRng, 0, 2.2), 35, 180),
        spo2: clamp(spec.baseline.spo2 + (ev.spo2 ?? 0) + gaussian(seedRng, 0, 0.5), 60, 100),
        systolic: spec.baseline.sys * (0.985 + 0.015 * circ) + (ev.sys ?? 0) + gaussian(seedRng, 0, 2.8),
        diastolic: spec.baseline.dia + (ev.dia ?? 0) + gaussian(seedRng, 0, 2.2),
        temperature: spec.baseline.temp + (ev.temp ?? 0) + gaussian(seedRng, 0, 0.06),
        glucose: spec.diabetic ? spec.baseline.glu * circ + (ev.glu ?? 0) + gaussian(seedRng, 0, 5) : null,
      };

      const th = effectiveThresholds(spec.thresholds ?? null);
      const rule = evaluateVitals(vitals, th, spec.diabetic);
      rows.push({
        patientId: patient.id,
        heartRate: vitals.heartRate!, spo2: vitals.spo2!,
        systolic: vitals.systolic!, diastolic: vitals.diastolic!,
        temperature: vitals.temperature!, glucose: vitals.glucose ?? null,
        collectedAt: at, delayMs: Math.floor(Math.abs(gaussian(seedRng, 600, 700))),
        quality: "GOOD", label: rule.label, ruleLabel: rule.label, mlLabel: null, source: "IOT_SIM",
      });

      if (rule.label === "CRITICAL") {
        const breach = rule.breaches.find((b) => b.level === "CRITICAL") ?? rule.breaches[0];
        const type = breach
          ? ({ heartRate: { LOW: "BRADYCARDIA", HIGH: "TACHYCARDIA" }, spo2: { LOW: "DESATURATION", HIGH: "SPO2_HIGH" }, systolic: { LOW: "HYPOTENSION", HIGH: "HYPERTENSIVE_CRISIS" }, diastolic: { LOW: "DIASTOLIC_LOW", HIGH: "DIASTOLIC_HIGH" }, temperature: { LOW: "HYPOTHERMIA", HIGH: "FEVER" }, glucose: { LOW: "HYPOGLYCEMIA", HIGH: "HYPERGLYCEMIA" } } as const)[breach.vital][breach.kind]
          : "MULTI_DETERIORATION";
        criticals.push({ at, vitals, label: rule.label, type });
      }
    }

    await db.vitalsReading.createMany({ data: rows });
    readingCount += rows.length;

    // ---- historical alerts from critical readings (10-min dedup) --------
    let lastAlertAt = 0;
    for (const c of criticals) {
      if (c.at.getTime() - lastAlertAt < 10 * 60_000) continue;
      lastAlertAt = c.at.getTime();
      const ageH = (Date.now() - c.at.getTime()) / 3_600_000;
      const status = ageH > 6 ? "RESOLVED" : ageH > 1.5 ? "ACKNOWLEDGED" : "OPEN";
      const sev = "CRITICAL";
      await db.alert.create({
        data: {
          patientId: patient.id, clinicianId: clins.get(spec.clinicianEmail)!,
          severity: sev, type: c.type,
          title: `${spec.name} (${spec.mrn}) — critical deterioration detected`,
          message: `CRITICAL reading for patient ${spec.mrn} at ${c.at.toISOString()}: HR ${Math.round(c.vitals.heartRate!)} bpm, SpO2 ${Math.round(c.vitals.spo2!)}%, BP ${Math.round(c.vitals.systolic!)}/${Math.round(c.vitals.diastolic!)} mmHg${spec.diabetic ? `, glucose ${Math.round(c.vitals.glucose!)} mg/dL` : ""}, temp ${c.vitals.temperature!.toFixed(1)}°C. Classified CRITICAL by clinical rules. Assigned clinician has been notified.`,
          payload: JSON.stringify({ vitals: c.vitals, label: c.label, trigger: "RULE" }),
          status,
          acknowledgedAt: status !== "OPEN" ? new Date(c.at.getTime() + 12 * 60_000) : null,
          resolvedAt: status === "RESOLVED" ? new Date(c.at.getTime() + 45 * 60_000) : null,
          createdAt: c.at,
        },
      });
      alertCount++;
    }
  }

  // ---- first model-training pass ----------------------------------------
  await evaluateRules();
  const logreg = await trainAndEvaluate("LOGREG", 20260921);
  const mlp = await trainAndEvaluate("MLP", 20260921);
  await activateRun(logreg.runId);

  await audit({
    actorType: "SYSTEM", actorName: "seed", action: "SYSTEM_SEED",
    target: "database",
    detail: `Seeded 4 clinicians, 10 patients, ${readingCount} readings, ${alertCount} alerts; trained LOGREG (macroF1 ${logreg.metrics.evaluation.macroF1}) and MLP (macroF1 ${mlp.metrics.evaluation.macroF1})`,
  });

  return { patients: PATIENTS.length, readings: readingCount, alerts: alertCount };
}
