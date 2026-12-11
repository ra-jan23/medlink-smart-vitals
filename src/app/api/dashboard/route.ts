import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json } from "@/lib/api";
import { startWatchdog } from "@/lib/watchdog";

export const dynamic = "force-dynamic";

interface SeriesPoint {
  t: number; hr: number | null; spo2: number | null; sys: number | null;
  dia: number | null; temp: number | null; glu: number | null;
  label: string | null; quality: string;
}

/** GET /api/dashboard — bootstrap payload for the clinician dashboard. */
export async function GET() {
  return handle(async () => {
    const session = await requireClinician();
    startWatchdog();

    const where = session.role === "ADMIN" ? {} : { clinicianId: session.id };
    const patients = await db.patient.findMany({
      where,
      include: {
        clinician: { select: { name: true } },
        alerts: { where: { status: { in: ["OPEN", "ACKNOWLEDGED"] } }, select: { severity: true } },
        readings: { orderBy: { collectedAt: "desc" }, take: 40 },
      },
      orderBy: { mrn: "asc" },
    });

    const alertWhere: Record<string, unknown> = session.role === "ADMIN" ? {} : { clinicianId: session.id };
    const [recentAlerts, openCount, readingsLastHour, qualityCounts, activeModel] = await Promise.all([
      db.alert.findMany({
        where: alertWhere,
        orderBy: { createdAt: "desc" },
        take: 30,
        include: { patient: { select: { name: true, mrn: true } } },
      }),
      db.alert.count({ where: { ...alertWhere, status: "OPEN" } }),
      db.vitalsReading.count({ where: { receivedAt: { gte: new Date(Date.now() - 3600_000) }, patient: { is: where } } }),
      db.vitalsReading.groupBy({
        by: ["quality"],
        where: { receivedAt: { gte: new Date(Date.now() - 3600_000) }, patient: { is: where } },
        _count: { _all: true },
      }),
      db.modelRun.findFirst({ where: { isActive: true }, orderBy: { createdAt: "desc" } }),
    ]);

    const now = Date.now();
    const seriesByPatient: Record<string, SeriesPoint[]> = {};
    for (const p of patients) {
      seriesByPatient[p.id] = p.readings.map((r) => ({
        t: r.collectedAt.getTime(),
        hr: r.heartRate, spo2: r.spo2, sys: r.systolic, dia: r.diastolic,
        temp: r.temperature, glu: r.glucose, label: r.label, quality: r.quality,
      })).reverse();
    }

    const totalQ = qualityCounts.reduce((a, q) => a + q._count._all, 0) || 1;
    const goodQ = qualityCounts.find((q) => q.quality === "GOOD")?._count._all ?? 0;

    return json({
      kpis: {
        patients: patients.length,
        onlineDevices: patients.filter((p) => p.deviceStatus === "ONLINE").length,
        staleDevices: patients.filter((p) => p.deviceStatus !== "ONLINE").length,
        openAlerts: openCount,
        criticalOpen: patients.reduce((a, p) => a + p.alerts.filter((x) => x.severity === "CRITICAL").length, 0),
        readingsLastHour,
        dataQualityPct: Number(((goodQ / totalQ) * 100).toFixed(1)),
        activeModel: activeModel ? `${activeModel.modelName} ${activeModel.version}` : "clinical rules",
      },
      patients: patients.map((p) => ({
        id: p.id, mrn: p.mrn, name: p.name, ageYears: p.ageYears, sex: p.sex,
        riskCategory: p.riskCategory,
        conditions: JSON.parse(p.conditions || "[]") as string[],
        diabetic: p.diabetic,
        clinicianName: p.clinician.name,
        deviceStatus: p.deviceStatus, deviceBattery: p.deviceBattery,
        lastSeenAt: p.lastSeenAt?.toISOString() ?? null,
        lastLabel: p.lastLabel,
        openAlerts: p.alerts.length,
        criticalOpen: p.alerts.filter((a) => a.severity === "CRITICAL").length,
        latest: p.readings[0] ? {
          t: p.readings[0].collectedAt.getTime(),
          hr: p.readings[0].heartRate, spo2: p.readings[0].spo2,
          sys: p.readings[0].systolic, dia: p.readings[0].diastolic,
          temp: p.readings[0].temperature, glu: p.readings[0].glucose,
          quality: p.readings[0].quality, qualityNote: p.readings[0].qualityNote,
          delayMs: p.readings[0].delayMs,
        } : null,
      })),
      series: seriesByPatient,
      recentAlerts: recentAlerts.map((a) => ({
        id: a.id, patientId: a.patientId, patientName: a.patient.name, patientMrn: a.patient.mrn,
        severity: a.severity, type: a.type, title: a.title, message: a.message,
        status: a.status, trigger: a.trigger, createdAt: a.createdAt.toISOString(),
        payload: a.payload,
      })),
      serverTime: now,
    });
  });
}
