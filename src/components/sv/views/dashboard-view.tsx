"use client";

import { useMemo, useState } from "react";
import {
  Activity, BellRing, ChevronRight, Cpu, Radio, RefreshCcw, Search, ShieldAlert, Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { useSV } from "@/components/sv/store";
import type { Risk } from "@/components/sv/types";
import {
  DeviceDot, EmptyState, LabelPill, PatientVitals, RiskBadge, SEVERITY_STYLES, Sparkline, StatCard, timeAgo,
} from "@/components/sv/shared";

// ---------------------------------------------------------------------------
// Clinician dashboard: live KPIs, patient roster with vitals + sparklines,
// realtime alert feed and pipeline status. Socket events update in place.
// ---------------------------------------------------------------------------

const RISKS: (Risk | "ALL")[] = ["ALL", "HIGH", "MEDIUM", "LOW"];

export function DashboardView() {
  const { patients, kpis, series, alerts, loadDashboard, setView, health } = useSV();
  const [query, setQuery] = useState("");
  const [risk, setRisk] = useState<Risk | "ALL">("ALL");
  const [refreshing, setRefreshing] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return patients.filter((p) => {
      if (risk !== "ALL" && p.riskCategory !== risk) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.mrn.toLowerCase().includes(q) || p.conditions.join(" ").toLowerCase().includes(q);
    });
  }, [patients, query, risk]);

  const criticalAlerts = alerts.filter((a) => a.status !== "RESOLVED");

  async function refresh() {
    setRefreshing(true);
    await loadDashboard();
    setRefreshing(false);
  }

  return (
    <div className="space-y-5">
      {/* header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Clinical dashboard</h1>
          <p className="text-sm text-muted-foreground">Live remote monitoring for your patient panel — readings stream in every 5 seconds.</p>
        </div>
        <Button variant="outline" size="sm" onClick={refresh} disabled={refreshing} className="gap-1.5">
          <RefreshCcw className={cn("size-3.5", refreshing && "animate-spin")} /> Refresh
        </Button>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Patients" value={kpis?.patients ?? "—"} sub="monitored remotely" icon={<Users />} />
        <StatCard label="Devices online" value={kpis ? `${kpis.onlineDevices}/${kpis.patients}` : "—"} sub={kpis?.staleDevices ? `${kpis.staleDevices} stale/offline` : "all streaming"} icon={<Radio />} tone={kpis?.staleDevices ? "warn" : "good"} />
        <StatCard label="Readings / hour" value={kpis?.readingsLastHour ?? "—"} sub="IoT ingestion rate" icon={<Activity />} />
        <StatCard label="Open alerts" value={kpis?.openAlerts ?? "—"} sub={kpis?.criticalOpen ? `${kpis.criticalOpen} critical` : "none critical"} icon={<BellRing />} tone={kpis?.criticalOpen ? "danger" : kpis?.openAlerts ? "warn" : "good"} />
        <StatCard label="Data quality" value={kpis ? `${kpis.dataQualityPct}%` : "—"} sub="good readings, last hour" icon={<ShieldAlert />} tone={kpis && kpis.dataQualityPct < 95 ? "warn" : "good"} />
        <StatCard label="Active model" value={kpis?.activeModel ?? "—"} sub="serving the pipeline" icon={<Cpu />} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        {/* patient roster */}
        <section aria-label="Patient roster" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input placeholder="Search name, MRN or condition…" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search patients" />
            </div>
            <div className="flex items-center gap-1 rounded-lg border p-1" role="group" aria-label="Filter by risk category">
              {RISKS.map((r) => (
                <button
                  key={r}
                  onClick={() => setRisk(r)}
                  className={cn("rounded-md px-2.5 py-1 text-xs font-medium transition-colors", risk === r ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  {r === "ALL" ? "All" : r}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState title="No patients match" hint="Adjust the search or risk filter." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {filtered.map((p) => {
                const pts = series[p.id] ?? p.series ?? [];
                const hrSeries = pts.map((x) => x.hr).slice(-40);
                const spo2Series = pts.map((x) => x.spo2).slice(-40);
                const alerting = p.criticalOpen > 0;
                const late = p.latest && Date.now() - p.latest.t > 30_000;
                return (
                  <button
                    key={p.id}
                    onClick={() => setView("patient", p.id)}
                    className={cn(
                      "group rounded-xl border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-ring",
                      alerting && "border-rose-300 dark:border-rose-800 ring-1 ring-rose-200 dark:ring-rose-900",
                    )}
                    aria-label={`Open patient ${p.name}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 truncate text-sm font-semibold">
                          <DeviceDot status={p.deviceStatus} />
                          {p.name}
                          {p.openAlerts > 0 && (
                            <Badge variant="outline" className="h-4 border-rose-200 bg-rose-50 px-1 text-[10px] text-rose-700 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-300">
                              {p.openAlerts} alert{p.openAlerts > 1 ? "s" : ""}
                            </Badge>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {p.mrn} · {p.ageYears}y {p.sex} · {p.clinicianName}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <RiskBadge risk={p.riskCategory} />
                        <LabelPill label={p.lastLabel} small />
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-x-3">
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Heart rate</p>
                        <Sparkline data={hrSeries} color="#0d9488" />
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">SpO₂</p>
                        <Sparkline data={spo2Series} color="#059669" />
                      </div>
                    </div>

                    <Separator className="my-3" />
                    <PatientVitals p={p} />

                    <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className={cn(late && "font-medium text-amber-600 dark:text-amber-400")}>
                        {late ? "last reading " : "updated "}{timeAgo(p.latest?.t ?? p.lastSeenAt)}
                        {p.latest?.quality && p.latest.quality !== "GOOD" ? ` · ${p.latest.quality.toLowerCase()} signal` : ""}
                      </span>
                      <span className="flex items-center gap-0.5 font-medium text-teal-700 opacity-0 transition-opacity group-hover:opacity-100 dark:text-teal-400">
                        open chart <ChevronRight className="size-3.5" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* right rail: live alerts + system */}
        <aside className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <BellRing className="size-4 text-amber-500" /> Live alert feed
                <span className="inline-flex items-center gap-1 text-[10px] font-normal text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-emerald-500 sv-live-dot" /> realtime
                </span>
              </CardTitle>
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setView("alerts")}>All alerts</Button>
            </CardHeader>
            <CardContent className="p-0">
              <ScrollArea className="h-[420px] px-4 pb-4">
                {criticalAlerts.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">No unresolved alerts. All clear. ✓</p>
                ) : (
                  <ul className="space-y-2.5 pt-1">
                    {criticalAlerts.slice(0, 24).map((a) => (
                      <li key={a.id} className="rounded-lg border p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className={cn("rounded-full border px-1.5 py-0.5 text-[10px] font-semibold", SEVERITY_STYLES[a.severity])}>{a.severity}</span>
                          <span className="text-[10px] text-muted-foreground">{timeAgo(a.createdAt)}</span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs font-medium leading-snug">{a.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">{a.message}</p>
                        <div className="mt-1.5 flex items-center gap-2 text-[10px] text-muted-foreground">
                          <span>{a.status}</span>
                          <span>·</span>
                          <span>via {a.trigger}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </ScrollArea>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold">Pipeline status</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              <StatusRow label="Device fleet (edge)" ok={health?.simulator === true} detail={health?.simulator === true ? "simulator streaming" : health?.simulator === false ? "paused" : "unreachable"} />
              <StatusRow label="Realtime hub" ok={health?.realtime === true} detail="socket.io :3102" />
              <StatusRow label="Database" ok={health?.db === true} detail="SQLite / Prisma" />
              <StatusRow label="ML classifier" ok={!!health?.model} detail={health?.model ?? "rules fallback"} />
              <p className="pt-1 text-[10px] leading-relaxed text-muted-foreground">
                Ingest → quality gate → features (25) → {health?.model?.split(" ")[0] ?? "model"} → rule cross-check → alert engine → realtime fan-out.
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function StatusRow({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="flex items-center gap-2">
        <span className={cn("size-1.5 rounded-full", ok ? "bg-emerald-500 sv-live-dot" : "bg-rose-500")} />
        {label}
      </span>
      <span className="text-muted-foreground">{detail}</span>
    </div>
  );
}
