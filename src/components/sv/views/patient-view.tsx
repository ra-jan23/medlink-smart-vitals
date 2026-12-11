"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft, BatteryMedium, History, Radar, Save, UserRound,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api-client";
import { useSV } from "@/components/sv/store";
import type { AlertDTO, PatientSummary, ReadingPoint, ThresholdsDTO } from "@/components/sv/types";
import { VitalTrend, bandsFor } from "@/components/sv/charts";
import { clockTime, DeviceDot, LabelPill, RiskBadge, SEVERITY_STYLES, timeAgo, VITAL_META } from "@/components/sv/shared";

// ---------------------------------------------------------------------------
// Patient detail: trend charts with personalised threshold bands, reading
// history incl. data-quality flags, alert history and threshold configuration.
// ---------------------------------------------------------------------------

const SCENARIOS = [
  { key: "tachycardia", label: "Tachycardia (HR ↑)" },
  { key: "bradycardia", label: "Bradycardia (HR ↓)" },
  { key: "desaturation", label: "Desaturation (SpO₂ ↓)" },
  { key: "hypertensive_crisis", label: "Hypertensive crisis (BP ↑)" },
  { key: "hypotension", label: "Hypotension (BP ↓)" },
  { key: "fever", label: "Fever (Temp ↑)" },
  { key: "hypoglycemia", label: "Hypoglycaemia (glucose ↓)" },
  { key: "hyperglycemia", label: "Hyperglycaemia (glucose ↑)" },
  { key: "multi_deterioration", label: "Multi-vital deterioration" },
];

interface Detail {
  patient: PatientSummary & {
    clinicianEmail: string; clinicianSpecialty: string | null; portalCode: string;
    baseline: Record<string, number>;
  };
  thresholds: ThresholdsDTO | null;
  alerts: AlertDTO[];
  latest: ReadingPoint | null;
}

