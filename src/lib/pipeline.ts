import { db } from "@/lib/db";
import {
  assessQuality, effectiveThresholds, evaluateVitals, formatVitals,
  primaryBreachCode, type Breach, type Label, type Vitals,
} from "@/lib/clinical";
import { buildFeatures, type Baseline } from "@/lib/ml/features";
import { getActiveModel } from "@/lib/ml/model-store";
import { emitEvent, audit } from "@/lib/bus";
import { DEVICE_API_KEY } from "@/lib/env";
import { HttpError } from "@/lib/api";

// ---------------------------------------------------------------------------
// Ingestion pipeline (the "cloud" processing layer):
//   device batch → auth → quality gate → feature engineering → ML classifier
//   → rule cross-check → alert engine (dedup + clinician routing) → persist
//   → realtime fan-out
// ---------------------------------------------------------------------------

export interface IncomingReading {
  patientId: string;
  collectedAt?: string | number;
  heartRate?: number | null;
  spo2?: number | null;
  systolic?: number | null;
  diastolic?: number | null;
  temperature?: number | null;
  glucose?: number | null;
  battery?: number;
  rssi?: number;
  source?: string;
}

interface PatientCtx {
  id: string;
  mrn: string;
  name: string;
  riskCategory: "LOW" | "MEDIUM" | "HIGH";
  diabetic: boolean;
  clinicianId: string;
  thresholdsJson: string | null;
  baseline: Baseline;
}

const g = globalThis as unknown as {
  __svPatientCache?: Map<string, { ctx: PatientCtx; at: number }>;
  __svRecent?: Map<string, { vitals: Vitals; at: number }[]>;
  __svWarnDedup?: Map<string, number>;
  __svFingerprints?: Map<string, number>;
};

function patientCache(): Map<string, { ctx: PatientCtx; at: number }> {
  if (!g.__svPatientCache) g.__svPatientCache = new Map();
  return g.__svPatientCache;
}
function recentBuffer(): Map<string, { vitals: Vitals; at: number }[]> {
  if (!g.__svRecent) g.__svRecent = new Map();
  return g.__svRecent;
}
function warnDedup(): Map<string, number> {
  if (!g.__svWarnDedup) g.__svWarnDedup = new Map();
  return g.__svWarnDedup;
}

// Duplicate-delivery idempotency (R9): devices/gateways may re-send the same
// reading (retries, QoS 1-style at-least-once delivery). A fingerprint of
// patient + timestamp + values is remembered for DUP_TTL_MS; repeats are
// acknowledged (counted) but never re-classified, re-stored or re-alerted.
const DUP_TTL_MS = 30 * 60 * 1000;
const DUP_MAP_MAX = 20_000;

function fingerprintMap(): Map<string, number> {
  if (!g.__svFingerprints) g.__svFingerprints = new Map();
  return g.__svFingerprints;
}

function fingerprint(patientId: string, collectedMs: number, v: Vitals, glucose: number | null): string {
  const r = (n: number | null | undefined) => (n == null ? "n" : Math.round(n * 10) / 10);
  return `${patientId}|${collectedMs}|${r(v.heartRate)}|${r(v.spo2)}|${r(v.systolic)}|${r(v.diastolic)}|${r(v.temperature)}|${r(glucose)}`;
}

function checkDuplicate(fp: string): boolean {
  const map = fingerprintMap();
  const now = Date.now();
  for (const [k, at] of map) if (now - at > DUP_TTL_MS) map.delete(k);
  if (map.has(fp)) return true;
  map.set(fp, now);
  // hard cap for memory safety
  if (map.size > DUP_MAP_MAX) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  return false;
}

