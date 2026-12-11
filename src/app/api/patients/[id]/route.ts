import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/bus";
import { invalidatePatientCache } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

async function getScopedPatient(id: string, clinicianId: string, role: string) {
  const patient = await db.patient.findUnique({
    where: { id },
    include: { clinician: { select: { name: true, email: true, specialty: true } }, thresholds: true },
  });
  if (!patient) throw new HttpError(404, "Patient not found");
  if (role !== "ADMIN" && patient.clinicianId !== clinicianId) {
    throw new HttpError(403, "This patient is not assigned to you (access-controlled, req. 5)");
  }
  return patient;
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireClinician();
    const { id } = await params;
    const p = await getScopedPatient(id, session.id, session.role);

    const [alerts, recentReadings] = await Promise.all([
      db.alert.findMany({
        where: { patientId: id },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: { clinician: { select: { name: true } } },
      }),
      db.vitalsReading.findMany({ where: { patientId: id }, orderBy: { collectedAt: "desc" }, take: 1 }),
    ]);

    return json({
      patient: {
        id: p.id, mrn: p.mrn, name: p.name, ageYears: p.ageYears, sex: p.sex,
        riskCategory: p.riskCategory,
        conditions: JSON.parse(p.conditions || "[]") as string[],
        diabetic: p.diabetic,
        clinicianId: p.clinicianId, clinicianName: p.clinician.name,
        clinicianEmail: p.clinician.email, clinicianSpecialty: p.clinician.specialty,
        deviceStatus: p.deviceStatus, deviceBattery: p.deviceBattery, deviceRssi: p.deviceRssi,
        lastSeenAt: p.lastSeenAt?.toISOString() ?? null, lastLabel: p.lastLabel,
        portalCode: p.portalCode,
        baseline: JSON.parse(p.baseline || "{}"),
      },
      thresholds: p.thresholds ? {
        hrMin: p.thresholds.hrMin, hrMax: p.thresholds.hrMax,
        spo2Min: p.thresholds.spo2Min, sysMin: p.thresholds.sysMin, sysMax: p.thresholds.sysMax,
        diasMax: p.thresholds.diasMax, tempMin: p.thresholds.tempMin, tempMax: p.thresholds.tempMax,
        glucoseMin: p.thresholds.glucoseMin, glucoseMax: p.thresholds.glucoseMax,
        updatedAt: p.thresholds.updatedAt?.toISOString() ?? null,
      } : null,
      alerts: alerts.map((a) => ({
        id: a.id, severity: a.severity, type: a.type, title: a.title, message: a.message,
        status: a.status, trigger: a.trigger, createdAt: a.createdAt.toISOString(),
        acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null, resolvedAt: a.resolvedAt?.toISOString() ?? null,
        clinicianName: a.clinician.name,
      })),
      latest: recentReadings[0] ? {
        t: recentReadings[0].collectedAt.getTime(),
        hr: recentReadings[0].heartRate, spo2: recentReadings[0].spo2,
        sys: recentReadings[0].systolic, dia: recentReadings[0].diastolic,
        temp: recentReadings[0].temperature, glu: recentReadings[0].glucose,
        label: recentReadings[0].label, quality: recentReadings[0].quality,
        qualityNote: recentReadings[0].qualityNote, delayMs: recentReadings[0].delayMs,
        mlLabel: recentReadings[0].mlLabel, mlConfidence: recentReadings[0].mlConfidence,
        ruleLabel: recentReadings[0].ruleLabel,
      } : null,
    });
  });
}

/** PATCH — admin edits risk category / assignment / demographics. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireClinician();
    if (session.role !== "ADMIN") throw new HttpError(403, "Only administrators can edit patients");
    const { id } = await params;
    await getScopedPatient(id, session.id, session.role);
    const body = await readJson<{
      riskCategory?: "LOW" | "MEDIUM" | "HIGH";
      clinicianId?: string;
      conditions?: string[];
      ageYears?: number;
    }>(req);

    const data: Record<string, unknown> = {};
    if (body.riskCategory) data.riskCategory = body.riskCategory;
    if (body.clinicianId) {
      const c = await db.clinician.findUnique({ where: { id: body.clinicianId } });
      if (!c) throw new HttpError(404, "Target clinician not found");
      data.clinicianId = body.clinicianId;
    }
    if (body.conditions) data.conditions = JSON.stringify(body.conditions);
    if (body.ageYears) data.ageYears = body.ageYears;

    const patient = await db.patient.update({ where: { id }, data });
    invalidatePatientCache(id);
    await audit({ actorType: "ADMIN", actorId: session.id, actorName: session.name, action: "PATIENT_UPDATE", target: patient.mrn, detail: JSON.stringify(body) });
    return json({ ok: true });
  });
}
