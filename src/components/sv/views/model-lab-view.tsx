"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Check, FlaskConical, Loader2, Play, RefreshCw, ShieldAlert, TriangleAlert, Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ConfusionMatrix, LossChart, ProbBar } from "@/components/sv/charts";
import { EmptyState, LabelPill, timeAgo } from "@/components/sv/shared";
import type { Label as SvLabel, ModelRunDTO, PredictionResult, Risk } from "@/components/sv/types";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api-client";

// ---------------------------------------------------------------------------
// Model Lab — train candidate classifiers (RULES / LOGREG / MLP / FOREST),
// compare them on the held-out PATIENT-WISE test set (with an always-NORMAL
// baseline for context), activate one for the live ingestion pipeline, and
// poke the ACTIVE model in the prediction playground.
// All data is simulated. Palette: teal primary; emerald/amber/rose classes.
// ---------------------------------------------------------------------------

type ModelName = ModelRunDTO["modelName"];
type TrainState = "idle" | "training" | "done" | "error";
type Evaluation = NonNullable<ModelRunDTO["metrics"]["evaluation"]>;
type ClassDistribution = NonNullable<ModelRunDTO["metrics"]["classDistribution"]>;

interface PredForm {
  hr: string; spo2: string; sys: string; dia: string; temp: string; glu: string;
  risk: Risk; diabetic: boolean;
}

const MODEL_ORDER: ModelName[] = ["RULES", "LOGREG", "MLP", "FOREST"];

const MODEL_META: Record<ModelName, {
  desc: string; params: string; sizeApprox: string; button: string; busy: string; hint: string;
}> = {
  RULES: {
    desc: "Clinical threshold scoring (NEWS2-inspired). No training — deterministic.",
    params: "rule table", sizeApprox: "0 KB", button: "Evaluate", busy: "Evaluating…",
    hint: "instant — evaluation only",
  },
  LOGREG: {
    desc: "Softmax regression, 25 features, L2-regularised, interpretable weights.",
    params: "78 params", sizeApprox: "~0.3 KB", button: "Train", busy: "Training…",
    hint: "L2-regularised · ~2–5 s",
  },
  MLP: {
    desc: "25→24→12→3 neural network, ReLU, mini-batch SGD.",
    params: "963 params", sizeApprox: "~3.8 KB", button: "Train", busy: "Training…",
    hint: "mini-batch SGD · ~5–10 s",
  },
  FOREST: {
    desc: "Random forest — 24 bagged decision trees, random feature subsets.",
    params: "24 trees", sizeApprox: "~10–30 KB", button: "Train", busy: "Training…",
    hint: "bagged trees · ~5–15 s",
  },
};

const CLASS_LABELS: SvLabel[] = ["NORMAL", "WARNING", "CRITICAL"];
const CLASS_TEXT: Record<string, string> = {
  NORMAL: "text-emerald-700 dark:text-emerald-400",
  WARNING: "text-amber-700 dark:text-amber-400",
  CRITICAL: "text-rose-700 dark:text-rose-400",
};
const CLASS_DOT: Record<string, string> = {
  NORMAL: "bg-emerald-500",
  WARNING: "bg-amber-500",
  CRITICAL: "bg-rose-500",
};