async function getPatientCtx(patientId: string): Promise<PatientCtx | null> {
  const cache = patientCache();
  const hit = cache.get(patientId);
  if (hit && Date.now() - hit.at < 30_000) return hit.ctx;
  const p = await db.patient.findUnique({
    where: { id: patientId },
    include: { thresholds: true },
  });
  if (!p) return null;
  let baseline: Baseline = { hr: 72, spo2: 97, sys: 122, dia: 76, temp: 36.6, glu: 105 };
  try {
    const stored = JSON.parse(p.baseline) as Partial<Baseline>;
    baseline = { ...baseline, ...stored };
  } catch { /* keep default */ }

  // personal rolling baseline from the last 30 minutes of GOOD readings
  const since = new Date(Date.now() - 30 * 60 * 1000);
  const recent = await db.vitalsReading.findMany({
    where: { patientId, collectedAt: { gte: since }, quality: { not: "BAD" } },
    orderBy: { collectedAt: "asc" },
    select: { heartRate: true, spo2: true, systolic: true, diastolic: true, temperature: true, glucose: true },
  });
  if (recent.length >= 4) {
    const mean = (pick: (r: (typeof recent)[number]) => number | null) => {
      const vals = recent.map(pick).filter((v): v is number => v !== null);
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    };
    baseline = {
      hr: mean((r) => r.heartRate) ?? baseline.hr,
      spo2: mean((r) => r.spo2) ?? baseline.spo2,
      sys: mean((r) => r.systolic) ?? baseline.sys,
      dia: mean((r) => r.diastolic) ?? baseline.dia,
      temp: mean((r) => r.temperature) ?? baseline.temp,
      glu: mean((r) => r.glucose) ?? baseline.glu,
    };
  }

  const ctx: PatientCtx = {
    id: p.id, mrn: p.mrn, name: p.name,
    riskCategory: p.riskCategory as PatientCtx["riskCategory"],
    diabetic: p.diabetic,
    clinicianId: p.clinicianId,
    thresholdsJson: p.thresholds ? JSON.stringify(p.thresholds) : null,
    baseline,
  };
  cache.set(patientId, { ctx, at: Date.now() });
  return ctx;
}

export function invalidatePatientCache(patientId?: string) {
  if (!patientId) patientCache().clear();
  else patientCache().delete(patientId);
}

function pushRecent(patientId: string, vitals: Vitals, at: number) {
  const buf = recentBuffer();
  const arr = buf.get(patientId) ?? [];
  arr.push({ vitals, at });
  while (arr.length > 12) arr.shift();
  buf.set(patientId, arr);
}

export interface IngestSummary {
  stored: number;
  bad: number;
  suspect: number;
  alertsCreated: number;
  /** At-least-once delivery: readings seen before within the TTL window. */
  duplicates: number;
  perReading: {
    patientId: string;
    mrn: string;
    label: Label | null;
    quality: string;
    note: string | null;
    mlConfidence: number | null;
    alertCreated: boolean;
    duplicate?: boolean;
  }[];
}

const CRITICAL_DEDUP_MS = 10 * 60 * 1000;   // same patient: max 1 open critical alert / 10 min
const WARNING_DEDUP_MS = 60 * 60 * 1000;    // same patient+type: max 1 warning alert / hour
const STALE_ALERT_MAX_MS = 10 * 60 * 1000;  // readings older than this are stored but not alerted

export interface AlertDriver {
  feature: string;
  value: string;
  detail: string;
}

export interface AlertExplanation {
  summary: string;
  drivers: AlertDriver[];
}

/**
 * Human-readable "why did this fire" evidence attached to every alert
 * (additional feature: transparent alert explanations for clinicians).
 * Combines: rule breaches (value vs limit), deviation from the patient's own
 * rolling baseline, and the ML verdict with confidence.
 */
