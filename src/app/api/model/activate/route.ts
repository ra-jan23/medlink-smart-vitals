import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { audit, emitEvent } from "@/lib/bus";
import { invalidateModelCache } from "@/lib/ml/model-store";

export const dynamic = "force-dynamic";

/** POST /api/model/activate { runId } — choose which model serves the pipeline. */
export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireClinician();
    const { runId } = await readJson<{ runId: string }>(req);
    const run = await db.modelRun.findUnique({ where: { id: runId } });
    if (!run) throw new HttpError(404, "Model run not found");

    await db.modelRun.updateMany({ data: { isActive: false } });
    await db.modelRun.update({ where: { id: runId }, data: { isActive: true } });
    invalidateModelCache();

    await audit({
      actorType: session.role === "ADMIN" ? "ADMIN" : "CLINICIAN",
      actorId: session.id, actorName: session.name,
      action: "MODEL_ACTIVATE", target: `${run.modelName} ${run.version}`,
    });
    emitEvent("model", { action: "activated", modelName: run.modelName });
    return json({ ok: true, active: { id: run.id, modelName: run.modelName, version: run.version } });
  });
}
