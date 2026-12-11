import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { audit, emitEvent } from "@/lib/bus";

export const dynamic = "force-dynamic";

/** PATCH /api/alerts/[id] — acknowledge or resolve (clinician-in-the-loop). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireClinician();
    const { id } = await params;
    const { action } = await readJson<{ action: "acknowledge" | "resolve" | "reopen" }>(req);

    const alert = await db.alert.findUnique({ where: { id } });
    if (!alert) throw new HttpError(404, "Alert not found");
    if (session.role !== "ADMIN" && alert.clinicianId !== session.id) {
      throw new HttpError(403, "This alert belongs to another clinician's patient");
    }

    const now = new Date();
    const data =
      action === "acknowledge"
        ? { status: "ACKNOWLEDGED", acknowledgedAt: now, acknowledgedById: session.id }
        : action === "resolve"
          ? { status: "RESOLVED", resolvedAt: now, resolvedById: session.id }
          : { status: "OPEN", acknowledgedAt: null, acknowledgedById: null, resolvedAt: null, resolvedById: null };

    const updated = await db.alert.update({ where: { id }, data });
    emitEvent("alert:update", { id, status: updated.status });
    await audit({
      actorType: session.role === "ADMIN" ? "ADMIN" : "CLINICIAN",
      actorId: session.id, actorName: session.name,
      action: `ALERT_${action.toUpperCase()}`, target: id,
      detail: `${alert.type} for patient ${alert.patientId}`,
    });
    return json({ alert: { id: updated.id, status: updated.status } });
  });
}