function buildExplanation(opts: {
  vitals: Vitals;
  diabetic: boolean;
  baseline: Baseline;
  breaches: Breach[];
  modelName: string | null;
  mlLabel: string | null;
  mlConfidence: number | null;
  ruleLabel: string | null;
  label: Label;
}): AlertExplanation {
  const { vitals, diabetic, baseline, breaches, modelName, mlLabel, mlConfidence, ruleLabel, label } = opts;
  const drivers: AlertDriver[] = [];
  for (const b of breaches.slice(0, 6)) {
    drivers.push({
      feature: b.vital.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()),
      value: String(b.value),
      detail: `${b.level} ${b.kind === "HIGH" ? "above" : "below"} limit ${b.limit}`,
    });
  }
  const delta = (v: number | null | undefined, base: number, unit: string, name: string) => {
    if (v == null) return;
    const d = v - base;
    if (Math.abs(d) >= (unit === "bpm" ? 12 : unit === "%" ? 3 : unit === "°C" ? 0.9 : unit === "mg/dL" ? 40 : 12)) {
      drivers.push({ feature: name, value: `${v} ${unit}`, detail: `${d >= 0 ? "+" : ""}${d.toFixed(1)} ${unit} vs patient baseline ${base.toFixed(1)} ${unit}` });
    }
  };
  delta(vitals.heartRate, baseline.hr, "bpm", "Heart rate vs baseline");
  delta(vitals.spo2, baseline.spo2, "%", "SpO₂ vs baseline");
  delta(vitals.systolic, baseline.sys, "mmHg", "Systolic BP vs baseline");
  delta(vitals.temperature, baseline.temp, "°C", "Temperature vs baseline");
  if (diabetic) delta(vitals.glucose, baseline.glu, "mg/dL", "Glucose vs baseline");
  const verdict = modelName
    ? `ML model ${modelName} classified ${label}${mlConfidence != null ? ` (confidence ${(mlConfidence * 100).toFixed(1)}%)` : ""}; clinical rules said ${ruleLabel ?? "n/a"}`
    : `Classified ${label} by clinical rules`;
  if (drivers.length === 0) {
    drivers.push({ feature: "Model verdict", value: label, detail: "No threshold breach — classification driven by the ML model's learned pattern" });
  }
  return {
    summary: `${verdict}. ${drivers.length} contributing factor(s) listed below.`,
    drivers: drivers.slice(0, 8),
  };
}

