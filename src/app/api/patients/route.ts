import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/bus";
import { invalidatePatientCache } from "@/lib/pipeline";
import { DEFAULT_THRESHOLDS } from "@/lib/clinical";

export const dynamic = "force-dynamic";

/** GET /api/patients — scoped: clinicians see only their own patients (req. 5). */
export async function GET() {
  return handle(async () => {
    const session = await requireClinician();
    const where = session.role === "ADMIN" ? {} : { clinicianId: session.id };
    const patients = await db.patient.findMany({
      where,
      include: {
        clinician: { select: { name: true } },
        thresholds: true,
        alerts: { where: { status: { in: ["OPEN", "ACKNOWLEDGED"] } }, select: { id: true, severity: true } },
        readings: { orderBy: { collectedAt: "desc" }, take: 40 },
      },
      orderBy: { mrn: "asc" },
    });

    const now = Date.now();
    return json({
      patients: patients.map((p) => ({
        id: p.id, mrn: p.mrn, name: p.name, ageYears: p.ageYears, sex: p.sex,
        riskCategory: p.riskCategory,
        conditions: JSON.parse(p.conditions || "[]") as string[],
        diabetic: p.diabetic,
        clinicianId: p.clinicianId, clinicianName: p.clinician.name,
        deviceStatus: p.deviceStatus, deviceBattery: p.deviceBattery, deviceRssi: p.deviceRssi,
        lastSeenAt: p.lastSeenAt?.toISOString() ?? null,
        lastLabel: p.lastLabel,
        openAlerts: p.alerts.length,
        criticalOpen: p.alerts.filter((a) => a.severity === "CRITICAL").length,
        thresholds: p.thresholds ? {
          hrMin: p.thresholds.hrMin, hrMax: p.thresholds.hrMax,
          spo2Min: p.thresholds.spo2Min, sysMin: p.thresholds.sysMin, sysMax: p.thresholds.sysMax,
          diasMax: p.thresholds.diasMax, tempMin: p.thresholds.tempMin, tempMax: p.thresholds.tempMax,
          glucoseMin: p.thresholds.glucoseMin, glucoseMax: p.thresholds.glucoseMax,
        } : null,
        series: p.readings.map((r) => ({
          t: r.collectedAt.getTime(),
          hr: r.heartRate, spo2: r.spo2, sys: r.systolic, dia: r.diastolic,
          temp: r.temperature, glu: r.glucose,
          label: r.label, quality: r.quality,
        })).reverse(),
        stale: !p.lastSeenAt || now - p.lastSeenAt.getTime() > 60_000,
      })),
    });
  });
}

/** POST /api/patients — admin creates a patient. */
export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireClinician();
    if (session.role !== "ADMIN") throw new HttpError(403, "Only administrators can add patients");
    const body = await readJson<{
      name: string; ageYears: number; sex: "F" | "M";
      riskCategory: "LOW" | "MEDIUM" | "HIGH";
      conditions?: string[]; diabetic?: boolean; clinicianId: string;
      baseline?: Partial<{ hr: number; spo2: number; sys: number; dia: number; temp: number; glu: number }>;
    }>(req);

    if (!body.name || !body.ageYears || !body.clinicianId) throw new HttpError(400, "name, ageYears and clinicianId are required");
    const clinician = await db.clinician.findUnique({ where: { id: body.clinicianId } });
    if (!clinician) throw new HttpError(404, "Clinician not found");

    const count = await db.patient.count();
    const mrn = `SV-${1001 + count}`;
    const baseline = { hr: 72, spo2: 97, sys: 124, dia: 78, temp: 36.6, glu: 105, ...body.baseline };

    const patient = await db.patient.create({
      data: {
        mrn, name: body.name, ageYears: body.ageYears, sex: body.sex ?? "F",
        riskCategory: body.riskCategory ?? "MEDIUM",
        conditions: JSON.stringify(body.conditions ?? []),
        diabetic: body.diabetic ?? false,
        portalCode: String(Math.floor(100000 + Math.random() * 900000)),
        baseline: JSON.stringify(baseline),
        clinicianId: body.clinicianId,
      },
    });
    await db.patientThreshold.create({ data: { patientId: patient.id, ...DEFAULT_THRESHOLDS } });
    invalidatePatientCache(patient.id);
    await audit({ actorType: "ADMIN", actorId: session.id, actorName: session.name, action: "PATIENT_CREATE", target: mrn, detail: JSON.stringify(body) });
    return json({ patient }, 201);
  });
}
