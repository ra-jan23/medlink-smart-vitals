import { db } from "@/lib/db";
import { evaluateVitals, type Label, type Thresholds, type Vitals } from "@/lib/clinical";
import { buildFeatures, type Baseline } from "@/lib/ml/features";
import { generateDataset, encodeLabel, decodeLabel, classDistribution, type Dataset } from "@/lib/ml/synth";
import { trainLogReg, predictLinear, linearContributions, type LinearModel } from "@/lib/ml/logreg";
import { trainMLP, predictMLP, modelSizeKB, type MLPModel } from "@/lib/ml/mlp";
import { trainForest, predictForest, forestSizeKB, type ForestModel } from "@/lib/ml/forest";
import { evaluate, alwaysNormalBaseline, type Evaluation, type BaselineScore } from "@/lib/ml/metrics";

// ---------------------------------------------------------------------------
// Model registry: trains, evaluates, persists and activates models.
// The pipeline always uses the ACTIVE ModelRun (fallback: clinical rules).
// Evaluation is PATIENT-WISE (test patients unseen in training) and every
// result reports the "always NORMAL" degenerate baseline for context.
// ---------------------------------------------------------------------------

export type ModelName = "RULES" | "LOGREG" | "MLP" | "FOREST";
export const TRAINABLE_MODELS: Exclude<ModelName, "RULES">[] = ["LOGREG", "MLP", "FOREST"];

export interface MetricsPayload {
  evaluation: Evaluation;
  classDistribution: { normal: number; warning: number; critical: number };
  trainSize: number;
  testSize: number;
  losses?: number[];
  avgInferenceMs?: number;
  /** Degenerate always-NORMAL baseline on the SAME test set — models must beat this. */
  baseline?: BaselineScore;
  /** Split description (patient-wise hold-out, counts). */
  split?: Dataset["split"];
}

export interface LoadedModel {
  name: "LOGREG" | "MLP" | "FOREST";
  runId: string;
  version: string;
  predict: (x: number[]) => { probs: number[]; label: number };
  linear?: LinearModel;
}

const g = globalThis as unknown as { __svModel?: LoadedModel | null };

export function invalidateModelCache() {
  g.__svModel = null;
}

/** Rule baseline evaluated directly on raw vitals. */
export function rulePredict(vitals: Vitals, th: Thresholds, diabetic: boolean): { label: Label; probs: number[] } {
  const r = evaluateVitals(vitals, th, diabetic);
  // pseudo-probabilities from breach counts (for display only)
  const warnCount = r.breaches.filter((b) => b.level === "WARNING").length;
  const critCount = r.breaches.filter((b) => b.level === "CRITICAL").length;
  const pCrit = Math.min(0.99, 0.45 * critCount + 0.15 * warnCount);
  const pWarn = critCount > 0 ? Math.min(1 - pCrit, 0.4 + 0.1 * warnCount) : Math.min(0.9, 0.2 + 0.2 * warnCount);
  const pNorm = Math.max(0.01, 1 - pCrit - pWarn);
  const probs = [pNorm, pWarn, pCrit];
  return { label: r.label, probs };
}

/** Loads (and caches) the active ML model. Returns null if none active. */
export async function getActiveModel(): Promise<LoadedModel | null> {
  if (g.__svModel !== undefined && g.__svModel !== null) return g.__svModel;
  try {
    const run = await db.modelRun.findFirst({ where: { isActive: true, modelName: { in: ["LOGREG", "MLP", "FOREST"] } } });
    if (!run || !run.artifact) return null;
    const art = JSON.parse(run.artifact);
    if (art.kind === "LOGREG") {
      const linear = art as LinearModel;
      g.__svModel = {
        name: "LOGREG", runId: run.id, version: run.version,
        predict: (x) => predictLinear(linear, x),
        linear,
      };
    } else if (art.kind === "MLP") {
      const mlp = art as MLPModel;
      g.__svModel = {
        name: "MLP", runId: run.id, version: run.version,
        predict: (x) => predictMLP(mlp, x),
      };
    } else if (art.kind === "FOREST") {
      const forest = art as ForestModel;
      g.__svModel = {
        name: "FOREST", runId: run.id, version: run.version,
        predict: (x) => predictForest(forest, x),
      };
    } else {
      return null;
    }
    return g.__svModel ?? null;
  } catch (e) {
    console.error("[model-store] failed to load model:", e);
    return null;
  }
}

