# Approach comparison — classifier selection for Smart Vitals

**Output 1 (critical comparison of at least two approaches)** — this document compares the four candidate classification approaches implemented in the Model Lab, evaluates them on identical data, and justifies the final choice. All numbers below come from real training runs executed against the running system (seeded generator, patient-wise 75/25 hold-out, 8,512 training / 2,688 test samples drawn from 38 training and 12 *unseen* virtual patients). Reproduce any of them via **Model Lab → Train**; the API returns the same JSON.

## 1. The candidates

| Approach | File | Type | Interpretability |
|---|---|---|---|
| **RULES** (baseline) | `src/lib/clinical.ts` | NEWS2-inspired threshold banding on raw vitals | Fully — every alert maps to an explicit limit breach |
| **LOGREG** | `src/lib/ml/logreg.ts` | Multinomial (softmax) logistic regression, 25 features, L2 | High — per-class linear weights expose feature influence |
| **MLP** | `src/lib/ml/mlp.ts` | Feed-forward neural net 25→24→12→3, ReLU + softmax, mini-batch SGD | Low — black-box (partial explanations via LOGREG companion) |
| **FOREST** | `src/lib/ml/forest.ts` | Random forest: 24 bagged CART trees, √d random feature subsets | Medium — feature importances obtainable; per-decision paths impractical |

## 2. Evaluation protocol (why the numbers are honest)

- **Patient-wise split**: the 50 virtual patients are randomly partitioned 38 train / 12 test; *all* episodes of a patient go to one side. The test set therefore contains patients the model has never seen — a random or episode-grouped split would leak patient physiology and inflate accuracy.
- **Identical test set**: every approach is scored on the same 2,688 held-out samples generated from the same RNG seed.
- **Degenerate baseline**: an "always NORMAL" classifier is scored on the same set. It achieves 62.98 % accuracy (the class prior) with **0 % critical recall** — demonstrating why accuracy alone is meaningless for an alarm system.
- **Primary metric for this domain**: **recall for the CRITICAL class** — a missed critical deterioration harms a patient; a false warning costs a clinician a few seconds. Macro-F1 and the confusion matrix are reported to expose the trade-off.

## 3. Results (measured 26 Nov, seed = training minute)

| Approach | Accuracy | Macro F1 | **Critical recall** | Critical precision | Model size | Train time | Avg inference |
|---|---|---|---|---|---|---|---|
| always NORMAL (floor) | 62.98 % | 0.258 | **0 %** | — | — | — | — |
| RULES | 77.57 % | 0.649 | **44.6 %** | 0.933 | ~0 KB | instant | ~0 ms |
| LOGREG | 75.07 % | 0.601 | **60.1 %** | 0.772 | 1 KB | 2.1 s | 0.0036 ms |
| **MLP** | **85.68 %** | **0.805** | **84.5 %** | 0.847 | 7.9 KB | 4.5 s | 0.0113 ms |
| FOREST | 78.65 % | 0.667 | **70.9 %** | 0.764 | 94.8 KB | 1.5 s | 0.0087 ms |

Confusion matrices (rows = truth N/W/C, columns = predicted N/W/C):

```
RULES                 LOGREG               MLP                  FOREST
[[1670,  23,   0],    [[1671,  16,   6],   [[1617,  72,   4],   [[1668,  21,   4],
 [ 342, 234,  13],     [ 420, 103,  66],    [ 188, 343,  58],    [ 346, 158,  85],
 [  22, 203, 181]]     [  86,  76, 244]]    [   6,  57, 343]]    [  44,  74, 288]]
```

## 4. Critical discussion

**RULES vs learned models.** The rule baseline has superb critical *precision* (93 %) but poor recall (45 %): a single-reading band check cannot see *trends*. The dataset labels WARNING→CRITICAL escalation on deterioration slopes; only models with access to slope and delta-vs-baseline features (LOGREG/MLP/FOREST) can capture this. This validates the architecture: rules run in parallel as a safety net and cross-check, while a learned model supplies the early-warning capability.

**LOGREG (linear) vs MLP (non-linear).** LOGREG is the most cheaply deployable and the only model that powers per-feature contribution explanations (used in the playground and by the alert-explanation feature). But its macro-F1 (0.601) is dragged down by WARNING recall (17.5 %) — the decision boundary between NORMAL/WARNING/CRITICAL is genuinely non-linear (interactions such as *shock index × SpO₂ slope*), which the linear model cannot express. The MLP lifts macro-F1 by 0.204 and critical recall by 24.4 percentage points over LOGREG, at the cost of interpretability and ~8× model size.

**FOREST (tree ensemble).** The forest lands between the two: 70.9 % critical recall with less training cost than the MLP, and no feature scaling required. However, it is the weakest on the NORMAL/WARNING boundary (WARNING recall 26.8 % — axis-aligned splits fragment smooth physiological gradients) and its artifact is 12× larger than the MLP's. It demonstrates a genuine third family (ensemble trees) as required, and its random-seed reproducibility is identical to the others.

**Why the MLP is activated in the live pipeline.**
1. Highest critical recall (84.5 %) — the metric that maps directly to patient safety.
2. Best macro-F1 (0.805) — balanced performance across all three classes.
3. Small artifact (7.9 KB) and 0.011 ms inference — trivially cheap per reading.
4. Its residual weakness (WARNING/CRITICAL confusion) is mitigated in production by the rule cross-check and the uncertainty guard (ML says CRITICAL, rules say NORMAL, confidence < 0.75 → downgrade to WARNING) — an explicit, documented policy.
5. Interpretability obligations are met by *pairing* the MLP with the LOGREG explanation channel and the alert-explanation block (rule breaches + baseline deltas), rather than by sacrificing the MLP's accuracy for a linear model.

**Alternatives considered and rejected.** Gradient boosting (XGBoost-style) — likely between FOREST and MLP on accuracy; rejected at this scope because sequential boosting is materially harder to implement correctly dependency-free and offers no deployment advantage over the MLP here. SVM — poor fit for 3-class probabilistic output and streaming retraining. LSTM/sequence models — attractive for trend capture but out of scope for an on-edge, sub-millisecond classifier with a from-scratch stack; the slope features approximate the short-horizon benefit.

**Label circularity (honest limitation).** Ground-truth labels are derived from clinical bands applied to *true* (pre-noise) values plus trend escalation. The learned models therefore partly re-learn the rule function — their advantage comes from noise-robust aggregation, trend features and patient-relative deltas, not from super-human labelling. This is stated in the report limitations; it is a property of any synthetically labelled prototype, and the mitigation (rules remain an independent fallback/cross-check) is by design.

## 5. Decision record

- **Deployed**: MLP (active run in the Model Lab; RULES retained as cross-check and fallback; LOGREG retained as explanation provider).
- **Evidence**: numbers above; leaderboard in-app shows live runs of all four; self-tests TC-09/TC-15 verify the active model and evaluation integrity at runtime.