const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;
const signed = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(3)}`;

/** Validate and coerce a form string to a bounded number, with a friendly message. */
function num(v: string, name: string, min: number, max: number): number {
  const n = Number(v);
  if (v.trim() === "" || !Number.isFinite(n) || n < min || n > max) {
    throw new Error(`${name} must be between ${min} and ${max}.`);
  }
  return n;
}

/** Human-readable params/size for a run; sizeKB comes from the train POST when available. */
function paramsLabel(run: ModelRunDTO, sizeByRun: Record<string, number>): string {
  if (run.modelName === "RULES") return "rule table · 0 KB";
  const params = run.modelName === "LOGREG" ? "78 params" : run.modelName === "MLP" ? "963 params" : "24 trees";
  const kb = sizeByRun[run.id];
  const approx = run.modelName === "LOGREG" ? "~0.3 KB" : run.modelName === "MLP" ? "~3.8 KB" : "~10–30 KB";
  return `${params} · ${typeof kb === "number" ? `${kb < 1 ? kb.toFixed(2) : kb.toFixed(1)} KB` : approx}`;
}

/** Compact size-only label for the train cards. */
function sizeLabel(model: ModelName, run: ModelRunDTO | undefined, sizeByRun: Record<string, number>): string {
  if (!run) return "—";
  if (model === "RULES") return "0 KB";
  const kb = sizeByRun[run.id];
  if (typeof kb === "number") return `${kb < 1 ? kb.toFixed(2) : kb.toFixed(1)} KB`;
  return MODEL_META[model].sizeApprox;
}

/** First (newest) run per model type — runs arrive newest-first. */
function newestPerModel(runs: ModelRunDTO[]): Partial<Record<ModelName, ModelRunDTO>> {
  const out: Partial<Record<ModelName, ModelRunDTO>> = {};
  for (const r of runs) {
    if (!out[r.modelName]) out[r.modelName] = r;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

function LabSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading Model Lab">
      <div className="space-y-2">
        <Skeleton className="h-7 w-80 max-w-full" />
        <Skeleton className="h-4 w-full max-w-xl" />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-52 rounded-xl" />)}
      </div>
      <Skeleton className="h-56 rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-72 rounded-xl" />)}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-sm font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Field({ id, label, unit, value, onChange, step = 1, disabled }: {
  id: string; label: string; unit: string; value: string;
  onChange: (v: string) => void; step?: number; disabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label} <span className="text-[10px] font-normal">({unit})</span>
      </Label>
      <Input
        id={id} type="number" inputMode="decimal" step={step} min={0}
        className={cn("h-9 tabular-nums", disabled && "opacity-60")}
        value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** Signed contribution bar centred on zero: emerald = positive, rose = negative. */
function ContributionBar({ value, maxAbs }: { value: number; maxAbs: number }) {
  const width = Math.min(50, (Math.abs(value) / (maxAbs || 1)) * 50);
  return (
    <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
      <div
        className={cn("absolute inset-y-0 rounded-full", value >= 0 ? "left-1/2 bg-emerald-500" : "bg-rose-500")}
        style={value >= 0 ? { width: `${width}%` } : { right: "50%", width: `${width}%` }}
      />
    </div>
  );
}

function DistributionChips({ dist }: { dist: ClassDistribution }) {
  const items: { label: SvLabel; key: keyof ClassDistribution }[] = [
    { label: "NORMAL", key: "normal" },
    { label: "WARNING", key: "warning" },
    { label: "CRITICAL", key: "critical" },
  ];
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map(({ label, key }) => (
        <span
          key={key}
          className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2 py-0.5 text-[10px] font-medium tabular-nums"
          title={`Class distribution — ${label.toLowerCase()}: ${dist[key]} episodes`}
        >
          <span className={cn("size-1.5 rounded-full", CLASS_DOT[label])} />
          {label} {dist[key]}
        </span>
      ))}
    </div>
  );
}

function PerClassTable({ rows }: { rows: Evaluation["perClass"] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="h-7 px-2 text-[10px]">Class</TableHead>
          <TableHead className="h-7 px-1 text-right text-[10px]">P %</TableHead>
          <TableHead className="h-7 px-1 text-right text-[10px]">R %</TableHead>
          <TableHead className="h-7 px-1 text-right text-[10px]">F1 %</TableHead>
          <TableHead className="h-7 px-2 text-right text-[10px]">n</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.label}>
            <TableCell className={cn("px-2 py-1 text-[11px] font-medium", CLASS_TEXT[r.label] ?? "")}>{r.label}</TableCell>
            <TableCell className="px-1 py-1 text-right text-[11px] tabular-nums">{(r.precision * 100).toFixed(1)}</TableCell>
            <TableCell className="px-1 py-1 text-right text-[11px] tabular-nums">{(r.recall * 100).toFixed(1)}</TableCell>
            <TableCell className="px-1 py-1 text-right text-[11px] tabular-nums">{(r.f1 * 100).toFixed(1)}</TableCell>
            <TableCell className="px-2 py-1 text-right text-[11px] tabular-nums text-muted-foreground">{r.support}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// ---------------------------------------------------------------------------
// Train & compare card (section B)
// ---------------------------------------------------------------------------

function ModelTrainCard({ model, state, newest, sizeByRun, disabled, onTrain }: {
  model: ModelName; state: TrainState; newest?: ModelRunDTO;
  sizeByRun: Record<string, number>; disabled: boolean; onTrain: (m: ModelName) => void;
}) {
  const meta = MODEL_META[model];
  const ev = newest?.metrics.evaluation;
  const busy = state === "training";
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="p-4 pb-2">
        <div className="flex items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-950 dark:text-teal-300">
            <FlaskConical className="size-4" />
          </span>
          <CardTitle className="text-base">{model}</CardTitle>
          {newest ? <Badge variant="outline" className="ml-auto text-[10px]">{newest.version}</Badge> : null}
        </div>
        <CardDescription className="text-xs leading-snug">{meta.desc}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 p-4 pt-1">
        {ev && newest ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border bg-muted/30 p-3">
            <Stat label="Macro F1" value={pct(ev.macroF1)} />
            <Stat label="Accuracy" value={pct(ev.accuracy)} />
            <Stat label="Critical recall" value={pct(ev.criticalRecall)} />
            <Stat label="Train time" value={`${Number(newest.trainSeconds).toFixed(1)} s`} />
            <Stat label="Model size" value={sizeLabel(model, newest, sizeByRun)} />
            <Stat
              label="Avg inference"
              value={typeof newest.metrics.avgInferenceMs === "number" ? `${newest.metrics.avgInferenceMs.toFixed(2)} ms` : "—"}
            />
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed p-3 text-center text-[11px] text-muted-foreground">
            {busy ? "Evaluating on the held-out test set…" : "No run yet — press the button below to evaluate this candidate."}
          </div>
        )}
        <div className="mt-auto flex items-center gap-2">
          <Button size="sm" className="min-w-28" disabled={disabled || busy} onClick={() => onTrain(model)}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <FlaskConical className="size-4" />}
            {busy ? meta.busy : state === "done" ? `Re-${meta.button.toLowerCase()}` : meta.button}
          </Button>
          <span className={cn("text-[11px]", state === "error" ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>
            {busy ? meta.hint : state === "done" ? `done ${timeAgo(newest?.createdAt)}` : state === "error" ? "run failed — retry" : meta.hint}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Evaluation detail card (section D)
// ---------------------------------------------------------------------------

function EvalCard({ run, active, sizeByRun }: { run: ModelRunDTO; active: boolean; sizeByRun: Record<string, number> }) {
  const ev = run.metrics.evaluation;
  if (!ev) return null;
  const losses = run.metrics.losses;
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="p-4 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-sm font-semibold">{run.modelName}</CardTitle>
          <Badge variant="outline" className="text-[10px]">{run.version}</Badge>
          {active && <Badge className="gap-1 bg-teal-600 text-[10px] text-white hover:bg-teal-600"><Check className="size-3" /> ACTIVE</Badge>}
          {run.metrics.split?.kind === "patient-wise" && (
            <Badge variant="secondary" className="text-[10px]">patient-wise split {run.metrics.split.patientsTrain}+{run.metrics.split.patientsTest}</Badge>
          )}
          <span className="ml-auto text-[10px] text-muted-foreground">{timeAgo(run.createdAt)}</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-1">
        <div>
          <ConfusionMatrix cm={ev.confusion} compact />
          <p className="mt-1.5 text-[10px] text-muted-foreground">rows = true class (N/W/C) · columns = predicted</p>
        </div>
        <PerClassTable rows={ev.perClass} />
        {run.metrics.classDistribution ? <DistributionChips dist={run.metrics.classDistribution} /> : null}
        {run.metrics.baseline ? (
          <p className="text-[10px] text-muted-foreground">
            Always-NORMAL baseline on the same test set: {pct(run.metrics.baseline.accuracy)} accuracy · critical recall 0% · macro F1 {pct(run.metrics.baseline.macroF1)}
          </p>
        ) : null}
        {losses && losses.length > 1 ? (
          <div>
            <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Training loss</p>
            <LossChart losses={losses} />
          </div>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-2 text-center text-[10px] text-muted-foreground">
            {run.modelName === "RULES" ? "Deterministic rule scoring — no training curve." : "No loss curve recorded for this run."}
          </p>
        )}
        <Separator />
        <div className="flex flex-wrap gap-1.5 text-[10px] text-muted-foreground">
          <span className="rounded bg-muted px-1.5 py-0.5 tabular-nums">train {run.metrics.trainSize ?? "—"}</span>
          <span className="rounded bg-muted px-1.5 py-0.5 tabular-nums">test {run.metrics.testSize ?? "—"}</span>
          <span className="rounded bg-muted px-1.5 py-0.5">{paramsLabel(run, sizeByRun)}</span>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

export function ModelLabView() {
  const [runs, setRuns] = useState<ModelRunDTO[] | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [trainState, setTrainState] = useState<Record<ModelName, TrainState>>({
    RULES: "idle", LOGREG: "idle", MLP: "idle", FOREST: "idle",
  });
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [sizeByRun, setSizeByRun] = useState<Record<string, number>>({});

  // ---- playground form ----
  const [form, setForm] = useState<PredForm>({
    hr: "78", spo2: "97", sys: "124", dia: "78", temp: "36.6", glu: "105",
    risk: "MEDIUM", diabetic: false,
  });
  const [pred, setPred] = useState<PredictionResult | null>(null);
  const [predBusy, setPredBusy] = useState(false);
  const [predError, setPredError] = useState<string | null>(null);

  // ---- data loading -------------------------------------------------------
  const loadRuns = useCallback(async (silent = false) => {
    if (!silent) {
      setRuns(null);
      setLoadError(null);
    }
    try {
      const res = await apiFetch("/api/model/train", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        setRuns([]);
        return;
      }
      if (!res.ok) throw new Error(`Failed to load runs (HTTP ${res.status}).`);
      const data = (await res.json()) as { activeRunId: string | null; runs: ModelRunDTO[] };
      setAuthRequired(false);
      setActiveRunId(data.activeRunId ?? null);
      setRuns(Array.isArray(data.runs) ? data.runs : []);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Network error while loading runs.");
    }
  }, []);

  useEffect(() => { void loadRuns(); }, [loadRuns]);

  // ---- train --------------------------------------------------------------
  const train = useCallback(async (model: ModelName) => {
    setTrainState((s) => ({ ...s, [model]: "training" }));
    try {
      const res = await apiFetch("/api/model/train", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelName: model }),
      });
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        throw new Error("Sign in required to train models.");
      }
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || `Training failed (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { runId?: string; sizeKB?: number };
      if (typeof data.runId === "string" && typeof data.sizeKB === "number") {
        setSizeByRun((m) => ({ ...m, [data.runId as string]: data.sizeKB as number }));
      }
      await loadRuns(true);
      setTrainState((s) => ({ ...s, [model]: "done" }));
      toast.success(`${model} run complete`, { description: "Evaluation metrics updated on the card and leaderboard." });
    } catch (e) {
      setTrainState((s) => ({ ...s, [model]: "error" }));
      toast.error("Training failed", { description: e instanceof Error ? e.message : "Unexpected error." });
    }
  }, [loadRuns]);

  // ---- activate -----------------------------------------------------------
  const activate = useCallback(async (runId: string) => {
    setActivatingId(runId);
    try {
      const res = await apiFetch("/api/model/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId }),
      });
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        throw new Error("Sign in required to activate models.");
      }
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || `Activation failed (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { ok?: boolean; active?: { id: string; modelName: string; version: string } };
      toast.success(`Activated ${data.active?.modelName ?? "model"} ${data.active?.version ?? ""}`.trim(), {
        description: "The live ingestion pipeline now serves this model.",
      });
      await loadRuns(true);
    } catch (e) {
      toast.error("Activation failed", { description: e instanceof Error ? e.message : "Unexpected error." });
    } finally {
      setActivatingId(null);
    }
  }, [loadRuns]);

  // ---- predict ------------------------------------------------------------
  const classify = useCallback(async () => {
    setPredBusy(true);
    setPredError(null);
    try {
      const body: Record<string, unknown> = {
        heartRate: num(form.hr, "Heart rate", 20, 260),
        spo2: num(form.spo2, "SpO₂", 40, 100),
        systolic: num(form.sys, "Systolic BP", 50, 260),
        diastolic: num(form.dia, "Diastolic BP", 20, 180),
        temperature: num(form.temp, "Temperature", 30, 45),
        risk: form.risk,
        diabetic: form.diabetic,
      };
      if (form.diabetic) body.glucose = num(form.glu, "Glucose", 20, 600);
      const res = await apiFetch("/api/model/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        throw new Error("Sign in required to run predictions.");
      }
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || `Prediction failed (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as PredictionResult;
      if (!Array.isArray(data.probs) || data.probs.length !== 3) {
        throw new Error("Malformed prediction response from the model service.");
      }
      setPred(data);
    } catch (e) {
      setPredError(e instanceof Error ? e.message : "Unexpected error while predicting.");
    } finally {
      setPredBusy(false);
    }
  }, [form]);

  const update = useCallback((patch: Partial<PredForm>) => {
    setForm((f) => ({ ...f, ...patch }));
  }, []);

  // ---- derived ------------------------------------------------------------
  const loading = runs === null && !loadError && !authRequired;
  const anyTraining = trainState.RULES === "training" || trainState.LOGREG === "training" || trainState.MLP === "training" || trainState.FOREST === "training";
  const newest = useMemo<Partial<Record<ModelName, ModelRunDTO>>>(
    () => (runs ? newestPerModel(runs) : {}),
    [runs],
  );
  const activeRun = useMemo(() => runs?.find((r) => r.id === activeRunId) ?? null, [runs, activeRunId]);
  const tableRows = useMemo(() => (runs ?? []).slice(0, 6), [runs]);
  const detailRuns = useMemo(() => {
    const seen = new Set<ModelName>();
    return (runs ?? []).filter((r) => {
      if (!r.metrics.evaluation || seen.has(r.modelName)) return false;
      seen.add(r.modelName);
      return true;
    });
  }, [runs]);

  const predIdx = pred
    ? (CLASS_LABELS.indexOf(pred.label) >= 0
        ? CLASS_LABELS.indexOf(pred.label)
        : pred.probs.indexOf(Math.max(...pred.probs)))
    : -1;
  const maxAbs = pred?.explanation
    ? Math.max(...pred.explanation.map((x) => Math.abs(x.contribution)), 1e-9)
    : 0;
  const topExp = useMemo(() => {
    if (!pred?.explanation) return [];
    return [...pred.explanation]
      .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
      .slice(0, 6);
  }, [pred]);

  // ---- loading skeleton ---------------------------------------------------
  if (loading) return <LabSkeleton />;

  return (
    <div className="space-y-6">
      {/* ---------- A. header ---------- */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Model Lab — train, compare, activate</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Evaluate candidate classifiers on the synthetic vitals dataset. The ACTIVE model serves the live ingestion pipeline.
          </p>
        </div>
        <Badge
          variant="outline"
          title={activeRun ? "Model currently serving the live ingestion pipeline" : "No ML model active — the deterministic rule baseline is serving"}
          className="gap-1.5 border-teal-300 bg-teal-50 px-2.5 py-1 text-teal-800 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
        >
          <Zap className="size-3.5" />
          {activeRun ? `${activeRun.modelName} ${activeRun.version}` : "Rules fallback"}
        </Badge>
      </div>

      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          <span>Could not load runs: {loadError}</span>
          <Button size="sm" variant="outline" onClick={() => void loadRuns()}>
            <RefreshCw className="size-4" /> Retry
          </Button>
        </div>
      )}

      {authRequired && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <div className="space-y-0.5">
            <p className="font-medium">Sign in required</p>
            <p className="text-xs opacity-90">
              Your session is missing or has expired — training, activation and predictions are disabled. Sign in again on
              the landing screen, then reopen the Model Lab.
            </p>
          </div>
        </div>
      )}

      {/* ---------- B. train & compare ---------- */}
      <section aria-label="Train and compare candidate models" className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">1 · Train &amp; compare candidates</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {MODEL_ORDER.map((m) => (
            <ModelTrainCard
              key={m}
              model={m}
              state={trainState[m]}
              newest={newest[m]}
              sizeByRun={sizeByRun}
              disabled={anyTraining || authRequired}
              onTrain={(mm) => void train(mm)}
            />
          ))}
        </div>
      </section>

      {/* ---------- C. results table ---------- */}
      <section aria-label="Run leaderboard" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">2 · Run leaderboard</h2>
          <Button variant="ghost" size="sm" onClick={() => void loadRuns(true)} disabled={runs === null}>
            <RefreshCw className="size-4" /> Refresh
          </Button>
        </div>
        {authRequired ? (
          <EmptyState
            icon={<ShieldAlert />}
            title="Sign in required"
            hint="Your session is missing or expired, so the run leaderboard is unavailable."
          />
        ) : tableRows.length === 0 ? (
          <EmptyState
            icon={<FlaskConical />}
            title="No runs yet"
            hint="Train a candidate model above — the leaderboard, evaluation details and this table populate automatically."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Model</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead className="text-right">Accuracy</TableHead>
                  <TableHead className="text-right">Macro F1</TableHead>
                  <TableHead className="text-right">Critical recall</TableHead>
                  <TableHead>Params/Size</TableHead>
                  <TableHead className="text-right">Train time</TableHead>
                  <TableHead className="text-right">Avg inference</TableHead>
                  <TableHead className="pr-4 text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tableRows.map((run) => {
                  const ev = run.metrics.evaluation;
                  return (
                    <TableRow key={run.id}>
                      <TableCell className="pl-4 font-medium">{run.modelName}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{run.version}</TableCell>
                      <TableCell className="text-right tabular-nums">{ev ? pct(ev.accuracy) : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{ev ? pct(ev.macroF1) : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{ev ? pct(ev.criticalRecall) : "—"}</TableCell>
                      <TableCell className="text-xs tabular-nums text-muted-foreground">{paramsLabel(run, sizeByRun)}</TableCell>
                      <TableCell className="text-right tabular-nums">{`${Number(run.trainSeconds).toFixed(1)} s`}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {typeof run.metrics.avgInferenceMs === "number" ? `${run.metrics.avgInferenceMs.toFixed(2)} ms` : "—"}
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        {run.id === activeRunId ? (
                          <Badge className="gap-1 bg-teal-600 text-white hover:bg-teal-600">
                            <Check className="size-3" /> ACTIVE
                          </Badge>
                        ) : run.modelName === "RULES" ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="inline-flex cursor-not-allowed" aria-disabled="true">
                                <Button size="sm" variant="outline" disabled className="h-7 px-2 text-xs">
                                  <Zap className="size-3" /> Activate
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>rules are the fallback classifier</TooltipContent>
                          </Tooltip>
                        ) : (
                          <Button
                            size="sm" variant="outline" className="h-7 px-2 text-xs"
                            disabled={activatingId !== null}
                            onClick={() => void activate(run.id)}
                          >
                            {activatingId === run.id ? <Loader2 className="size-3 animate-spin" /> : <Zap className="size-3" />}
                            {activatingId === run.id ? "Activating…" : "Activate"}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {(() => {
          const ref = (runs ?? []).find((r) => r.metrics.baseline && r.metrics.split);
          if (!ref?.metrics.baseline || !ref?.metrics.split) return null;
          const b = ref.metrics.baseline;
          const s = ref.metrics.split;
          return (
            <p className="rounded-lg border bg-muted/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
              Evaluation context — test set is a <strong>patient-wise hold-out</strong> ({s.patientsTrain} training + {s.patientsTest} unseen virtual patients), so scores are not inflated by patient overlap.
              The degenerate <strong>always-NORMAL baseline</strong> on the same test set scores {pct(b.accuracy)} accuracy with 0% critical recall — any useful model must beat both.
            </p>
          );
        })()}
      </section>

      {/* ---------- D. evaluation detail ---------- */}
      {detailRuns.length > 0 && (
        <section aria-label="Evaluation detail per model" className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            3 · Evaluation detail — newest run per model
          </h2>
          <div className="grid gap-4 lg:grid-cols-3">
            {detailRuns.map((r) => (
              <EvalCard key={r.id} run={r} active={r.id === activeRunId} sizeByRun={sizeByRun} />
            ))}
          </div>
        </section>
      )}

      {/* ---------- E. playground ---------- */}
      <section aria-label="Prediction playground" className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">4 · Playground — try a prediction</h2>
        <Card className="gap-0 py-0">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-base">Try a prediction</CardTitle>
            <CardDescription className="text-xs">
              Send a synthetic vital set to the ACTIVE model. Class probabilities, the rule-engine cross-check and (for
              interpretable models) per-feature contributions are shown for comparison.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="grid gap-6 lg:grid-cols-2">
              {/* form */}
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void classify();
                }}
              >
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Field id="ml-hr" label="Heart rate" unit="bpm" value={form.hr} onChange={(v) => update({ hr: v })} />
                  <Field id="ml-spo2" label="SpO₂" unit="%" value={form.spo2} onChange={(v) => update({ spo2: v })} />
                  <Field id="ml-sys" label="Systolic" unit="mmHg" value={form.sys} onChange={(v) => update({ sys: v })} />
                  <Field id="ml-dia" label="Diastolic" unit="mmHg" value={form.dia} onChange={(v) => update({ dia: v })} />
                  <Field id="ml-temp" label="Temperature" unit="°C" step={0.1} value={form.temp} onChange={(v) => update({ temp: v })} />
                  <Field
                    id="ml-glu" label="Glucose" unit="mg/dL" value={form.glu}
                    onChange={(v) => update({ glu: v })} disabled={!form.diabetic}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="ml-risk" className="text-xs text-muted-foreground">Risk category</Label>
                    <Select value={form.risk} onValueChange={(v) => update({ risk: v as Risk })}>
                      <SelectTrigger id="ml-risk" className="h-9 w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(["LOW", "MEDIUM", "HIGH"] as Risk[]).map((r) => (
                          <SelectItem key={r} value={r}>{r}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center gap-2 pt-4">
                    <Switch
                      id="ml-diabetic" checked={form.diabetic}
                      onCheckedChange={(c) => update({ diabetic: c === true })}
                    />
                    <Label htmlFor="ml-diabetic" className="text-xs text-muted-foreground">
                      Diabetic <span className="text-[10px] font-normal">(enables glucose)</span>
                    </Label>
                  </div>
                </div>
                <Button type="submit" className="w-full sm:w-auto" disabled={predBusy || authRequired}>
                  {predBusy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
                  {predBusy ? "Classifying…" : "Classify"}
                </Button>
                {authRequired && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">Sign in to query the ACTIVE model.</p>
                )}
              </form>

              {/* result panel */}
              <div className="rounded-xl border bg-muted/30 p-4">
                {predError ? (
                  <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 text-center">
                    <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{predError}</p>
                    <p className="max-w-xs text-xs text-muted-foreground">Adjust the inputs and try again.</p>
                  </div>
                ) : predBusy ? (
                  <div className="flex h-full min-h-48 flex-col items-center justify-center gap-3 text-muted-foreground">
                    <Loader2 className="size-5 animate-spin" />
                    <p className="text-sm">Querying the ACTIVE model…</p>
                  </div>
                ) : pred ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <LabelPill label={pred.label} />
                      <span className="text-xs text-muted-foreground">
                        {pred.modelName} · served by{" "}
                        <span className="font-medium text-foreground">{pred.activeModel}</span>
                      </span>
                    </div>
                    <ProbBar probs={pred.probs} predicted={Math.max(0, predIdx)} />
                    <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      Rule engine says: <LabelPill label={pred.ruleLabel} small />
                      {pred.label !== pred.ruleLabel && (
                        <span className="text-amber-700 dark:text-amber-400">(model disagrees with the rule baseline)</span>
                      )}
                    </p>
                    <Separator />
                    {pred.explanation && pred.explanation.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Top contributions{" "}
                          <span className="font-normal normal-case tracking-normal">— positive pushes toward the predicted class</span>
                        </p>
                        <div className="space-y-1.5">
                          {topExp.map((x) => (
                            <div key={x.feature} className="flex items-center gap-2 text-xs">
                              <span className="w-28 shrink-0 truncate font-mono text-[11px] text-muted-foreground" title={x.feature}>
                                {x.feature}
                              </span>
                              <ContributionBar value={x.contribution} maxAbs={maxAbs} />
                              <span
                                className={cn(
                                  "w-14 shrink-0 text-right font-mono text-[11px] tabular-nums",
                                  x.contribution >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400",
                                )}
                              >
                                {signed(x.contribution)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p className="rounded-lg border border-dashed px-3 py-2 text-center text-[11px] text-muted-foreground">
                        {pred.modelName === "RULES"
                          ? "The rule baseline is deterministic — no per-feature weights to explain."
                          : "No weight explanation was returned for this prediction."}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 text-center">
                    <Play className="size-6 text-muted-foreground/50" />
                    <p className="text-sm font-medium text-muted-foreground">No prediction yet</p>
                    <p className="max-w-xs text-xs text-muted-foreground/80">
                      Set the vitals on the left and press Classify — the ACTIVE model responds with class probabilities and a
                      rule-engine cross-check.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* ---------- F. info note ---------- */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
      >
        <TriangleAlert className="mt-0.5 size-4 shrink-0" />
        <p>
          Dataset is fully synthetic (no real patient data). Metrics are on a held-out episode-grouped test set; critical
          recall matters most — missed deteriorations are costlier than false warnings.
        </p>
      </div>
    </div>
  );
}
