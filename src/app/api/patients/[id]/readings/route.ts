import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json, HttpError } from "@/lib/api";

export const dynamic = "force-dynamic";

/** GET /api/patients/[id]/readings?hours=24 — historical trend data (req. 6 & 8). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireClinician();
    const { id } = await params;
    const patient = await db.patient.findUnique({ where: { id }, select: { clinicianId: true, diabetic: true } });
    if (!patient) throw new HttpError(404, "Patient not found");
    if (session.role !== "ADMIN" && patient.clinicianId !== session.id) {
      throw new HttpError(403, "This patient is not assigned to you");
    }

    const url = new URL(req.url);
    const hours = Math.min(72, Math.max(1, Number(url.searchParams.get("hours") ?? 24)));
    const since = new Date(Date.now() - hours * 3600_000);

    const readings = await db.vitalsReading.findMany({
      where: { patientId: id, collectedAt: { gte: since } },
      orderBy: { collectedAt: "asc" },
      select: {
        collectedAt: true, heartRate: true, spo2: true, systolic: true, diastolic: true,
        temperature: true, glucose: true, label: true, quality: true, qualityNote: true,
        mlLabel: true, mlConfidence: true, ruleLabel: true, delayMs: true,
      },
    });

    return json({
      readings: readings.map((r) => ({
        t: r.collectedAt.getTime(),
        hr: r.heartRate, spo2: r.spo2, sys: r.systolic, dia: r.diastolic,
        temp: r.temperature, glu: r.glucose,
        label: r.label, quality: r.quality, qualityNote: r.qualityNote,
        mlLabel: r.mlLabel, mlConfidence: r.mlConfidence, ruleLabel: r.ruleLabel,
        delayMs: r.delayMs,
      })),
    });
  });
}
