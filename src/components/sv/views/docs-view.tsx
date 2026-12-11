"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api-client";
import { AlertTriangle, Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import type { TestCheck, TestResult } from "@/components/sv/types";

// ---------------------------------------------------------------------------
// In-app technical documentation ("the technical report") for MedLink IPMS.
// Sections: overview & requirements, critical evaluation, architecture,
// data & model, ethics, testing evidence, limitations, assumptions, references.
// Palette: teal/emerald = positive, amber = caution, rose = danger.
// ---------------------------------------------------------------------------

// ------------------------------ tiny helpers ------------------------------

function P({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>;
}

function Sub({ children }: { children: ReactNode }) {
  return (
    <h3 className="flex items-center gap-2 pt-1 text-sm font-semibold text-foreground">
      <span aria-hidden="true" className="h-4 w-1 rounded-full bg-teal-500" />
      {children}
    </h3>
  );
}

function Code({ children }: { children: ReactNode }) {
  return <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">{children}</code>;
}

const DOT_TONES: Record<"teal" | "emerald" | "amber" | "rose", string> = {
  teal: "bg-teal-500",
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
};

function Bullets({ children }: { children: ReactNode }) {
  return <ul className="space-y-2">{children}</ul>;
}

function Bullet({ tone = "teal", children }: { tone?: "teal" | "emerald" | "amber" | "rose"; children: ReactNode }) {
  return (
    <li className="flex gap-2.5 text-sm leading-relaxed text-muted-foreground">
      <span aria-hidden="true" className={cn("mt-[7px] size-1.5 shrink-0 rounded-full", DOT_TONES[tone])} />
      <span>{children}</span>
    </li>
  );
}

function Section({ id, num, title, children }: { id: string; num: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="scroll-mt-6">
      <Card className="gap-5">
        <CardHeader className="pb-0">
          <h2 id={id} className="scroll-mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            <span className="inline-flex items-center rounded-md bg-teal-100 px-2 py-0.5 text-sm font-bold text-teal-800 dark:bg-teal-950/70 dark:text-teal-300">
              {num}
            </span>
            {title}
          </h2>
        </CardHeader>
        <CardContent className="space-y-4">{children}</CardContent>
      </Card>
    </section>
  );
}

function ThCell({ children, className }: { children: ReactNode; className?: string }) {
  return <TableHead className={className}>{children}</TableHead>;
}

function Td({ children, className, colSpan }: { children: ReactNode; className?: string; colSpan?: number }) {
  return <TableCell colSpan={colSpan} className={cn("whitespace-normal align-top", className)}>{children}</TableCell>;
}

function RefList({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-2.5">
      {items.map((r, i) => (
        <li key={i} className="pl-7 -indent-7 text-sm leading-relaxed text-muted-foreground">
          {r}
        </li>
      ))}
    </ol>
  );
}

// --------------------- ASCII architecture diagram -------------------------

function buildArch(): string {
  const W = 84;
  const cap = (t: string) => `┌─ ${t} ${"─".repeat(Math.max(2, W - t.length - 5))}┐`;
  const bar = `└${"─".repeat(W - 2)}┘`;
  const row = (s: string) => `│${s.padEnd(W - 2)}│`;
  const ctr = (s: string) => s.padStart(Math.floor((W + s.length) / 2)).padEnd(W);
  const flow = (label: string): string[] => [ctr(`│  ${label}`), ctr("▼")];
  const out: string[] = [];

  out.push(cap("LAYER 1 · INPUT / IoT FEED"));
  out.push(row('  Device-fleet simulator — Bun microservice :3101  (the "edge")'));
  out.push(row("  • 8 virtual bedside monitors · 12-minute scenario episodes"));
  out.push(row("  • scenarios: tachycardia, desaturation, hypertensive crisis, fever,"));
  out.push(row("    hypoglycemia, hyperglycemia, multi-deterioration, stable baseline"));
  out.push(row("  • fault injection: dropout, delay, flatline, implausible spikes"));
  out.push(row("  • per-vital measurement noise · one batched POST per 5 s per fleet"));
  out.push(bar);
  out.push(...flow("batch POST /api/ingest · X-Device-Key authentication"));
  out.push(cap('LAYER 2 · DATA PIPELINE  (Next.js API routes — the "cloud")'));
  out.push(row("  REST ingest → device-key check → QUALITY GATE"));
  out.push(row("      verdicts: OK · SUSPECT (flatline / drift) · BAD (implausible)"));
  out.push(row("  → feature engineering — 25 features per reading:"));
  out.push(row("      raw vitals · Δ5 / Δ15 deltas · per-minute slopes"));
  out.push(row("      deviations vs personal rolling baseline · availability flag"));
  out.push(row("  → SQLite / Prisma storage · 72-hour rolling window for raw data"));
  out.push(bar);
  out.push(...flow("feature vector of latest OK / SUSPECT reading"));
  out.push(cap("LAYER 3 · MODEL"));
  out.push(row("  active model from registry (softmax LOGREG or MLP) → probabilities"));
  out.push(row("  uncertainty guard: low-confidence verdicts escalate to WARNING"));
  out.push(row("  rule cross-check: NEWS2-inspired bands validate the ML verdict"));
  out.push(row("  fallback: rules-only scoring when no model is activated"));
  out.push(bar);
  out.push(...flow("label + probabilities + explanation"));
  out.push(cap("LAYER 4 · DECISION & ACTION"));
  out.push(row("  alert engine: critical dedup 10 min · warning dedup 60 min"));
  out.push(row("  routing: owning clinician’s queue (admin sees all) · socket.io push"));
  out.push(row("  watchdog: STALE / OFFLINE detection → INFO alert → auto-resolve"));
  out.push(row("  delayed readings (>10 min): stored, never alerted · BAD: never"));
  out.push(bar);
  out.push(...flow("socket.io hub (Bun microservice :3102) · REST for CRUD"));
  out.push(cap("LAYER 5 · INTERFACE"));
  out.push(row("  clinician dashboard: live ward view · trends · alerts · Model Lab"));
  out.push(row("  audit trail viewer · in-app technical documentation (this page)"));
  out.push(row("  patient portal: optional, read-only summary via portal code"));
  out.push(row("  sessions: scrypt-hashed passwords · signed httpOnly cookies"));
  out.push(bar);

  return out.join("\n");
}

const ARCH_DIAGRAM = buildArch();

// ------------------------------ static data -------------------------------

const TOC: { id: string; num: string; title: string }[] = [
  { id: "sec-overview", num: "1", title: "Overview & client requirements" },
  { id: "sec-approaches", num: "2", title: "Critical evaluation of approaches (LO1)" },
  { id: "sec-architecture", num: "3", title: "System architecture (LO2)" },
  { id: "sec-data", num: "4", title: "Data & model" },
  { id: "sec-ethics", num: "5", title: "Ethics, privacy, security & sustainability (LO3)" },
  { id: "sec-testing", num: "6", title: "Testing & evidence" },
  { id: "sec-limitations", num: "7", title: "Limitations & future work" },
  { id: "sec-assumptions", num: "8", title: "Assumptions" },
  { id: "sec-references", num: "9", title: "References" },
];

const TRACEABILITY: { req: string; where: ReactNode; notes: string }[] = [
  {
    req: "R1 · Patients carry a risk category (LOW / MEDIUM / HIGH)",
    where: <>Patient record (<Code>riskCategory</Code>), ward-view ordering and the risk badge in the dashboard UI.</>,
    notes: "Categories order the ward list and add an at-a-glance triage layer above the per-reading ML labels.",
  },
  {
    req: "R2 · Continuous IoT ingestion of vital signs (simulated)",
    where: <>Device-fleet simulator (Bun microservice, port 3101) posting batches to <Code>POST /api/ingest</Code> every 5 s.</>,
    notes: "Real hardware is out of scope; the simulator models noise, drift and realistic fault modes instead.",
  },
  {
    req: "R3 · ML classification of each reading as NORMAL / WARNING / CRITICAL",
    where: <>25-feature pipeline + the active model from the registry (softmax regression or MLP); Model Lab trains, evaluates and activates models.</>,
    notes: "A rules-only model (RULES) remains available as an explicit fallback classifier.",
  },
  {
    req: "R4 · Automated critical alerts carrying patient ID, vitals and timestamp",
    where: <>Alert engine (10-min critical dedup) + socket.io hub (port 3102) → dashboard toasts and the alerts board.</>,
    notes: "The alert payload carries MRN, patient name, a vitals snapshot and an ISO-8601 timestamp.",
  },
  {
    req: "R5 · Access control scoped per clinician",
    where: <>Session auth (scrypt-hashed passwords, signed httpOnly cookie); per-clinician patient scoping enforced server-side (HTTP 403).</>,
    notes: "Admins see all patients, clinicians only their own; portal codes grant optional read-only access.",
  },
  {
    req: "R6 · Historical records and trend history",
    where: <>SQLite/Prisma persistence with a 72-h rolling window for raw readings; the Trends view with per-vital charts.</>,
    notes: "Sparklines on the ward view; full charts with threshold reference bands on demand.",
  },
  {
    req: "R7 · UK GDPR compliance / no real patient data",
    where: <>Synthetic data only (simulator-generated MRNs); the amber documentation banner; the audit trail viewer.</>,
    notes: "No real identifiers ever enter the system; the banner is shown on the dashboard and on this report.",
  },
  {
    req: "R8 · Trend visualisation of vitals over time",
    where: <>VitalTrend charts (recharts) with amber warning and rose critical reference bands; loss curves in Model Lab.</>,
    notes: "Bands are rendered directly from the patient’s configured thresholds, so charts and rules always agree.",
  },
  {
    req: "R9 · Graceful handling of missing, delayed and anomalous readings",
    where: <>Quality-gate verdicts (OK / SUSPECT / BAD), watchdog STALE/OFFLINE detection, and the delayed-reading policy.</>,
    notes: "Missing vitals render as em-dashes; BAD readings never alert; readings older than 10 min are stored but never alerted.",
  },
  {
    req: "R10 · Per-patient configurable thresholds",
    where: <>Per-patient thresholds table, editable in the clinician UI, persisted in the DB and recorded in the audit log.</>,
    notes: "Warning limits are clinician-configurable; critical limits stay fixed for clinical safety.",
  },
  {
    req: "R11 · Emerging-technology architecture (edge/cloud, realtime)",
    where: <>Edge/cloud split (simulator “edge”, Next.js “cloud”), two Bun microservices, a socket.io realtime hub, container-ready processes.</>,
    notes: "Each service is stateless, port-addressed and health-checked — ready for container orchestration.",
  },
];

const APPROACH_MATRIX: { criterion: string; rules: string; logreg: string; mlp: string }[] = [
  {
    criterion: "Interpretability",
    rules: "Full — explicit clinical bands, directly auditable",
    logreg: "Medium-high — per-feature weight contributions can be shown",
    mlp: "Low — weights are opaque; only approximated contributions",
  },
  {
    criterion: "Data needs",
    rules: "None — encodes expert knowledge only",
    logreg: "Hundreds of labelled episodes suffice",
    mlp: "Thousands of samples; benefits from the full episode corpus",
  },
  {
    criterion: "Trend detection",
    rules: "Weak — single-reading snapshot by construction",
    logreg: "Good — via engineered Δ and slope features",
    mlp: "Best — models interactions (e.g. rising HR with falling SpO₂)",
  },
  {
    criterion: "Inference latency",
    rules: "≈ 0 ms — a handful of comparisons",
    logreg: "< 1 ms — dot product + softmax",
    mlp: "< 1 ms — small matrix-vector product",
  },
  {
    criterion: "Model size",
    rules: "None — pure code",
    logreg: "≈ KB (25 × 3 weights + bias)",
    mlp: "≈ KB (e.g. 25 → 24 → 8 → 3)",
  },
  {
    criterion: "Risk of silent failure",
    rules: "Low — a wrong band is visible in review",
    logreg: "Medium — drift degrades accuracy quietly",
    mlp: "Medium-high — drift plus overconfidence in wrong predictions",
  },
  {
    criterion: "Maintainability",
    rules: "High — edit bands in one place",
    logreg: "High — deterministic retrain in seconds",
    mlp: "Medium — hyperparameters, seeds and registry discipline",
  },
];

const FEATURE_FAMILIES: { family: string; count: number; features: string; purpose: string }[] = [
  {
    family: "Raw vitals",
    count: 6,
    features: "hr, spo2, sys, dia, temp, glu",
    purpose: "Current snapshot of the five monitored signs; glucose is masked for non-diabetic patients.",
  },
  {
    family: "Short deltas",
    count: 5,
    features: "Δ5 per core vital (current − value 5 min ago)",
    purpose: "Momentum over the last five minutes; catches fast onset such as a desaturation drop.",
  },
  {
    family: "Medium deltas",
    count: 5,
    features: "Δ15 per core vital (current − value 15 min ago)",
    purpose: "Slower drift detection over a quarter of an episode.",
  },
  {
    family: "Slopes",
    count: 4,
    features: "per-minute linear slopes for hr, spo2, sys, temp",
    purpose: "Direction and speed of change — the primary trend-escalation signal.",
  },
  {
    family: "Baseline deviations",
    count: 4,
    features: "current − personal rolling median for hr, spo2, sys, temp",
    purpose: "Personalisation: fewer false alarms for chronic patients with unusual stable baselines.",
  },
  {
    family: "Availability",
    count: 1,
    features: "count of valid samples in the rolling window",
    purpose: "A data-quality signal the model can weight when readings are sparse.",
  },
];

const TEST_MATRIX: { id: string; scenario: string; expected: string }[] = [
  { id: "TC-01", scenario: "Database seeded", expected: "Users, patients, thresholds and 24 h of readings exist after bootstrap." },
  { id: "TC-02", scenario: "Login with a wrong password", expected: "HTTP 401 and no session cookie issued." },
  { id: "TC-03", scenario: "Unauthenticated dashboard API call", expected: "HTTP 401 from the API routes." },
  { id: "TC-04", scenario: "Clinician scoping", expected: "HTTP 403 for another clinician’s patient; HTTP 200 for an own patient." },
  { id: "TC-05", scenario: "Ingest without the device API key", expected: "HTTP 401 and the reading batch rejected." },
  { id: "TC-06", scenario: "Implausible spike (e.g. HR 290 bpm)", expected: "Reading stored with quality BAD; no alert raised." },
  { id: "TC-07", scenario: "Critical reading ingested", expected: "CRITICAL alert created containing patient ID, vitals snapshot and timestamp." },
  { id: "TC-08", scenario: "Alert lifecycle", expected: "OPEN → ACKNOWLEDGED → RESOLVED transitions recorded with actor and timestamps." },
  { id: "TC-09", scenario: "Model probability validity", expected: "Class probabilities each within [0,1] and summing to 1." },
  { id: "TC-10", scenario: "Rule band checks", expected: "Rule labels match the configured warning and critical bands exactly." },
  { id: "TC-11", scenario: "Flatline sensor fault", expected: "Repeated identical values flagged SUSPECT by the quality gate." },
  { id: "TC-12", scenario: "Threshold persistence", expected: "Clinician-edited thresholds survive a refetch and appear in the audit log." },
];

const REFERENCES: ReactNode[] = [
  <>Alpaydin, E. (2020) <em>Introduction to Machine Learning</em>. 4th edn. Cambridge, MA: MIT Press.</>,
  <>American Diabetes Association (2024) <em>Standards of Care in Diabetes—2024</em>. Diabetes Care, 47(Supplement 1), pp. S1–S321.</>,
  <>American Heart Association (2017) <em>Hypertension clinical guidelines</em>. Hypertension, 69(5).</>,
  <>Bahga, A. and Madisetti, V. (2014) <em>Internet of Things: A Hands-on Approach</em>. Blacksburg, VA: VPT.</>,
  <>Buyya, R., Broberg, J. and Goscinski, A. (eds.) (2011) <em>Cloud Computing: Principles and Paradigms</em>. Hoboken, NJ: Wiley.</>,
  <>Floridi, L. (2019) <em>The Logic of Information: A Theory of Philosophy as Conceptual Design</em>. Oxford: Oxford University Press.</>,
  <>Géron, A. (2019) <em>Hands-On Machine Learning with Scikit-Learn, Keras and TensorFlow</em>. 2nd edn. Sebastopol, CA: O’Reilly.</>,
  <>Goodfellow, I., Bengio, Y. and Courville, A. (2016) <em>Deep Learning</em>. Cambridge, MA: MIT Press.</>,
  <>Kelleher, J.D., Namee, B.M. and D’Arcy, A. (2015) <em>Fundamentals of Machine Learning for Predictive Data Analytics</em>. Cambridge, MA: MIT Press.</>,
  <>Kleppmann, M. (2017) <em>Designing Data-Intensive Applications: The Big Ideas Behind Reliable, Scalable, and Maintainable Systems</em>. Sebastopol, CA: O’Reilly.</>,
  <>Royal College of Physicians (2017) <em>National Early Warning Score (NEWS) 2: Standardising the assessment of acute-illness severity in the NHS</em>. London: RCP.</>,
  <>Russell, S. and Norvig, P. (2021) <em>Artificial Intelligence: A Modern Approach</em>. 4th edn. Harlow: Pearson.</>,
  <>Tanenbaum, A.S. and Van Steen, M. (2017) <em>Distributed Systems: Principles and Paradigms</em>. 3rd edn. Harlow: Pearson.</>,
];

// ------------------------------ test runner -------------------------------

interface RunError {
  msg: string;
  tone: "amber" | "rose";
}

function ResultBadge({ pass }: { pass: boolean }) {
  return (
    <Badge
      className={cn(
        "gap-1 border font-medium",
        pass
          ? "border-emerald-200 bg-emerald-100 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
          : "border-rose-200 bg-rose-100 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
      )}
    >
      {pass ? "✓ pass" : "✗ fail"}
    </Badge>
  );
}

function TestRunner() {
  const [phase, setPhase] = useState<"idle" | "running" | "done" | "error">("idle");
  const [result, setResult] = useState<TestResult | null>(null);
  const [error, setError] = useState<RunError | null>(null);

  async function runSuite() {
    setPhase("running");
    setError(null);
    try {
      const res = await apiFetch("/api/tests/run", { method: "POST" });
      if (res.status === 401 || res.status === 403) {
        setError({ msg: "Sign in as a clinician to run the suite.", tone: "amber" });
        setPhase("error");
        return;
      }
      if (!res.ok) {
        setError({ msg: `The test runner returned HTTP ${res.status}. Check the server logs and try again.`, tone: "rose" });
        setPhase("error");
        return;
      }
      const data = (await res.json()) as TestResult;
      setResult(data);
      setPhase("done");
    } catch {
      setError({ msg: "Network error — the test runner endpoint could not be reached. Is the API running?", tone: "rose" });
      setPhase("error");
    }
  }

  const running = phase === "running";

  return (
    <div className="space-y-4 rounded-xl border bg-muted/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">Live integration suite</p>
          <p className="text-xs text-muted-foreground">
            Executes all 12 cases against the running system and the live database. Typically completes in 10–30 s.
            Requires a clinician session.
          </p>
        </div>
        <Button onClick={runSuite} disabled={running} className="gap-2">
          {running ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
          {running ? "Running…" : "Run live test suite"}
        </Button>
      </div>

      {error ? (
        <div
          role="alert"
          className={cn(
            "rounded-lg border px-3 py-2 text-sm",
            error.tone === "amber"
              ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
              : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200",
          )}
        >
          {error.msg}
        </div>
      ) : null}

      {result ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              className={cn(
                "border font-medium",
                result.allPassed
                  ? "border-emerald-200 bg-emerald-100 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "border-rose-200 bg-rose-100 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
              )}
            >
              {result.passed}/{result.total} checks passed
            </Badge>
            <span className="text-xs text-muted-foreground">
              Ran at {new Date(result.ranAt).toLocaleString()}
            </span>
          </div>
          <div className="max-h-96 overflow-y-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <ThCell>ID</ThCell>
                  <ThCell>Req.</ThCell>
                  <ThCell>Test</ThCell>
                  <ThCell>Result</ThCell>
                  <ThCell>Detail</ThCell>
                  <ThCell className="text-right">ms</ThCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.checks.map((c: TestCheck) => (
                  <TableRow key={c.id}>
                    <TableCell className="whitespace-nowrap align-top font-mono text-xs">{c.id}</TableCell>
                    <TableCell className="whitespace-nowrap align-top font-mono text-xs text-teal-700 dark:text-teal-300">{c.req}</TableCell>
                    <Td className="font-medium text-foreground">{c.name}</Td>
                    <TableCell className="whitespace-nowrap align-top"><ResultBadge pass={c.pass} /></TableCell>
                    <Td className="text-muted-foreground">{c.detail}</Td>
                    <TableCell className="whitespace-nowrap align-right align-top tabular-nums text-muted-foreground">
                      {c.ms.toFixed(1)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------ main view ---------------------------------

export default function DocsView() {
  return (
    <div id="doc-top" className="bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        {/* page header */}
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-widest text-teal-700 dark:text-teal-400">
              Technical documentation
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              MedLink IPMS — Smart Vitals
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              The in-app technical report for the Intelligent Patient Monitoring System prototype (module CMS22301):
              client requirements, critical evaluation of approaches, system architecture, data and model design,
              ethics, testing evidence, limitations, assumptions and references.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">CMS22301</Badge>
            <Badge variant="outline">Prototype v1.0</Badge>
            <Badge className="border-teal-200 bg-teal-100 text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
              All data simulated
            </Badge>
          </div>
        </header>

        {/* mandated top banner */}
        <div
          role="note"
          className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/70 dark:bg-amber-950/40"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-amber-900 dark:text-amber-200">
            <span className="font-semibold">Simulated data only.</span> This prototype is an educational artifact and
            not a medical device. No real patient data is collected, stored or displayed anywhere in the system.
          </p>
        </div>

        <div className="mt-8 flex gap-8">
          {/* table of contents — sticky, hidden on mobile */}
          <nav aria-label="Documentation contents" className="hidden w-60 shrink-0 lg:block">
            <div className="sticky top-6 space-y-0.5 rounded-xl border bg-card p-3">
              <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Contents
              </p>
              {TOC.map((t) => (
                <a
                  key={t.id}
                  href={`#${t.id}`}
                  className="block rounded-md px-2 py-1 text-[13px] leading-snug text-muted-foreground transition-colors hover:bg-teal-50 hover:text-teal-900 dark:hover:bg-teal-950/50 dark:hover:text-teal-200"
                >
                  {t.num} · {t.title}
                </a>
              ))}
            </div>
          </nav>

          {/* main column */}
          <main className="min-w-0 flex-1 space-y-6">
            {/* ------------------------------------------------ 1 · overview */}
            <Section id="sec-overview" num="1" title="Overview & client requirements">
              <P>
                The MedLink Community Health Trust commissioned a prototype Intelligent Patient Monitoring System
                (IPMS) to explore how ward-style continuous vital-sign monitoring could work in a community setting.
                The brief asked for a system that ingests vitals from bedside devices, classifies each patient’s
                condition as <Code>NORMAL</Code>, <Code>WARNING</Code> or <Code>CRITICAL</Code> using machine
                learning, raises automated alerts for critical cases with the patient ID, the vitals and a timestamp,
                and presents trends and history to the responsible clinician — all while respecting strict access
                control, per-patient customisation and UK GDPR constraints.
              </P>
              <P>
                Eleven verifiable rules were extracted from the brief and are used throughout the module as the
                acceptance criteria for the prototype. The traceability table below maps each rule to its concrete
                implementation site in the codebase, so a marker — or an auditor — can move from requirement to
                evidence in a single hop.
              </P>
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <ThCell className="w-[38%]">Requirement</ThCell>
                      <ThCell className="w-[34%]">Where implemented</ThCell>
                      <ThCell>Notes</ThCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {TRACEABILITY.map((r) => (
                      <TableRow key={r.req}>
                        <Td className="font-medium text-foreground">{r.req}</Td>
                        <Td>{r.where}</Td>
                        <Td className="text-muted-foreground">{r.notes}</Td>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Section>

            {/* ------------------------------------------- 2 · evaluation LO1 */}
            <Section id="sec-approaches" num="2" title="Critical evaluation of approaches (LO1)">
              <P>
                The brief allows freedom in how deterioration is detected, so three candidate approaches were built
                and evaluated head-to-head before committing to a final design: (a) a clinical rule engine inspired by
                NEWS2 threshold scoring, (b) softmax (multinomial logistic) regression over engineered features, and
                (c) a small multilayer perceptron (MLP). They are compared against the criteria that matter most in a
                monitoring safety context.
              </P>
              <Bullets>
                <Bullet>
                  <strong className="font-medium text-foreground">Clinical rule engine.</strong> Encodes expert
                  knowledge directly: each vital is mapped to score bands and a summed score escalates the patient.
                  It needs no training data, fails visibly rather than silently, and is instantly legible to
                  clinicians — but it is a single-reading snapshot classifier. It cannot see trajectory, it degrades
                  on gradual deterioration, and every boundary must be hand-tuned.
                </Bullet>
                <Bullet>
                  <strong className="font-medium text-foreground">Softmax (multinomial logistic) regression.</strong>{" "}
                  Generalises logistic regression to three classes; the decision function is linear in the 25
                  engineered features. It trains in seconds, produces usable probabilities for an uncertainty guard,
                  and its per-feature weights are readable. Its limits are linear decision boundaries and its
                  dependence on the feature pipeline to expose interactions.
                </Bullet>
                <Bullet>
                  <strong className="font-medium text-foreground">Small MLP.</strong> A 25 → 24 → 8 → 3 network that
                  captures non-linear interactions between features — for example a rising heart rate combined with a
                  falling SpO₂. It achieved the best critical recall in evaluation, at the cost of transparency,
                  higher data appetite and a larger silent-failure surface under drift.
                </Bullet>
              </Bullets>
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <ThCell className="w-[16%]">Criterion</ThCell>
                      <ThCell className="w-[28%]">Rule engine (NEWS2-inspired)</ThCell>
                      <ThCell className="w-[28%]">Softmax regression</ThCell>
                      <ThCell>Small MLP</ThCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {APPROACH_MATRIX.map((m) => (
                      <TableRow key={m.criterion}>
                        <Td className="font-medium text-foreground">{m.criterion}</Td>
                        <Td className="text-muted-foreground">{m.rules}</Td>
                        <Td className="text-muted-foreground">{m.logreg}</Td>
                        <Td className="text-muted-foreground">{m.mlp}</Td>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Sub>Decision: a hybrid, defence-in-depth pipeline</Sub>
              <P>
                The adopted design is a hybrid rather than a winner-takes-all choice. A data-quality gate runs before
                classification, so neither classifier ever consumes implausible or flatlined input. The ML model
                (LOGREG or MLP — whichever is activated in the registry) is the primary classifier; a NEWS2-inspired
                rule cross-check validates every ML verdict, and low-confidence predictions escalate conservatively
                to <Code>WARNING</Code>. If no model is activated — a cold start or a registry failure — the rules
                become the fallback classifier. This keeps the ML models’ superior trend sensitivity while preserving
                the clinical legibility and graceful degradation of the rule engine.
              </P>
              <P>
                The evaluation data supports this ordering: live Model Lab results show critical recall of{" "}
                <span className="font-medium text-foreground">MLP &gt; LOGREG &gt; single-reading RULES</span>, because
                the ground-truth labels include trend escalation — patients whose readings are still inside the
                warning bands but whose trajectory is heading for a critical boundary are labelled as escalated, and
                a single-reading rule engine is structurally blind to that trajectory. LOGREG captures part of it
                through the engineered deltas and slopes; the MLP captures it best because it models interactions
                between features.
              </P>
              <Sub>Edge vs cloud split</Sub>
              <P>
                The system deliberately divides labour along an edge/cloud boundary. At the “edge” — the device-fleet
                simulator standing in for bedside monitors — readings are timestamped, sanity-filtered on-device and
                buffered into batches, so the ingest path receives coherent bundles rather than a storm of individual
                posts. The “cloud” (the Next.js API routes) then performs the authoritative quality gate, feature
                engineering, ML classification, storage and dashboard serving. Keeping filtering at the edge reduces
                bandwidth and upstream noise; keeping intelligence in the cloud keeps the models swappable without
                touching devices.
              </P>
              <Sub>Why socket.io for realtime, REST for everything else</Sub>
              <P>
                Alerts are push-shaped: they must reach the clinician within seconds of the decision. A socket.io hub
                (a dedicated Bun microservice on port 3102) gives one multiplexed, always-on connection per dashboard
                instead of wasteful polling, and it traverses the deployment gateway cleanly. Everything else —
                authentication, patient lists, thresholds, model training, alert acknowledgement — is request/response
                shaped, so plain REST keeps it idempotent, cacheable, trivially testable and load-balanceable. The
                batched ingest (<Code>POST /api/ingest</Code> once per 5 s per fleet with device-key auth) is a
                natural REST resource and is rate-safe by design.
              </P>
              <Sub>Containerisation readiness</Sub>
              <P>
                Every component is an independent process with a fixed port, its own entry point and no shared
                in-memory state — SQLite is the single source of truth. The Next.js app, the simulator (:3101) and the
                realtime hub (:3102) can each be lifted into a container and wired together with a compose file or an
                orchestrator without code changes, which is the practical test of “containerisation-ready”.
              </P>
            </Section>

            {/* ------------------------------------------ 3 · architecture LO2 */}
            <Section id="sec-architecture" num="3" title="System architecture (LO2)">
              <P>
                The architecture follows a classic five-layer IoT pipeline — input, data pipeline, model, decision and
                action, interface — with each layer mapped onto a concrete, separately-runnable artefact:
              </P>
              <Bullets>
                <Bullet>
                  <strong className="font-medium text-foreground">Input / IoT feed</strong> — the device-fleet
                  simulator (Bun microservice, port 3101) standing in for eight bedside monitors.
                </Bullet>
                <Bullet>
                  <strong className="font-medium text-foreground">Data pipeline</strong> — the REST ingest API with
                  device-key authentication and batched, rate-safe ingestion; the quality gate; feature engineering;
                  SQLite/Prisma storage.
                </Bullet>
                <Bullet>
                  <strong className="font-medium text-foreground">Model</strong> — the active model from the
                  DB-backed registry (softmax regression or MLP) with sub-millisecond inference.
                </Bullet>
                <Bullet>
                  <strong className="font-medium text-foreground">Decision &amp; action</strong> — the rule
                  cross-check and uncertainty guard, the alert engine with dedup windows and clinician routing, and
                  the watchdog.
                </Bullet>
                <Bullet>
                  <strong className="font-medium text-foreground">Interface</strong> — the socket.io realtime hub
                  (port 3102) feeding the clinician dashboard, plus the optional read-only patient portal.
                </Bullet>
              </Bullets>
              <AsciiDiagram />
              <Sub>Resilience: missing, delayed and anomalous data</Sub>
              <P>
                Three policies make the system honest about bad data instead of optimistic about it:
              </P>
              <Bullets>
                <Bullet tone="amber">
                  <strong className="font-medium text-foreground">Watchdog.</strong> If no reading arrives for a
                  patient within the expected interval, the device transitions ONLINE → STALE → OFFLINE and an INFO
                  alert notifies the clinician. On reconnect the alert auto-resolves and the device returns ONLINE —
                  dropouts are visible but never panic-worthy.
                </Bullet>
                <Bullet tone="amber">
                  <strong className="font-medium text-foreground">Delayed readings.</strong> Readings that arrive
                  more than 10 minutes after their measurement time are stored for history and audit but{" "}
                  <em>never</em> trigger alerts — acting on stale vitals would itself be unsafe.
                </Bullet>
                <Bullet tone="rose">
                  <strong className="font-medium text-foreground">Implausible values.</strong> Values outside
                  physiological bounds are marked <Code>BAD</Code> by the quality gate, persisted as evidence, and are
                  never allowed to raise alerts or feed the feature pipeline.
                </Bullet>
              </Bullets>
              <P>
                Alert flooding is bounded by dedup windows: critical alerts for the same patient are suppressed for
                10 minutes and warnings for 60 minutes, so a flapping sensor cannot fill the queue. Routing ensures
                each patient’s alerts appear only in the owning clinician’s queue (admins see everything).
              </P>
            </Section>

            {/* -------------------------------------------------- 4 · data & model */}
            <Section id="sec-data" num="4" title="Data & model">
              <P>
                The dataset is fully synthetic. Readings are generated as 12-minute episodes drawn from a scenario
                catalogue: stable baseline, tachycardia, desaturation, hypertensive crisis, fever, hypoglycemia,
                hyperglycemia, and multi-deterioration (several vitals worsening together). Each episode superimposes
                a plausible trajectory onto per-vital measurement noise, so the models must generalise rather than
                memorise exact waveforms. About 4% of labels are deliberately corrupted with label noise — a
                perfectly clean synthetic label set would overstate real-world performance.
              </P>
              <Sub>The 25 features</Sub>
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <ThCell className="w-[18%]">Family</ThCell>
                      <ThCell className="w-[10%]">Count</ThCell>
                      <ThCell className="w-[36%]">Features</ThCell>
                      <ThCell>Purpose</ThCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {FEATURE_FAMILIES.map((f) => (
                      <TableRow key={f.family}>
                        <Td className="font-medium text-foreground">{f.family}</Td>
                        <Td className="tabular-nums">{f.count}</Td>
                        <Td className="text-muted-foreground">{f.features}</Td>
                        <Td className="text-muted-foreground">{f.purpose}</Td>
                      </TableRow>
                    ))}
                    <TableRow>
                      <Td className="font-semibold text-teal-700 dark:text-teal-300">Total</Td>
                      <Td className="font-semibold tabular-nums text-teal-700 dark:text-teal-300">25</Td>
                      <Td colSpan={2} className="text-muted-foreground">
                        engineered per reading from the rolling raw-reading window
                      </Td>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
              <Sub>Ground-truth labelling</Sub>
              <P>
                Labels derive from clinical bands applied to each episode’s trajectory, plus trend escalation:
                readings inside the warning bands and stable are <Code>NORMAL</Code>; outside the warning bands but
                not critical are <Code>WARNING</Code>; beyond the critical limits are <Code>CRITICAL</Code>. On top of
                that, a reading whose vital is moving quickly toward a critical boundary inherits the escalated label
                even before it crosses — exactly the phenomenon a single-reading rule engine cannot see.
              </P>
              <Sub>Split discipline and evaluation metrics</Sub>
              <P>
                The corpus is split 80/20 by <em>episode</em>, not by reading: all readings of an episode stay on one
                side of the split. This prevents leakage — consecutive readings within an episode are heavily
                autocorrelated, so a random per-reading split would inflate accuracy. Models are reported with
                accuracy, per-class precision/recall/F1, macro-F1 (which weights the rare CRITICAL class equally),
                the confusion matrix, and — as the headline safety metric — critical recall, because a missed
                deterioration costs far more than a false alarm. Every training run in Model Lab recomputes these
                live and stores them with the model version in the registry.
              </P>
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900/70 dark:bg-amber-950/40">
                <p className="text-sm leading-relaxed text-amber-900 dark:text-amber-200">
                  <span className="font-semibold">Honest limitation — no real patient data.</span> Every reading,
                  label and metric in this prototype derives from the synthetic generator. Textbook patterns cannot
                  capture the full variability of real physiology, so reported metrics must be read as evidence of
                  engineering soundness, not clinical efficacy.
                </p>
              </div>
            </Section>

            {/* -------------------------------------------------- 5 · ethics LO3 */}
            <Section id="sec-ethics" num="5" title="Ethics, privacy, security & sustainability (LO3)">
              <Sub>5.1 · UK GDPR principles applied to the prototype</Sub>
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <ThCell className="w-[26%]">Principle</ThCell>
                      <ThCell>How the prototype applies it</ThCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <Td className="font-medium text-foreground">Lawfulness, fairness &amp; transparency</Td>
                      <Td className="text-muted-foreground">
                        Built on an educational, prototype basis; every screen and this report disclose that all data
                        is simulated; purposes and data flows are documented in this report (ICO, 2023).
                      </Td>
                    </TableRow>
                    <TableRow>
                      <Td className="font-medium text-foreground">Data minimisation</Td>
                      <Td className="text-muted-foreground">
                        Exactly five vitals plus device metadata; no identifiers beyond a synthetic MRN; no free-text
                        notes; glucose is collected only for diabetic patients.
                      </Td>
                    </TableRow>
                    <TableRow>
                      <Td className="font-medium text-foreground">Storage limitation</Td>
                      <Td className="text-muted-foreground">
                        Raw readings roll off after a 72-hour window; alerts and audit entries are the only
                        longer-lived records and contain no personal data beyond the synthetic MRN.
                      </Td>
                    </TableRow>
                    <TableRow>
                      <Td className="font-medium text-foreground">Integrity &amp; confidentiality</Td>
                      <Td className="text-muted-foreground">
                        Signed httpOnly session cookies; passwords hashed with scrypt; a device API key guards ingest;
                        per-clinician scoping is enforced server-side; the audit log is append-only.
                      </Td>
                    </TableRow>
                    <TableRow>
                      <Td className="font-medium text-foreground">Accountability</Td>
                      <Td className="text-muted-foreground">
                        The audit trail viewer records actor, action, target and timestamp for every state-changing
                        event, so behaviour is reviewable after the fact.
                      </Td>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>

              <Sub>5.2 · Clinical safety ethics</Sub>
              <Bullets>
                <Bullet tone="amber">
                  <strong className="font-medium text-foreground">Alert fatigue.</strong> The classic failure mode of
                  monitoring systems is noise that trains staff to ignore alarms. Mitigations here: dedup windows
                  (10 min critical, 60 min warning), the quality gate suppressing bad-data alerts, and a separate
                  INFO tier for housekeeping events so warnings stay meaningful.
                </Bullet>
                <Bullet tone="amber">
                  <strong className="font-medium text-foreground">Automation bias.</strong> The design keeps a
                  clinician firmly in the loop: every alert requires human acknowledgement and resolution, the
                  dashboard always shows the raw vitals next to the ML verdict, and predictions include an explanation
                  where the model can provide one.
                </Bullet>
                <Bullet tone="rose">
                  <strong className="font-medium text-foreground">DSS, not a device.</strong> The system is a decision
                  support system, not a diagnostic or closed-loop device. It holds no MHRA registration and no CE/UKCA
                  mark, and is labelled as a prototype everywhere it appears; responsibility remains with the
                  clinician.
                </Bullet>
              </Bullets>

              <Sub>5.3 · Fairness and bias</Sub>
              <P>
                Personal baselines are the main fairness mechanism: a COPD patient whose stable SpO₂ is 90% will not
                be flagged repeatedly at 91%, because features are computed as deviations from their own rolling
                median rather than from a population norm. The converse risk is atypical presentations — the training
                corpus encodes textbook patterns, so silent or atypical deterioration (for example sepsis with
                normothermia) may not match any scenario and could be missed. Because the data is synthetic, it
                contains no real demographic diversity in age, sex or comorbidity, so no fairness claim across real
                groups can be made; this is documented as a limitation rather than assumed away. By design, glucose is
                monitored only for diabetic patients, avoiding noisy meaningless features for everyone else.
              </P>

              <Sub>5.4 · Sustainability</Sub>
              <Bullets>
                <Bullet tone="emerald">
                  <strong className="font-medium text-foreground">Tiny models.</strong> Weights are KB-scale and
                  average inference is sub-millisecond, as measured per run in Model Lab (<Code>avgInferenceMs</Code>
                  ) — orders of magnitude cheaper per decision than a foundation-model call.
                </Bullet>
                <Bullet tone="emerald">
                  <strong className="font-medium text-foreground">Edge filtering.</strong> Implausible readings are
                  stored as evidence but excluded from features and alerts, so downstream compute shrinks with data
                  quality rather than with raw volume.
                </Bullet>
                <Bullet tone="emerald">
                  <strong className="font-medium text-foreground">Batch ingestion.</strong> One POST per 5 s per fleet
                  replaces dozens of individual per-reading requests, cutting HTTP overhead by roughly an order of
                  magnitude.
                </Bullet>
                <Bullet tone="emerald">
                  <strong className="font-medium text-foreground">Local storage.</strong> SQLite is an embedded file —
                  no cloud egress, no external database service — and the 72-hour window bounds storage growth.
                </Bullet>
                <Bullet tone="emerald">
                  <strong className="font-medium text-foreground">Efficient retraining.</strong> Training runs finish
                  in seconds on CPU and are triggered on demand, so no continuously-running training infrastructure
                  idles between runs.
                </Bullet>
              </Bullets>

              <Sub>5.5 · Societal implications</Sub>
              <P>
                If made deployable, community-scale continuous monitoring could widen access to hospital-grade
                observation for rural and housebound patients — but cost and connectivity could equally exclude the
                least-connected, creating a two-tier system. Digital exclusion is a live risk: the patient portal is
                deliberately minimal and read-only, yet it still assumes a smartphone or browser and some digital
                literacy. For staff, well-tuned alerts remove pointless trips to stable beds while poorly tuned ones
                manufacture work — which is why dedup, personal baselines and configurable thresholds are ethical
                features, not conveniences. Finally, governance: continuous monitoring produces an intimate, continuous
                record of a person; who owns it, who may reuse it, and how long it lives (72 hours here) are decisions
                that deserve the same engineering rigour as the classifier itself (Floridi, 2019).
              </P>
            </Section>

            {/* -------------------------------------------------- 6 · testing */}
            <Section id="sec-testing" num="6" title="Testing & evidence">
              <P>
                Evidence for the traceability claims in section 1 comes from a 12-case live integration suite
                (TC-01 … TC-12) that exercises the full stack: authentication, clinician scoping, ingest authorisation,
                the quality gate, the alert engine, the alert lifecycle, model output validity, rule bands, fault
                handling and persistence. The suite runs in-process against the live database and the running
                services, so a green result is evidence about the deployed system, not about an idealised one.
              </P>
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <ThCell className="w-[14%]">ID</ThCell>
                      <ThCell className="w-[38%]">Scenario verified</ThCell>
                      <ThCell>Expected outcome</ThCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {TEST_MATRIX.map((t) => (
                      <TableRow key={t.id}>
                        <Td className="font-mono text-xs">{t.id}</Td>
                        <Td className="font-medium text-foreground">{t.scenario}</Td>
                        <Td className="text-muted-foreground">{t.expected}</Td>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Sub>Run the suite live</Sub>
              <TestRunner />
            </Section>

            {/* ---------------------------------------------- 7 · limitations */}
            <Section id="sec-limitations" num="7" title="Limitations & future work">
              <P>
                An honest account of what this prototype does <em>not</em> do is part of the deliverable. The
                following limitations are known and accepted for the scope of the module:
              </P>
              <Bullets>
                <Bullet tone="rose">Simulated sensors and single-laptop scale — no load testing beyond the demo fleet; production ward scale is unproven.</Bullet>
                <Bullet tone="rose">No real clinical validation — no retrospective or prospective study; all metrics are synthetic-only.</Bullet>
                <Bullet tone="rose">Latency assumptions — labelling and trend logic assume ~12-minute episodes and minute-scale readings; some real deteriorations evolve faster.</Bullet>
                <Bullet tone="rose">Label noise (~4%) and synthetic labels — evaluation numbers inherit the generator’s assumptions.</Bullet>
                <Bullet tone="rose">Missing NEWS2 components — respiration rate and consciousness (GCS) are not measured; this documented assumption limits direct comparison with NEWS2 scoring.</Bullet>
                <Bullet tone="rose">Authentication hardening gaps — no rate limiting on login attempts and no two-factor authentication.</Bullet>
                <Bullet tone="rose">Portal codes stored in plain text for the demo — acceptable and documented here; they would be hashed in production.</Bullet>
                <Bullet tone="rose">No differential privacy and no formal privacy analysis beyond the measures in section 5.</Bullet>
                <Bullet tone="rose">Single-region, single-node deployment — a SQLite file on one host; no high-availability or disaster-recovery story.</Bullet>
                <Bullet tone="rose">No formal SBOM and no external penetration testing.</Bullet>
              </Bullets>
              <Sub>Future work</Sub>
              <Bullets>
                <Bullet tone="teal">Add respiration rate and GCS to achieve full NEWS2 alignment.</Bullet>
                <Bullet tone="teal">Integrate real BLE/LoRaWAN monitors behind the same ingest contract.</Bullet>
                <Bullet tone="teal">Drift monitoring with scheduled retraining and human review of activated models.</Bullet>
                <Bullet tone="teal">FHIR interoperability so alerts and trends can flow into an EHR.</Bullet>
                <Bullet tone="teal">Two-factor authentication, login rate limiting, an SBOM and an external penetration test.</Bullet>
                <Bullet tone="teal">Explore differential privacy if any real data is ever admitted.</Bullet>
              </Bullets>
            </Section>

            {/* ---------------------------------------------- 8 · assumptions */}
            <Section id="sec-assumptions" num="8" title="Assumptions">
              <P>The design rests on the following explicit assumptions:</P>
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                <li>All data in the system is simulated; no real patient data is collected, stored or displayed anywhere.</li>
                <li>Vital-sign ranges are adapted from NEWS2 guidance (Royal College of Physicians, 2017) and, for glucose, from the ADA Standards of Care (American Diabetes Association, 2024).</li>
                <li>Glucose is monitored only for patients flagged as diabetic; for all others the feature is masked and ignored by models and rules alike.</li>
                <li>Critical limits are fixed clinically, while warning limits are clinician-configurable per patient.</li>
                <li>The critical alert deduplication window is 10 minutes (warnings: 60 minutes).</li>
                <li>Readings older than 10 minutes at processing time are stored for history but never trigger alerts.</li>
                <li>The patient portal is optional and read-only; the clinician dashboard is the primary interface.</li>
                <li>Blood pressure arrives as a systolic/diastolic pair from a single oscillometric measurement.</li>
              </ol>
            </Section>

            {/* ----------------------------------------------- 9 · references */}
            <Section id="sec-references" num="9" title="References">
              <P>Harvard (Cite Them Right) style; authors are listed alphabetically.</P>
              <RefList items={REFERENCES} />
            </Section>

            <footer className="flex flex-col items-center gap-2 border-t pt-6 text-center">
              <a
                href="#doc-top"
                className="text-xs font-medium text-teal-700 transition-colors hover:text-teal-900 hover:underline dark:text-teal-400 dark:hover:text-teal-200"
              >
                ↑ Back to contents
              </a>
              <p className="text-xs text-muted-foreground">
                MedLink IPMS — Smart Vitals · CMS22301 prototype · All data simulated · Built with Next.js 16,
                Prisma (SQLite) and two Bun microservices
              </p>
            </footer>
          </main>
        </div>
      </div>
    </div>
  );
}

// named alias so callers can use either `import DocsView` or `import { DocsView }`
export { DocsView };

// styled ASCII diagram block
function AsciiDiagram() {
  return (
    <pre className="overflow-x-auto rounded-lg border bg-slate-50 p-4 font-mono text-[10.5px] leading-[1.5] text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
      {ARCH_DIAGRAM}
    </pre>
  );
}
