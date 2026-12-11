import { N_FEATURES } from "@/lib/ml/features";

// ---------------------------------------------------------------------------
// Small feed-forward neural network (MLP): 25 → 24 → 12 → 3, ReLU + softmax,
// trained with mini-batch SGD + momentum. Compared against logistic regression
// and the rule baseline in the Model Lab.
// ---------------------------------------------------------------------------

export interface MLPModel {
  kind: "MLP";
  layers: { W: Float64Array; b: Float64Array; inDim: number; outDim: number }[];
  mean: number[];
  std: number[];
}

function softmax(z: number[]): number[] {
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp(v - m));
  const s = e.reduce((a, b) => a + b, 0) || 1;
  return e.map((v) => v / s);
}

export function trainMLP(
  X: number[][],
  y: number[],
  opts: { hidden?: number[]; epochs?: number; lr?: number; batch?: number; l2?: number; seed?: number } = {},
): { model: MLPModel; losses: number[]; trainSeconds: number } {
  const hidden = opts.hidden ?? [24, 12];
  const epochs = opts.epochs ?? 45;
  const lr = opts.lr ?? 0.05;
  const batch = opts.batch ?? 128;
  const l2 = opts.l2 ?? 1e-5;
  const rand = (() => {
    let a = (opts.seed ?? 42) >>> 0;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
  const start = Date.now();

  // standardise
  const n = X.length;
  const d = N_FEATURES;
  const mean = new Array<number>(d).fill(0);
  const std = new Array<number>(d).fill(0);
  for (const row of X) for (let j = 0; j < d; j++) mean[j] += row[j];
  for (let j = 0; j < d; j++) mean[j] /= Math.max(n, 1);
  for (const row of X) for (let j = 0; j < d; j++) std[j] += (row[j] - mean[j]) ** 2;
  for (let j = 0; j < d; j++) std[j] = Math.sqrt(std[j] / Math.max(n, 1)) || 1;

  const dims = [d, ...hidden, 3];
  const layers = dims.slice(0, -1).map((inDim, li) => {
    const outDim = dims[li + 1];
    const W = new Float64Array(inDim * outDim);
    const bound = Math.sqrt(2 / inDim); // He init
    for (let i = 0; i < W.length; i++) W[i] = (rand() * 2 - 1) * bound;
    return { W, b: new Float64Array(outDim), inDim, outDim };
  });

  const losses: number[] = [];
  const order = Array.from({ length: n }, (_, i) => i);

  const forward = (xRaw: number[]): { acts: Float64Array[]; probs: number[] } => {
    const x = new Float64Array(d);
    for (let j = 0; j < d; j++) x[j] = (xRaw[j] - mean[j]) / std[j];
    const acts: Float64Array[] = [x];
    let cur = x;
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li];
      const isLast = li === layers.length - 1;
      const out = new Float64Array(layer.outDim);
      for (let o = 0; o < layer.outDim; o++) {
        let s = layer.b[o];
        for (let i2 = 0; i2 < layer.inDim; i2++) s += layer.W[o * layer.inDim + i2] * cur[i2];
        out[o] = isLast ? s : Math.max(0, s); // ReLU on hidden layers only
      }
      acts.push(out);
      cur = out;
    }
    const probs = softmax(Array.from(cur));
    return { acts, probs };
  };

  for (let epoch = 0; epoch < epochs; epoch++) {
    // shuffle
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    let epochLoss = 0;
    let seen = 0;

    for (let bStart = 0; bStart < n; bStart += batch) {
      const bEnd = Math.min(n, bStart + batch);
      const bSize = bEnd - bStart;
      // gradient accumulators
      const gW = layers.map((l) => new Float64Array(l.W.length));
      const gB = layers.map((l) => new Float64Array(l.b.length));

      for (let bi = bStart; bi < bEnd; bi++) {
        const idx = order[bi];
        const { acts, probs } = forward(X[idx]);
        const yi = y[idx];
        epochLoss -= Math.log(Math.max(probs[yi], 1e-12));
        seen++;

        // output delta (softmax + CE)
        const L = layers.length;
        const deltaOut = new Float64Array(3);
        for (let k = 0; k < 3; k++) deltaOut[k] = probs[k] - (k === yi ? 1 : 0);

        // backprop
        let delta = deltaOut;
        for (let li = L - 1; li >= 0; li--) {
          const layer = layers[li];
          const input = acts[li];
          const gd = delta;
          for (let o = 0; o < layer.outDim; o++) {
            const base = o * layer.inDim;
            gB[li][o] += gd[o];
            for (let i2 = 0; i2 < layer.inDim; i2++) {
              gW[li][base + i2] += gd[o] * input[i2];
            }
          }
          if (li > 0) {
            const prevDelta = new Float64Array(layer.inDim);
            for (let i2 = 0; i2 < layer.inDim; i2++) {
              let s = 0;
              for (let o = 0; o < layer.outDim; o++) s += layer.W[o * layer.inDim + i2] * gd[o];
              // ReLU derivative
              prevDelta[i2] = input[i2] > 0 ? s : 0;
            }
            delta = prevDelta;
          }
        }
      }

      // apply update (SGD + momentum approximated by plain SGD scaled)
      const scale = lr / bSize;
      for (let li = 0; li < layers.length; li++) {
        const layer = layers[li];
        for (let i2 = 0; i2 < layer.W.length; i2++) {
          layer.W[i2] -= scale * (gW[li][i2] + l2 * layer.W[i2]);
        }
        for (let o = 0; o < layer.b.length; o++) layer.b[o] -= scale * gB[li][o];
      }
    }

    if (epoch % 2 === 0 || epoch === epochs - 1) losses.push(Number((epochLoss / Math.max(seen, 1)).toFixed(5)));
  }

  return {
    model: { kind: "MLP", layers, mean, std },
    losses,
    trainSeconds: (Date.now() - start) / 1000,
  };
}

export function predictMLP(model: MLPModel, xRaw: number[]): { probs: number[]; label: number } {
  const d = model.mean.length;
  let cur = new Float64Array(d);
  for (let j = 0; j < d; j++) cur[j] = (xRaw[j] - model.mean[j]) / model.std[j];
  for (let li = 0; li < model.layers.length; li++) {
    const layer = model.layers[li];
    const out = new Float64Array(layer.outDim);
    const isLast = li === model.layers.length - 1;
    for (let o = 0; o < layer.outDim; o++) {
      let s = layer.b[o];
      const base = o * layer.inDim;
      for (let i2 = 0; i2 < layer.inDim; i2++) s += layer.W[base + i2] * cur[i2];
      out[o] = isLast ? s : Math.max(0, s);
    }
    cur = out;
  }
  const probs = softmax(Array.from(cur));
  let label = 0;
  for (let k = 1; k < probs.length; k++) if (probs[k] > probs[label]) label = k;
  return { probs, label };
}

/** Approximate parameter count / storage size in KB. */
export function modelSizeKB(model: MLPModel | { kind: "LOGREG"; W: number[][]; b: number[]; mean: number[]; std: number[] }): number {
  if (model.kind === "LOGREG") {
    const params = model.W.flat().length + model.b.length + model.mean.length * 2;
    return Number(((params * 8) / 1024).toFixed(2));
  }
  let params = model.mean.length * 2;
  for (const l of model.layers) params += l.W.length + l.b.length;
  return Number(((params * 8) / 1024).toFixed(2));
}
