import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { audit, emitEvent } from "@/lib/bus";
import { trainAndEvaluate, evaluateRules, getActiveModel, invalidateModelCache, TRAINABLE_MODELS, type MetricsPayload } from "@/lib/ml/model-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/model/train — list previous runs + active model. */
export async function GET() {
  return handle(async () => {
    await requireClinician();
    const runs = await db.modelRun.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
    const active = await db.modelRun.findFirst({ where: { isActive: true } });
    return json({
      activeRunId: active?.id ?? null,
      runs: runs.map((r) => ({
        id: r.id, modelName: r.modelName, version: r.version, samples: r.samples,
        isActive: r.isActive, trainSeconds: r.trainSeconds,
        metrics: JSON.parse(r.metrics || "{}") as MetricsPayload,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  });
}

/** POST /api/model/train { modelName } — train + evaluate, stored as a new run. */
export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireClinician();
    const { modelName } = await readJson<{ modelName: "RULES" | "LOGREG" | "MLP" | "FOREST" }>(req);
    if (!["RULES", ...TRAINABLE_MODELS].includes(modelName)) throw new HttpError(400, "Unknown model name");

    const t0 = Date.now();
    if (modelName === "RULES") {
      const metrics = await evaluateRules();
      const run = await db.modelRun.create({
        data: {
          modelName: "RULES", version: `v${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`,
          samples: metrics.testSize, metrics: JSON.stringify(metrics), trainSeconds: (Date.now() - t0) / 1000,
        },
      });
      await audit({ actorType: session.role === "ADMIN" ? "ADMIN" : "CLINICIAN", actorId: session.id, actorName: session.name, action: "MODEL_TRAIN", target: "RULES" });
      return json({ runId: run.id, modelName, metrics, trainSeconds: (Date.now() - t0) / 1000, sizeKB: 0 });
    }

    const result = await trainAndEvaluate(modelName);
    invalidateModelCache();
    await audit({ actorType: session.role === "ADMIN" ? "ADMIN" : "CLINICIAN", actorId: session.id, actorName: session.name, action: "MODEL_TRAIN", target: modelName, detail: `macroF1=${result.metrics.evaluation.macroF1} criticalRecall=${result.metrics.evaluation.criticalRecall}` });
    emitEvent("model", { action: "trained", modelName });
    return json(result);
  });
}