export function PatientView({ patientId }: { patientId: string }) {
  const { setView, series } = useSV();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [readings, setReadings] = useState<ReadingPoint[]>([]);
  const [hours, setHours] = useState<6 | 24 | 72>(24);
  const [error, setError] = useState<string | null>(null);
  const [injecting, setInjecting] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [pRes, rRes] = await Promise.all([
        apiFetch(`/api/patients/${patientId}`, { cache: "no-store" }),
        apiFetch(`/api/patients/${patientId}/readings?hours=${hours}`, { cache: "no-store" }),
      ]);
      if (pRes.status === 403) throw new Error("This patient is not assigned to you");
      if (!pRes.ok) throw new Error("Failed to load patient");
      const pdata = await pRes.json();
      setDetail(pdata);
      if (rRes.ok) {
        const rdata = await rRes.json();
        setReadings(rdata.readings);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, [patientId, hours]);

  useEffect(() => { void load(); }, [load]);

  // merge live socket points into the visible window
  const liveSeries = useMemo(() => {
    const buf = series[patientId] ?? [];
    if (buf.length === 0) return readings;
    const cutoff = Date.now() - hours * 3600_000;
    const live = buf.filter((x) => x.t >= cutoff);
    const merged = [...readings.filter((r) => !live.some((l) => l.t === r.t)), ...live];
    return merged.sort((a, b) => a.t - b.t);
  }, [readings, series, patientId, hours]);

  const p = detail?.patient;

  async function inject(scenario: string) {
    setInjecting(scenario);
    try {
      const res = await apiFetch("/api/admin/simulator", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "inject", patientId, scenario }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Injection failed");
      toast.success(`Injected "${scenario.replaceAll("_", " ")}" — watch the charts and alert feed`, { duration: 6000 });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Injection failed (simulator offline?)");
    } finally {
      setInjecting(null);
    }
  }

  if (error) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => setView("dashboard")}><ArrowLeft className="size-4" /> Back to dashboard</Button>
        <Card><CardContent className="py-10 text-center text-sm text-rose-600">{error}</CardContent></Card>
      </div>
    );
  }

  if (!p || !detail) {
    return <div className="py-24 text-center text-sm text-muted-foreground">Loading patient chart…</div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => setView("dashboard")}><ArrowLeft className="size-4" /> Dashboard</Button>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">Demo event injector (simulates clinical deterioration at the edge):</span>
          <Select value={injecting ?? ""} onValueChange={(v) => void inject(v)}>
            <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder="Inject demo event…" /></SelectTrigger>
            <SelectContent>
              {SCENARIOS.filter((s) => !["hypoglycemia", "hyperglycemia"].includes(s.key) || p.diabetic).map((s) => (
                <SelectItem key={s.key} value={s.key} className="text-xs">{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* patient header */}
      <Card>
        <CardContent className="flex flex-wrap items-start justify-between gap-4 p-4">
          <div className="flex items-start gap-3">
            <span className="flex size-11 items-center justify-center rounded-full bg-accent"><UserRound className="size-5 text-accent-foreground" /></span>
            <div>
              <h1 className="flex items-center gap-2 text-lg font-bold">
                <DeviceDot status={p.deviceStatus} /> {p.name}
                <LabelPill label={p.lastLabel} />
              </h1>
              <p className="text-xs text-muted-foreground">
                {p.mrn} · {p.ageYears} years · {p.sex === "F" ? "female" : "male"} · <RiskBadge risk={p.riskCategory} />
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {p.conditions.map((c) => <Badge key={c} variant="secondary" className="text-[10px]">{c}</Badge>)}
                {p.diabetic && <Badge variant="outline" className="text-[10px]">glucose monitored</Badge>}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-3">
            <Meta label="Assigned clinician" value={p.clinicianName} />
            <Meta label="Specialty" value={p.clinicianSpecialty ?? "—"} />
            <Meta label="Contact" value={p.clinicianEmail} />
            <Meta label="Device" value={`${p.deviceStatus} · battery ${p.deviceBattery ?? "—"}%`} />
            <Meta label="Last reading" value={timeAgo(p.lastSeenAt)} />
            <Meta label="Portal code" value={p.portalCode} />
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="trends">
        <TabsList>
          <TabsTrigger value="trends">Vital trends</TabsTrigger>
          <TabsTrigger value="readings" className="gap-1.5"><Radar className="size-3.5" /> Readings & quality</TabsTrigger>
          <TabsTrigger value="alerts" className="gap-1.5"><History className="size-3.5" /> Alert history</TabsTrigger>
          <TabsTrigger value="thresholds" className="gap-1.5"><Save className="size-3.5" /> Alert thresholds</TabsTrigger>
        </TabsList>

        <TabsContent value="trends" className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Trends with personalised alert bands (amber = warning, rose = critical). Updates live.</p>
            <div className="flex items-center gap-1 rounded-lg border p-1" role="group" aria-label="Time window">
              {[6, 24, 72].map((h) => (
                <button
                  key={h}
                  onClick={() => setHours(h as 6 | 24 | 72)}
                  className={cn("rounded-md px-2.5 py-1 text-xs font-medium transition-colors", hours === h ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {h}h
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <VitalCard p={p} data={liveSeries} vitalKey="hr" th={detail.thresholds} />
            <VitalCard p={p} data={liveSeries} vitalKey="spo2" th={detail.thresholds} />
            <VitalCard p={p} data={liveSeries} vitalKey="sys" th={detail.thresholds} extraDia={liveSeries} thDia={detail.thresholds} />
            <VitalCard p={p} data={liveSeries} vitalKey="temp" th={detail.thresholds} />
            {p.diabetic && <VitalCard p={p} data={liveSeries} vitalKey="glu" th={detail.thresholds} />}
          </div>
        </TabsContent>

        <TabsContent value="readings">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Reading history & data-quality gate</CardTitle></CardHeader>
            <CardContent className="p-0">
              <ScrollArea className="h-[460px]">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Time</th>
                      <th className="px-2 py-2">HR</th>
                      <th className="px-2 py-2">SpO₂</th>
                      <th className="px-2 py-2">BP</th>
                      <th className="px-2 py-2">Temp</th>
                      {p.diabetic && <th className="px-2 py-2">Glu</th>}
                      <th className="px-2 py-2">Class</th>
                      <th className="px-2 py-2">Quality</th>
                      <th className="px-2 py-2">Model</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...liveSeries].reverse().slice(0, 150).map((r, i) => (
                      <tr key={`${r.t}-${i}`} className="border-t">
                        <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{clockTime(r.t)}</td>
                        <td className="px-2 py-1.5 tabular-nums">{r.hr?.toFixed(0) ?? "—"}</td>
                        <td className="px-2 py-1.5 tabular-nums">{r.spo2?.toFixed(0) ?? "—"}</td>
                        <td className="px-2 py-1.5 tabular-nums">{r.sys?.toFixed(0) ?? "—"}/{r.dia?.toFixed(0) ?? "—"}</td>
                        <td className="px-2 py-1.5 tabular-nums">{r.temp?.toFixed(1) ?? "—"}</td>
                        {p.diabetic && <td className="px-2 py-1.5 tabular-nums">{r.glu?.toFixed(0) ?? "—"}</td>}
                        <td className="px-2 py-1.5"><LabelPill label={r.label ?? null} small /></td>
                        <td className="px-2 py-1.5">
                          <span className={cn("rounded px-1 py-0.5 text-[10px] font-medium", r.quality === "GOOD" ? "text-emerald-600 dark:text-emerald-400" : r.quality === "SUSPECT" ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300" : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300")}>
                            {r.quality}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-muted-foreground">{"mlConfidence" in r && (r as { mlConfidence?: number }).mlConfidence ? `p=${(r as { mlConfidence: number }).mlConfidence.toFixed(2)}` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollArea>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="alerts">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Alert history ({detail.alerts.length})</CardTitle></CardHeader>
            <CardContent>
              {detail.alerts.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No alerts recorded for this patient.</p>
              ) : (
                <ul className="space-y-2">
                  {detail.alerts.map((a) => (
                    <li key={a.id} className="rounded-lg border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={cn("rounded-full border px-1.5 py-0.5 text-[10px] font-semibold", SEVERITY_STYLES[a.severity])}>{a.severity}</span>
                          <span className="text-xs font-medium">{a.type.replaceAll("_", " ")}</span>
                          <Badge variant="outline" className="text-[10px]">{a.status}</Badge>
                          <span className="text-[10px] text-muted-foreground">trigger: {a.trigger}</span>
                        </div>
                        <span className="text-[10px] text-muted-foreground">{new Date(a.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{a.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="thresholds">
          <ThresholdEditor patientId={patientId} initial={detail.thresholds} diabetic={p.diabetic} onSaved={load} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

function VitalCard({ p, data, vitalKey, th, extraDia, thDia }: {
  p: PatientSummary; data: ReadingPoint[]; vitalKey: string;
  th: ThresholdsDTO | null; extraDia?: ReadingPoint[]; thDia?: ThresholdsDTO | null;
}) {
  const meta = VITAL_META[vitalKey as keyof typeof VITAL_META];
  const bands = bandsFor(vitalKey, th);
  // Sensor-fault readings (quality BAD — implausible values) are excluded from
  // clinical trend charts so a spike cannot distort the axis; they remain
  // visible in the Readings & quality table.
  const clean = data.filter((r) => r.quality !== "BAD");
  const points = clean.map((r) => ({
    t: r.t,
    v: vitalKey === "hr" ? r.hr : vitalKey === "spo2" ? r.spo2 : vitalKey === "sys" ? r.sys : vitalKey === "temp" ? r.temp : vitalKey === "glu" ? r.glu : null,
  }));
  const diaPoints = vitalKey === "sys" && extraDia
    ? clean.map((r) => ({ t: r.t, v: r.dia }))
    : null;

  const Icon = meta.icon;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-1">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <span className="flex size-6 items-center justify-center rounded-md bg-teal-50 text-teal-600 dark:bg-teal-950 dark:text-teal-300"><Icon className="size-3.5" /></span>
          {meta.name}
        </CardTitle>
        <p className="text-[10px] text-muted-foreground">{meta.unit}</p>
      </CardHeader>
      <CardContent>
        <VitalTrend data={points} unit={meta.unit} {...bands} />
        {diaPoints && (
          <>
            <p className="mt-2 text-[10px] uppercase tracking-wide text-muted-foreground">Diastolic</p>
            <VitalTrend data={diaPoints} unit="mmHg" {...bandsFor("dia", thDia)} height={110} color="#0f766e" />
          </>
        )}
        {vitalKey === "hr" && p.deviceBattery !== undefined && (
          <p className="mt-2 flex items-center gap-1 text-[10px] text-muted-foreground"><BatteryMedium className="size-3" /> wearable battery {p.deviceBattery}% · readings every 5s</p>
        )}
      </CardContent>
    </Card>
  );
}

const TH_FIELDS: { key: keyof ThresholdsDTO; label: string; step?: number }[] = [
  { key: "hrMin", label: "HR min (bpm)" },
  { key: "hrMax", label: "HR max (bpm)" },
  { key: "spo2Min", label: "SpO₂ min (%)" },
  { key: "sysMin", label: "Systolic min" },
  { key: "sysMax", label: "Systolic max" },
  { key: "diasMax", label: "Diastolic max" },
  { key: "tempMin", label: "Temp min (°C)", step: 0.1 },
  { key: "tempMax", label: "Temp max (°C)", step: 0.1 },
];

function ThresholdEditor({ patientId, initial, diabetic, onSaved }: {
  patientId: string; initial: ThresholdsDTO | null; diabetic: boolean; onSaved: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [includeGlu, setIncludeGlu] = useState(diabetic);

  useEffect(() => {
    const v: Record<string, string> = {};
    for (const f of [...TH_FIELDS, { key: "glucoseMin" as const, label: "" }, { key: "glucoseMax" as const, label: "" }]) {
      const val = initial?.[f.key];
      v[f.key] = val === null || val === undefined ? "" : String(val);
    }
    setValues(v);
  }, [initial]);

  async function save() {
    setBusy(true);
    try {
      const body: Record<string, number | null> = {};
      for (const [k, raw] of Object.entries(values)) {
        if (raw === "") { body[k] = null; continue; }
        const n = Number(raw);
        if (Number.isNaN(n)) continue;
        body[k] = n;
      }
      const res = await apiFetch(`/api/patients/${patientId}/thresholds`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      toast.success("Alert thresholds updated — the rule engine and charts use them immediately");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Per-patient alert thresholds <span className="font-normal text-muted-foreground">(requirement 10 — clinicians may override warning limits; critical limits are fixed clinical safety bounds)</span></CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {TH_FIELDS.map((f) => (
            <div key={f.key} className="space-y-1">
              <Label className="text-xs text-muted-foreground">{f.label}</Label>
              <Input
                type="number" step={f.step ?? 1} min={0}
                value={values[f.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        <Separator />
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs">
            <Switch checked={includeGlu} onCheckedChange={setIncludeGlu} disabled={!diabetic} id="glu-th" />
            <Label htmlFor="glu-th" className={cn("text-muted-foreground", !diabetic && "opacity-50")}>
              {diabetic ? "Configure glucose warning limits (mg/dL)" : "Glucose not monitored (patient is not diabetic)"}
            </Label>
          </div>
        </div>
        {includeGlu && diabetic && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(["glucoseMin", "glucoseMax"] as const).map((k) => (
              <div key={k} className="space-y-1">
                <Label className="text-xs text-muted-foreground">{k === "glucoseMin" ? "Glucose min" : "Glucose max"}</Label>
                <Input type="number" min={0} value={values[k] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between">
          <p className="text-[11px] text-muted-foreground">
            Every change is version-tracked (threshold edit history + audit log). Leave a field empty to fall back to the default limit.
          </p>
          <Button size="sm" onClick={save} disabled={busy} className="gap-1.5">
            <Save className="size-3.5" /> {busy ? "Saving…" : "Save thresholds"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
