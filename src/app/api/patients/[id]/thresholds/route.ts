import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/bus";
import { invalidatePatientCache } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireClinician();
    const { id } = await params;
    const patient = await db.patient.findUnique({
      where: { id }, include: { thresholds: true },
    });
    if (!patient) throw new HttpError(404, "Patient not found");
    if (session.role !== "ADMIN" && patient.clinicianId !== session.id) {
      throw new HttpError(403, "This patient is not assigned to you");
    }
    return json({ thresholds: patient.thresholds });
  });
}

/** PUT — clinicians configure alert thresholds per patient (req. 10). */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireClinician();
    const { id } = await params;
    const patient = await db.patient.findUnique({ where: { id }, include: { thresholds: true } });
    if (!patient) throw new HttpError(404, "Patient not found");
    if (session.role !== "ADMIN" && patient.clinicianId !== session.id) {
      throw new HttpError(403, "This patient is not assigned to you");
    }

    const body = await readJson<Record<string, number | null>>(req);
    const allowed = ["hrMin", "hrMax", "spo2Min", "sysMin", "sysMax", "diasMax", "tempMin", "tempMax", "glucoseMin", "glucoseMax"] as const;
    const data: Record<string, number | null> = {};
    for (const key of allowed) {
      if (key in body) {
        const v = body[key];
        if (v !== null && (typeof v !== "number" || Number.isNaN(v) || v <= 0)) {
          throw new HttpError(400, `Invalid value for ${key}`);
        }
        data[key] = v;
      }
    }
    if (Object.keys(data).length === 0) throw new HttpError(400, "No threshold fields provided");

    const changes: Record<string, { from: number | null; to: number | null }> = {};
    const before = patient.thresholds;
    for (const [k, v] of Object.entries(data)) {
      const prev = before ? (before as unknown as Record<string, number | null>)[k] : null;
      if (prev !== v) changes[k] = { from: prev ?? null, to: v };
    }

    const thresholds = await db.patientThreshold.upsert({
      where: { patientId: id },
      create: { patientId: id, ...data },
      update: { ...data, updatedById: session.id },
    });

    await db.thresholdEdit.create({
      data: {
        thresholdId: thresholds.id,
        changedById: session.id,
        changes: JSON.stringify(changes),
      },
    });
    invalidatePatientCache(id);
    await audit({
      actorType: session.role === "ADMIN" ? "ADMIN" : "CLINICIAN",
      actorId: session.id, actorName: session.name,
      action: "THRESHOLD_UPDATE", target: patient.mrn,
      detail: JSON.stringify(changes),
    });

    return json({ thresholds });
  });
}
