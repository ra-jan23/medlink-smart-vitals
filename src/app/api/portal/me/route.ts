import { db } from "@/lib/db";
import { requirePatient } from "@/lib/auth";
import { handle, json, HttpError } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * GET /api/portal/me — the patient's OWN data only (req. 5):
 * latest vitals, 24h trend and the alerts raised about them.
 */
export async function GET() {
  return handle(async () => {
    const session = await requirePatient();
    const patient = await db.patient.findUnique({
      where: { id: session.patientId },
      include: {
        clinician: { select: { name: true, specialty: true } },
        readings: { orderBy: { collectedAt: "desc" }, take: 72 },
      },
    });
    if (!patient) throw new HttpError(404, "Patient not found");

    const alerts = await db.alert.findMany({
      where: { patientId: patient.id },
      orderBy: { createdAt: "desc" },
      take: 12,
    });

    return json({
      patient: {
        mrn: patient.mrn, name: patient.name, ageYears: patient.ageYears, sex: patient.sex,
        riskCategory: patient.riskCategory,
        conditions: JSON.parse(patient.conditions || "[]") as string[],
        diabetic: patient.diabetic,
        clinicianName: patient.clinician.name,
        clinicianSpecialty: patient.clinician.specialty,
        deviceStatus: patient.deviceStatus, deviceBattery: patient.deviceBattery,
        lastSeenAt: patient.lastSeenAt?.toISOString() ?? null,
      },
      series: patient.readings.map((r) => ({
        t: r.collectedAt.getTime(),
        hr: r.heartRate, spo2: r.spo2, sys: r.systolic, dia: r.diastolic,
        temp: r.temperature, glu: r.glucose, label: r.label, quality: r.quality,
      })).reverse(),
      latest: patient.readings[0] ? {
        t: patient.readings[0].collectedAt.getTime(),
        hr: patient.readings[0].heartRate, spo2: patient.readings[0].spo2,
        sys: patient.readings[0].systolic, dia: patient.readings[0].diastolic,
        temp: patient.readings[0].temperature, glu: patient.readings[0].glucose,
      } : null,
      alerts: alerts.map((a) => ({
        id: a.id, severity: a.severity, title: a.title,
        // patients see a reassurance summary, not the full clinical message
        summary: a.severity === "INFO"
          ? "Your monitoring device could not be reached for a while. Your care team has been informed."
          : "Your care team was automatically notified of a reading that needed review. They will contact you if anything is needed.",
        createdAt: a.createdAt.toISOString(),
        status: a.status,
      })),
    });
  });
}