async function measureInference(samples: { features: number[] }[], model: LoadedModel): Promise<number> {
  const slice = samples.slice(0, 500);
  const t0 = performance.now();
  for (const s of slice) model.predict(s.features);
  return Number(((performance.now() - t0) / Math.max(slice.length, 1)).toFixed(4));
}

export interface TrainResult {
  runId: string;
  modelName: ModelName;
  metrics: MetricsPayload;
  trainSeconds: number;
  sizeKB: number;
}

/** Trains + evaluates one model type and stores it as an (inactive) run. */
export async function trainAndEvaluate(name: Exclude<ModelName, "RULES">, seed?: number): Promise<TrainResult> {
  const ds: Dataset = generateDataset({ seed: seed ?? Math.floor(Date.now() / 60000) });
  const yTest = ds.test.map((s) => encodeLabel(s.label));
  const yTrain = ds.train.map((s) => encodeLabel(s.label));
  const dist = classDistribution(ds.samples.map((s) => s.label));
  const baseline = alwaysNormalBaseline(yTest);
  const split = ds.split;

  if (name === "LOGREG") {
    const { model, losses, trainSeconds } = trainLogReg(
      ds.train.map((s) => s.features), yTrain, { epochs: 500, lr: 0.9, l2: 3e-5 },
    );
    const loaded: LoadedModel = { name, runId: "tmp", version: "tmp", predict: (x) => predictLinear(model, x), linear: model };
    const avgMs = await measureInference(ds.test, loaded);
    const evaln = evaluate(yTest, ds.test.map((s) => predictLinear(model, s.features).label));
    const metrics: MetricsPayload = {
      evaluation: evaln, classDistribution: dist,
      trainSize: ds.train.length, testSize: ds.test.length, losses, avgInferenceMs: avgMs,
      baseline, split,
    };
    const run = await db.modelRun.create({
      data: {
        modelName: name, version: `v${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`,
        samples: ds.train.length, metrics: JSON.stringify(metrics),
        artifact: JSON.stringify(model), trainSeconds,
      },
    });
    return { runId: run.id, modelName: name, metrics, trainSeconds, sizeKB: modelSizeKB(model) };
  }

  if (name === "FOREST") {
    const cap = 20000;
    const trainX = ds.train.slice(0, cap).map((s) => s.features);
    const trainY = yTrain.slice(0, cap);
    const { model, trainSeconds } = trainForest(trainX, trainY, { trees: 24, maxDepth: 7, minLeaf: 8, bins: 12, seed: 42 });
    const loaded: LoadedModel = { name, runId: "tmp", version: "tmp", predict: (x) => predictForest(model, x) };
    const avgMs = await measureInference(ds.test, loaded);
    const evaln = evaluate(yTest, ds.test.map((s) => predictForest(model, s.features).label));
    const metrics: MetricsPayload = {
      evaluation: evaln, classDistribution: dist,
      trainSize: trainX.length, testSize: ds.test.length, avgInferenceMs: avgMs,
      baseline, split,
    };
    const run = await db.modelRun.create({
      data: {
        modelName: name, version: `v${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`,
        samples: trainX.length, metrics: JSON.stringify(metrics),
        artifact: JSON.stringify(model), trainSeconds,
      },
    });
    return { runId: run.id, modelName: name, metrics, trainSeconds, sizeKB: forestSizeKB(model) };
  }

  // MLP
  const cap = 9000;
  const trainX = ds.train.slice(0, cap).map((s) => s.features);
  const trainY = yTrain.slice(0, cap);
  const { model, losses, trainSeconds } = trainMLP(trainX, trainY, { hidden: [24, 12], epochs: 45, lr: 0.05, batch: 128 });
  const loaded: LoadedModel = { name, runId: "tmp", version: "tmp", predict: (x) => predictMLP(model, x) };
  const avgMs = await measureInference(ds.test, loaded);
  const evaln = evaluate(yTest, ds.test.map((s) => predictMLP(model, s.features).label));
  const metrics: MetricsPayload = {
    evaluation: evaln, classDistribution: dist,
    trainSize: trainX.length, testSize: ds.test.length, losses, avgInferenceMs: avgMs,
    baseline, split,
  };
  const run = await db.modelRun.create({
    data: {
      modelName: name, version: `v${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`,
      samples: trainX.length, metrics: JSON.stringify(metrics),
      artifact: JSON.stringify({ ...model, layers: model.layers.map((l) => ({ W: Array.from(l.W), b: Array.from(l.b), inDim: l.inDim, outDim: l.outDim })) }),
      trainSeconds,
    },
  });
  return { runId: run.id, modelName: name, metrics, trainSeconds, sizeKB: modelSizeKB(model) };
}