export async function ingestReadings(readings: IncomingReading[]): Promise<IngestSummary> {
  const summary: IngestSummary = { stored: 0, bad: 0, suspect: 0, alertsCreated: 0, duplicates: 0, perReading: [] };
  const model = await getActiveModel();

  // Resolve open SENSOR_DROPOUT alerts when a device phones home again
  const patientIds = [...new Set(readings.map((r) => r.patientId))];
  for (const pid of patientIds) {
    const openDropout = await db.alert.findFirst({
      where: { patientId: pid, type: "SENSOR_DROPOUT", status: { not: "RESOLVED" } },
    });
    if (openDropout) {
      await db.alert.update({
        where: { id: openDropout.id },
        data: { status: "RESOLVED", resolvedAt: new Date(), resolvedById: null },
      });
      emitEvent("alert:update", { id: openDropout.id, status: "RESOLVED" });
    }
  }

  for (const r of readings) {
    const ctx = await getPatientCtx(r.patientId);
    if (!ctx) continue;

    const now = Date.now();
    const collectedAt = r.collectedAt ? new Date(r.collectedAt) : new Date(now);
    const delayMs = Math.max(0, now - collectedAt.getTime());

    const vitals: Vitals = {
      heartRate: r.heartRate ?? null,
      spo2: r.spo2 ?? null,
      systolic: r.systolic ?? null,
      diastolic: r.diastolic ?? null,
      temperature: r.temperature ?? null,
      glucose: ctx.diabetic ? (r.glucose ?? null) : null,
    };

    // R9 duplicate-delivery guard — identical (patient, timestamp, values)
    // within the TTL window is counted and skipped before any processing.
    const fp = fingerprint(r.patientId, collectedAt.getTime(), vitals, vitals.glucose);
    if (checkDuplicate(fp)) {
      summary.duplicates++;
      summary.perReading.push({
        patientId: r.patientId, mrn: ctx.mrn, label: null,
        quality: "DUPLICATE", note: "Duplicate delivery ignored (idempotency window)",
        mlConfidence: null, alertCreated: false, duplicate: true,
      });
      continue;
    }

    const recent = (recentBuffer().get(r.patientId) ?? []).map((x) => x.vitals);
    const q = assessQuality(vitals, recent);
    pushRecent(r.patientId, vitals, collectedAt.getTime());

    let label: Label | null = null;
    let mlLabel: string | null = null;
    let mlConfidence: number | null = null;
    let ruleLabel: string | null = null;
    let note = q.note;

    if (q.quality !== "BAD") {
      const th = effectiveThresholds(ctx.thresholdsJson ? JSON.parse(ctx.thresholdsJson) : null);
      const rule = evaluateVitals(vitals, th, ctx.diabetic);
      ruleLabel = rule.label;

      if (model) {
        const features = buildFeatures({
          current: vitals,
          baseline: ctx.baseline,
          history: (recentBuffer().get(r.patientId) ?? []).slice(-6).map((x) => ({ vitals: x.vitals, at: x.at })),
          nowMs: now,
          riskCategory: ctx.riskCategory,
          diabetic: ctx.diabetic,
        });
        const pred = model.predict(features);
        mlLabel = ["NORMAL", "WARNING", "CRITICAL"][pred.label];
        mlConfidence = Number(pred.probs[pred.label].toFixed(4));

        // Uncertainty guard: model says CRITICAL but rules say NORMAL and the
        // model is not confident → downgrade to WARNING (documented design).
        if (mlLabel === "CRITICAL" && rule.label === "NORMAL" && (mlConfidence ?? 0) < 0.75) {
          mlLabel = "WARNING";
          note = note ?? "Model-rule disagreement — downgraded to WARNING";
        }
        label = mlLabel as Label;
      } else {
        label = rule.label;
      }
    }

    const reading = await db.vitalsReading.create({
      data: {
        patientId: r.patientId,
        heartRate: vitals.heartRate, spo2: vitals.spo2,
        systolic: vitals.systolic, diastolic: vitals.diastolic,
        temperature: vitals.temperature, glucose: vitals.glucose,
        collectedAt, delayMs,
        quality: q.quality, qualityNote: note,
        label, mlLabel, mlConfidence, ruleLabel,
        source: r.source ?? "IOT_SIM",
      },
    });
    summary.stored++;
    if (q.quality === "BAD") summary.bad++;
    if (q.quality === "SUSPECT") summary.suspect++;

    // device liveness + battery
    await db.patient.update({
      where: { id: r.patientId },
      data: {
        lastSeenAt: new Date(),
        deviceStatus: "ONLINE",
        lastLabel: label,
        deviceBattery: typeof r.battery === "number" ? Math.round(r.battery) : undefined,
        deviceRssi: typeof r.rssi === "number" ? Math.round(r.rssi) : undefined,
      },
    });

    // ---------------- alert engine (only for trustworthy, fresh data) --------
    let alertCreated = false;
    const fresh = delayMs <= STALE_ALERT_MAX_MS;
    if (q.quality === "GOOD" && label && fresh) {
      if (label === "CRITICAL") {
        const openSame = await db.alert.findFirst({
          where: {
            patientId: r.patientId, severity: "CRITICAL",
            status: { in: ["OPEN", "ACKNOWLEDGED"] }, createdAt: { gte: new Date(now - CRITICAL_DEDUP_MS) },
          },
        });
        if (!openSame) {
          const ruleEval = ruleLabel ? evaluateVitals(vitals, effectiveThresholds(ctx.thresholdsJson ? JSON.parse(ctx.thresholdsJson) : null), ctx.diabetic) : null;
          const breach = pickPrimaryBreath(ruleEval?.breaches ?? []);
          const type = breach ? primaryBreachCode(breach) : "MULTI_DETERIORATION";
          const title = `${ctx.name} (${ctx.mrn}) — critical deterioration detected`;
          const message = `CRITICAL reading for patient ${ctx.mrn} at ${collectedAt.toISOString()}: ${formatVitals(vitals, ctx.diabetic)}. Classified ${label} by ${model ? model.name : "clinical rules"} (confidence ${mlConfidence ?? "n/a"}). Assigned clinician has been notified.`;
          const explanation = buildExplanation({
            vitals, diabetic: ctx.diabetic, baseline: ctx.baseline,
            breaches: ruleEval?.breaches ?? [],
            modelName: model?.name ?? null, mlLabel, mlConfidence, ruleLabel, label,
          });
          const alert = await db.alert.create({
            data: {
              patientId: r.patientId, clinicianId: ctx.clinicianId, readingId: reading.id,
              severity: "CRITICAL", type, title, message,
              payload: JSON.stringify({ vitals, label, mlLabel, ruleLabel, mlConfidence, breaches: ruleEval?.breaches ?? [], explanation }),
              trigger: model ? (mlLabel === ruleLabel ? "BOTH" : "ML") : "RULE",
            },
          });
          alertCreated = true;
          summary.alertsCreated++;
          // Simulated notification channel (R3): in production this would be an
          // email/SMS/push integration — here it is an auditable log entry.
          await audit({
            actorType: "SYSTEM", action: "CLINICIAN_NOTIFIED",
            target: `${ctx.mrn} · ${type}`,
            detail: `Simulated email/SMS notification sent to the assigned clinician for CRITICAL alert ${alert.id}`,
          });
          emitEvent("alert", serializeAlert(alert));
        }
      } else if (label === "WARNING") {
        const ruleEval = evaluateVitals(vitals, effectiveThresholds(ctx.thresholdsJson ? JSON.parse(ctx.thresholdsJson) : null), ctx.diabetic);
        const breaches = ruleEval.breaches;
        const type = pickPrimaryBreath(breaches) ? primaryBreachCode(pickPrimaryBreath(breaches)!) : "MULTI_WARNING";
        const dedupKey = `${r.patientId}:${type}`;
        const lastWarn = warnDedup().get(dedupKey) ?? 0;
        if (now - lastWarn > WARNING_DEDUP_MS) {
          const openSame = await db.alert.findFirst({
            where: { patientId: r.patientId, type, status: "OPEN", createdAt: { gte: new Date(now - WARNING_DEDUP_MS) } },
          });
          if (!openSame) {
            warnDedup().set(dedupKey, now);
            const title = `${ctx.name} (${ctx.mrn}) — warning: ${type.replaceAll("_", " ").toLowerCase()}`;
            const message = `Warning reading for patient ${ctx.mrn} at ${collectedAt.toISOString()}: ${formatVitals(vitals, ctx.diabetic)}. Classified WARNING (rule: ${ruleLabel}${mlConfidence !== null ? `, model: ${mlLabel} @ ${mlConfidence}` : ""}). Monitor closely.`;
            const explanation = buildExplanation({
              vitals, diabetic: ctx.diabetic, baseline: ctx.baseline,
              breaches,
              modelName: model?.name ?? null, mlLabel, mlConfidence, ruleLabel, label,
            });
            const alert = await db.alert.create({
              data: {
                patientId: r.patientId, clinicianId: ctx.clinicianId, readingId: reading.id,
                severity: "WARNING", type, title, message,
                payload: JSON.stringify({ vitals, label, mlLabel, ruleLabel, mlConfidence, breaches, explanation }),
                trigger: model ? (mlLabel === ruleLabel ? "BOTH" : mlLabel === "CRITICAL" ? "ML" : "RULE") : "RULE",
              },
            });
            alertCreated = true;
            summary.alertsCreated++;
            await audit({
              actorType: "SYSTEM", action: "CLINICIAN_NOTIFIED",
              target: `${ctx.mrn} · ${type}`,
              detail: `Simulated email/SMS notification sent to the assigned clinician for WARNING alert ${alert.id}`,
            });
            emitEvent("alert", serializeAlert(alert));
          }
        }
      }
    }

    summary.perReading.push({
      patientId: r.patientId, mrn: ctx.mrn, label, quality: q.quality, note,
      mlConfidence, alertCreated,
    });

    emitEvent("reading", {
      patientId: r.patientId, mrn: ctx.mrn, readingId: reading.id,
      t: collectedAt.getTime(),
      hr: vitals.heartRate, spo2: vitals.spo2, sys: vitals.systolic, dia: vitals.diastolic,
      temp: vitals.temperature, glu: vitals.glucose,
      label, quality: q.quality, delayMs,
      battery: r.battery ?? null,
    });
  }

  return summary;
}

function pickPrimaryBreath(breaches: Breach[]): Breach | null {
  const crit = breaches.find((b) => b.level === "CRITICAL");
  return crit ?? breaches[0] ?? null;
}

export function serializeAlert(a: Record<string, unknown> & { id: string; createdAt?: { toISOString?: () => string } | string }) {
  return {
    id: a.id, patientId: a.patientId, clinicianId: a.clinicianId,
    severity: a.severity, type: a.type, title: a.title, message: a.message,
    status: a.status, trigger: a.trigger,
    createdAt: typeof a.createdAt === "object" && a.createdAt && "toISOString" in a.createdAt
      ? (a.createdAt.toISOString as () => string)()
      : a.createdAt,
    payload: a.payload,
  };
}

export function requireDeviceKey(req: Request): void {
  const key = req.headers.get("x-device-key");
  if (key !== DEVICE_API_KEY) throw new HttpError(401, "Invalid device key");
}
