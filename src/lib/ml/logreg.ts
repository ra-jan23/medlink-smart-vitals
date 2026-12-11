import { N_FEATURES } from "@/lib/ml/features";

// ---------------------------------------------------------------------------
// Softmax (multinomial logistic) regression trained with full-batch gradient
// descent + L2 regularisation. Fully interpretable: per-class weights expose
// which features drive each decision.
// ---------------------------------------------------------------------------

export interface LinearModel {
  kind: "LOGREG";
  W: number[][]; // [classes][features]
  b: number[];
  mean: number[];
  std: number[];
}

const CLASSES = 3;

function standardizeParams(X: number[][]): { mean: number[]; std: number[]; Xs: number[][] } {
  const n = X.length, d = N_FEATURES;
  const mean = new Array<number>(d).fill(0);
  const std = new Array<number>(d).fill(0);
  for (const row of X) for (let j = 0; j < d; j++) mean[j] += row[j];
  for (let j = 0; j < d; j++) mean[j] /= Math.max(n, 1);
  for (const row of X) for (let j = 0; j < d; j++) std[j] += (row[j] - mean[j]) ** 2;
  for (let j = 0; j < d; j++) {
    std[j] = Math.sqrt(std[j] / Math.max(n, 1)) || 1;
    if (std[j] < 1e-8) std[j] = 1;
  }
  const Xs = X.map((row) => row.map((v, j) => (v - mean[j]) / std[j]));
  return { mean, std, Xs };
}

function softmax(z: number[]): number[] {
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp(v - m));
  const s = e.reduce((a, b) => a + b, 0) || 1;
  return e.map((v) => v / s);
}

export function trainLogReg(
  X: number[][],
  y: number[],
  opts: { epochs?: number; lr?: number; l2?: number; seed?: number } = {},
): { model: LinearModel; losses: number[]; trainSeconds: number } {
  const epochs = opts.epochs ?? 240;
  const lr0 = opts.lr ?? 0.5;
  const l2 = opts.l2 ?? 1e-4;
  const n = X.length;
  const d = N_FEATURES;
  const start = Date.now();

  const { mean, std, Xs } = standardizeParams(X);
  const W: number[][] = Array.from({ length: CLASSES }, () => new Array<number>(d).fill(0));
  const b = new Array<number>(CLASSES).fill(0);
  const losses: number[] = [];

  for (let epoch = 0; epoch < epochs; epoch++) {
    const lr = lr0 / (1 + epoch / 60);
    const gradW = Array.from({ length: CLASSES }, () => new Array<number>(d).fill(0));
    const gradB = new Array<number>(CLASSES).fill(0);
    let loss = 0;

    for (let i = 0; i < n; i++) {
      const x = Xs[i];
      const z = [0, 1, 2].map((k) => {
        let s = b[k];
        const w = W[k];
        for (let j = 0; j < d; j++) s += w[j] * x[j];
        return s;
      });
      const p = softmax(z);
      const yi = y[i];
      loss -= Math.log(Math.max(p[yi], 1e-12));
      for (let k = 0; k < CLASSES; k++) {
        const g = p[k] - (k === yi ? 1 : 0);
        const x = Xs[i];
        const gw = gradW[k];
        for (let j = 0; j < d; j++) gw[j] += g * x[j];
        gradB[k] += g;
      }
    }

    for (let k = 0; k < CLASSES; k++) {
      for (let j = 0; j < d; j++) {
        W[k][j] -= lr * (gradW[k][j] / n + l2 * W[k][j]);
      }
      b[k] -= lr * (gradB[k] / n);
    }

    if (epoch % 10 === 0 || epoch === epochs - 1) losses.push(Number((loss / n).toFixed(5)));
  }

  return {
    model: { kind: "LOGREG", W, b, mean, std },
    losses,
    trainSeconds: (Date.now() - start) / 1000,
  };
}

export function predictLinear(model: LinearModel, xRaw: number[]): { probs: number[]; label: number } {
  const x = xRaw.map((v, j) => (v - model.mean[j]) / model.std[j]);
  const z = model.W.map((w, k) => {
    let s = model.b[k];
    for (let j = 0; j < x.length; j++) s += w[j] * x[j];
    return s;
  });
  const probs = softmax(z);
  let label = 0;
  for (let k = 1; k < probs.length; k++) if (probs[k] > probs[label]) label = k;
  return { probs, label };
}

/** Per-feature contribution to class k (standardised weight × feature deviation). */
export function linearContributions(model: LinearModel, xRaw: number[], k: number): number[] {
  return xRaw.map((v, j) => model.W[k][j] * ((v - model.mean[j]) / model.std[j]));
}