/** Evaluates the deterministic clinical-rule baseline on a fresh test set. */
export async function evaluateRules(seed?: number): Promise<MetricsPayload> {
  const ds = generateDataset({ seed: seed ?? Math.floor(Date.now() / 60000) });
  const yTest = ds.test.map((s) => encodeLabel(s.label));
  const preds = ds.test.map((s) => {
    const th = { ...{ hrMin: 50, hrMax: 110, spo2Min: 93, sysMin: 100, sysMax: 160, diasMax: 95, tempMin: 36.0, tempMax: 38.0, glucoseMin: 70, glucoseMax: 180 } };
    return encodeLabel(rulePredict(s.vitals, th as Thresholds, s.diabetic).label);
  });
  const dist = classDistribution(ds.samples.map((s) => s.label));
  return {
    evaluation: evaluate(yTest, preds),
    classDistribution: dist,
    trainSize: ds.train.length,
    testSize: ds.test.length,
    baseline: alwaysNormalBaseline(yTest),
    split: ds.split,
  };
}

export async function activateRun(runId: string) {
  const run = await db.modelRun.findUnique({ where: { id: runId } });
  if (!run) throw new Error("Run not found");
  await db.modelRun.updateMany({ data: { isActive: false } });
  await db.modelRun.update({ where: { id: runId }, data: { isActive: true } });
  invalidateModelCache();
}

/** Playground prediction with per-feature explanation (logreg only). */
export async function explainPrediction(
  vitals: Vitals, baseline: Baseline, risk: "LOW" | "MEDIUM" | "HIGH", diabetic: boolean,
) {
  const features = buildFeatures({
    current: vitals, baseline, history: [], nowMs: Date.now(), riskCategory: risk, diabetic,
  });
  const model = await getActiveModel();
  const rule = rulePredict(vitals, { hrMin: 50, hrMax: 110, spo2Min: 93, sysMin: 100, sysMax: 160, diasMax: 95, tempMin: 36.0, tempMax: 38.0, glucoseMin: 70, glucoseMax: 180 } as Thresholds, diabetic);

  if (!model) {
    return { modelName: "RULES" as const, probs: rule.probs, label: rule.label, ruleLabel: rule.label, explanation: null };
  }
  const { probs, label } = model.predict(features);
  let explanation: { feature: string; contribution: number }[] | null = null;
  if (model.linear) {
    const contributions = linearContributions(model.linear, features, label);
    explanation = contributions
      .map((c, j) => ({ feature: FEATURE_NAME[j], contribution: Number(c.toFixed(3)) }))
      .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
      .slice(0, 5);
  }
  return {
    modelName: model.name,
    probs, label: decodeLabel(label),
    ruleLabel: rule.label,
    explanation,
  };
}

const FEATURE_NAME = [
  "Heart rate", "SpO2", "Systolic BP", "Diastolic BP", "Temperature", "Glucose",
  "HR missing", "SpO2 missing", "BP missing", "Temp missing", "Glucose missing",
  "Mean arterial pressure", "Pulse pressure", "Shock index", "Temp deviation",
  "Δ HR vs baseline", "Δ SpO2 vs baseline", "Δ Systolic vs baseline", "Δ Temp vs baseline",
  "HR slope /min", "SpO2 slope /min", "Temp slope /min",
  "Risk: low", "Risk: medium", "Risk: high",
];
