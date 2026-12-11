// ---------------------------------------------------------------------------
// Evaluation metrics: confusion matrix, per-class precision/recall/F1, macro
// averages and accuracy — the numbers reported in the Model Lab and report.
// ---------------------------------------------------------------------------

export interface ClassMetric {
  label: "NORMAL" | "WARNING" | "CRITICAL";
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export interface Evaluation {
  confusion: number[][]; // [true][pred]
  accuracy: number;
  macroPrecision: number;
  macroRecall: number;
  macroF1: number;
  criticalRecall: number;
  perClass: ClassMetric[];
}

export function confusionMatrix(yTrue: number[], yPred: number[], k = 3): number[][] {
  const cm = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  for (let i = 0; i < yTrue.length; i++) {
    const t = yTrue[i];
    const p = yPred[i];
    if (t >= 0 && t < k && p >= 0 && p < k) cm[t][p]++;
  }
  return cm;
}

export function evaluate(yTrue: number[], yPred: number[]): Evaluation {
  const cm = confusionMatrix(yTrue, yPred, 3);
  const labels: ClassMetric["label"][] = ["NORMAL", "WARNING", "CRITICAL"];
  const total = yTrue.length || 1;
  let correct = 0;
  const perClass: ClassMetric[] = labels.map((label, k) => {
    const tp = cm[k][k];
    const fp = cm.reduce((a, row, i) => a + (i === k ? 0 : row[k]), 0);
    const fn = cm[k].reduce((a, v, j) => a + (j === k ? 0 : v), 0);
    const support = cm[k].reduce((a, v) => a + v, 0);
    correct += tp;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    return {
      label,
      precision: Number(precision.toFixed(4)),
      recall: Number(recall.toFixed(4)),
      f1: Number(f1.toFixed(4)),
      support,
    };
  });
  const macroPrecision = perClass.reduce((a, c) => a + c.precision, 0) / 3;
  const macroRecall = perClass.reduce((a, c) => a + c.recall, 0) / 3;
  const macroF1 = perClass.reduce((a, c) => a + c.f1, 0) / 3;
  return {
    confusion: cm,
    accuracy: Number((correct / total).toFixed(4)),
    macroPrecision: Number(macroPrecision.toFixed(4)),
    macroRecall: Number(macroRecall.toFixed(4)),
    macroF1: Number(macroF1.toFixed(4)),
    criticalRecall: perClass[2].recall,
    perClass,
  };
}

export interface BaselineScore {
  /** Share of test samples labelled NORMAL — the score of predicting Normal always. */
  accuracy: number;
  /** Always 0: the trivial baseline never raises a critical alert. */
  criticalRecall: number;
  macroF1: number;
}

/**
 * Degenerate "always NORMAL" classifier — the number an alarm system must beat.
 * Reported next to every model so critical-recall gains are meaningful:
 * a model that never warns scores exactly this accuracy with criticalRecall 0.
 */
export function alwaysNormalBaseline(yTrue: number[]): BaselineScore {
  const k = 3;
  const cm = confusionMatrix(yTrue, yTrue.map(() => 0), k);
  const ev = evaluate(yTrue, yTrue.map(() => 0));
  return {
    accuracy: ev.accuracy,
    criticalRecall: 0,
    macroF1: ev.macroF1,
  };
}
