import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json } from "@/lib/api";

export const dynamic = "force-dynamic";

/** GET /api/alerts?status=&severity=&patientId=&hours= — scoped alert feed. */
export async function GET(req: Request) {
  return handle(async () => {
    const session = await requireClinician();
    const url = new URL(req.url);
    const status = url.searchParams.get("status");
    const severity = url.searchParams.get("severity");
    const patientId = url.searchParams.get("patientId");
    const hours = Number(url.searchParams.get("hours") ?? 72);

    const where: Record<string, unknown> = {
      createdAt: { gte: new Date(Date.now() - Math.min(720, Math.max(1, hours)) * 3600_000) },
    };
    if (session.role !== "ADMIN") where.clinicianId = session.id;
    if (status && status !== "ALL") where.status = status;
    if (severity && severity !== "ALL") where.severity = severity;
    if (patientId) where.patientId = patientId;

    const [alerts, counts] = await Promise.all([
      db.alert.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 200,
        include: {
          patient: { select: { name: true, mrn: true, riskCategory: true } },
          clinician: { select: { name: true } },
        },
      }),
      db.alert.groupBy({
        by: ["status", "severity"],
        where: session.role === "ADMIN" ? {} : { clinicianId: session.id },
        _count: { _all: true },
      }),
    ]);

    const summary = { open: 0, acknowledged: 0, resolved: 0, criticalOpen: 0, warningOpen: 0, infoOpen: 0 };
    for (const c of counts) {
      const n = c._count._all;
      if (c.status === "OPEN") {
        summary.open += n;
        if (c.severity === "CRITICAL") summary.criticalOpen += n;
        if (c.severity === "WARNING") summary.warningOpen += n;
        if (c.severity === "INFO") summary.infoOpen += n;
      }
      if (c.status === "ACKNOWLEDGED") summary.acknowledged += n;
      if (c.status === "RESOLVED") summary.resolved += n;
    }

    return json({
      summary,
      alerts: alerts.map((a) => ({
        id: a.id, patientId: a.patientId,
        patientName: a.patient.name, patientMrn: a.patient.mrn, patientRisk: a.patient.riskCategory,
        severity: a.severity, type: a.type, title: a.title, message: a.message,
        status: a.status, trigger: a.trigger, createdAt: a.createdAt.toISOString(),
        payload: a.payload,
        acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null,
        resolvedAt: a.resolvedAt?.toISOString() ?? null,
        clinicianName: a.clinician.name,
      })),
    });
  });
}
