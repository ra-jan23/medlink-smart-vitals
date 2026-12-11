import { N_FEATURES } from "@/lib/ml/features";

// ---------------------------------------------------------------------------
// Random forest (bagged CART decision trees) — the third candidate approach
// for the "two+ approaches critical comparison" (Output 1). Non-linear,
// tree-based contrast to the linear LOGREG and the smooth MLP.
//
// Implementation notes (dependency-free TypeScript):
// · nTrees bootstrap samples of the training set
// · per-node random feature subset (sqrt(d)) with quantile-binned candidate
//   thresholds (fast gini scan without sorting every node)
// · majority-vote class probabilities from leaf class distributions
// · z-score standardisation is NOT required for trees (split thresholds are
//   scale-free) — the artifact stores raw trees
// ---------------------------------------------------------------------------

export interface ForestNode {
  f: number;        // split feature index; -1 = leaf
  t: number;        // split threshold
  left: number;     // node index
  right: number;    // node index
  p: number[];      // leaf class probabilities (leaf nodes)
}

export interface ForestModel {
  kind: "FOREST";
  trees: ForestNode[][];
  nClasses: number;
  nFeatures: number;
  nTrees: number;
}

export interface ForestOptions {
  trees?: number;      // number of bagged trees
  maxDepth?: number;
  minLeaf?: number;
  bins?: number;       // candidate thresholds per feature (quantile bins)
  seed?: number;
}

/** Deterministic PRNG (mulberry32) local to this module. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Split {
  feat: number;
  thr: number;
  gain: number;
}

/** Gini gain of a candidate split. */
function splitGain(parentCounts: number[], leftCounts: number[], rightCounts: number[]): number {
  const n = parentCounts.reduce((a, b) => a + b, 0);
  if (n === 0) return 0;
  const nL = leftCounts.reduce((a, b) => a + b, 0);
  const nR = rightCounts.reduce((a, b) => a + b, 0);
  if (nL === 0 || nR === 0) return 0;
  const giniOf = (c: number[], m: number) => {
    let g = 1;
    for (const x of c) g -= (x / m) ** 2;
    return g;
  };
  return giniOf(parentCounts, n) - (nL / n) * giniOf(leftCounts, nL) - (nR / n) * giniOf(rightCounts, nR);
}

/** Quantile candidate thresholds per feature (computed once on the train set). */
function quantileThresholds(X: number[][], bins: number): number[][] {
  const d = X[0]?.length ?? N_FEATURES;
  const out: number[][] = [];
  for (let j = 0; j < d; j++) {
    const col = X.map((r) => r[j]).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    const ths: number[] = [];
    for (let b = 1; b < bins; b++) {
      const idx = Math.floor((col.length - 1) * (b / bins));
      const v = col[idx];
      if (ths.length === 0 || v > ths[ths.length - 1]) ths.push(v);
    }
    out.push(ths);
  }
  return out;
}

function buildTree(
  X: number[][], y: number[], idx: number[],
  ths: number[][], depth: number, maxDepth: number, minLeaf: number,
  featPool: number, rand: () => number, nClasses: number,
): ForestNode[] {
  const nodes: ForestNode[] = [];
  const counts = new Array<number>(nClasses).fill(0);
  for (const i of idx) counts[y[i]]++;

  const makeLeaf = (c: number[]): number => {
    const total = c.reduce((a, b) => a + b, 0) || 1;
    const node: ForestNode = { f: -1, t: 0, left: -1, right: -1, p: c.map((v) => v / total) };
    nodes.push(node);
    return nodes.length - 1;
  };

  function rec(ids: number[], d: number): number {
    const c = new Array<number>(nClasses).fill(0);
    for (const i of ids) c[y[i]]++;
    const pure = c.filter((v) => v > 0).length <= 1;
    if (d >= maxDepth || ids.length < 2 * minLeaf || pure) return makeLeaf(c);

    // random feature subset
    const feats = [...Array(N_FEATURES).keys()];
    for (let i = feats.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [feats[i], feats[j]] = [feats[j], feats[i]];
    }
    const subset = feats.slice(0, Math.min(featPool, feats.length));

    let best: Split | null = null;
    for (const f of subset) {
      for (const thr of ths[f]) {
        const lc = new Array<number>(nClasses).fill(0);
        const rc = new Array<number>(nClasses).fill(0);
        let nL = 0, nR = 0;
        for (const i of ids) {
          if (X[i][f] <= thr) { lc[y[i]]++; nL++; } else { rc[y[i]]++; nR++; }
        }
        if (nL < minLeaf || nR < minLeaf) continue;
        const gain = splitGain(c, lc, rc);
        if (!best || gain > best.gain) best = { feat: f, thr, gain };
      }
    }
    if (!best || best.gain <= 1e-9) return makeLeaf(c);

    const leftIds = ids.filter((i) => X[i][best!.feat] <= best!.thr);
    const rightIds = ids.filter((i) => X[i][best!.feat] > best!.thr);
    const node: ForestNode = { f: best.feat, t: best.thr, left: -1, right: -1, p: [] };
    nodes.push(node);
    const myIdx = nodes.length - 1;
    node.left = rec(leftIds, d + 1);
    node.right = rec(rightIds, d + 1);
    return myIdx;
  }

  rec(idx, depth);
  return nodes;
}

export function trainForest(
  X: number[][], y: number[],
  opts: ForestOptions = {},
): { model: ForestModel; trainSeconds: number } {
  const t0 = performance.now();
  const nTrees = opts.trees ?? 24;
  const maxDepth = opts.maxDepth ?? 7;
  const minLeaf = opts.minLeaf ?? 8;
  const bins = opts.bins ?? 12;
  const rand = rng(opts.seed ?? 42);
  const nClasses = 3;
  const ths = quantileThresholds(X, bins);
  const featPool = Math.max(3, Math.round(Math.sqrt(N_FEATURES))); // ≈5 of 25
  const trees: ForestNode[][] = [];
  for (let b = 0; b < nTrees; b++) {
    // bootstrap sample (with replacement)
    const idx: number[] = [];
    for (let i = 0; i < X.length; i++) idx.push(Math.floor(rand() * X.length));
    trees.push(buildTree(X, y, idx, ths, 0, maxDepth, minLeaf, featPool, rand, nClasses));
  }
  return {
    model: { kind: "FOREST", trees, nClasses, nFeatures: N_FEATURES, nTrees },
    trainSeconds: Number(((performance.now() - t0) / 1000).toFixed(2)),
  };
}

export function predictForest(model: ForestModel, x: number[]): { probs: number[]; label: number } {
  const acc = new Array<number>(model.nClasses).fill(0);
  for (const tree of model.trees) {
    let i = 0;
    while (tree[i].f !== -1) {
      i = x[tree[i].f] <= tree[i].t ? tree[i].left : tree[i].right;
      if (i < 0) break;
    }
    const leaf = tree[Math.max(i, 0)].p;
    for (let c = 0; c < model.nClasses; c++) acc[c] += leaf[c] ?? 0;
  }
  const total = model.nTrees || 1;
  const probs = acc.map((v) => v / total);
  let label = 0;
  for (let c = 1; c < probs.length; c++) if (probs[c] > probs[label]) label = c;
  return { probs, label };
}

export function forestSizeKB(model: ForestModel): number {
  let floats = 0;
  for (const tree of model.trees) {
    for (const n of tree) {
      floats += n.f === -1 ? n.p.length : 4;
    }
  }
  return Number(((floats * 8) / 1024).toFixed(2));
}
