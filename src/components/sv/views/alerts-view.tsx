"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { BellRing, Check, CheckCheck, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api-client";
import { useSV } from "@/components/sv/store";
import type { AlertDTO, AlertExplanation } from "@/components/sv/types";
import { EmptyState, SEVERITY_STYLES, StatCard, timeAgo } from "@/components/sv/shared";

// ---------------------------------------------------------------------------
// Alert management: filter, acknowledge, resolve — the clinician-in-the-loop
// workflow (alert fatigue is managed upstream by the dedup engine).
// ---------------------------------------------------------------------------

const STATUS_STYLE: Record<string, string> = {
  OPEN: "bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950 dark:text-teal-300 dark:border-teal-800",
  ACKNOWLEDGED: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800",
  RESOLVED: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
};

/** Parses the alert payload JSON and returns the explanation block, if any. */
function alertExplanation(a: AlertDTO): AlertExplanation | null {
  if (!a.payload) return null;
  try {
    const p = JSON.parse(a.payload) as { explanation?: AlertExplanation };
    return p.explanation && Array.isArray(p.explanation.drivers) ? p.explanation : null;
  } catch {
    return null;
  }
}

function WhyCard({ exp }: { exp: AlertExplanation }) {
  return (
    <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50/50 p-3 dark:border-teal-900 dark:bg-teal-950/30">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-800 dark:text-teal-300">Why this alert fired</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{exp.summary}</p>
      <ul className="mt-2 space-y-1">
        {exp.drivers.map((d, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className="font-medium">{d.feature}</span>
            <span className="tabular-nums text-foreground/80">{d.value}</span>
            <span className="text-muted-foreground">— {d.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AlertsView() {
  const { alerts, loadAlerts, applyAlertUpdate } = useSV();
  const [status, setStatus] = useState("ALL");
  const [severity, setSeverity] = useState("ALL");
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(
    () => alerts.filter((a) => (status === "ALL" || a.status === status) && (severity === "ALL" || a.severity === severity)),
    [alerts, status, severity],
  );

  const summary = useMemo(() => ({
    open: alerts.filter((a) => a.status === "OPEN").length,
    ack: alerts.filter((a) => a.status === "ACKNOWLEDGED").length,
    resolved: alerts.filter((a) => a.status === "RESOLVED").length,
    crit: alerts.filter((a) => a.status !== "RESOLVED" && a.severity === "CRITICAL").length,
  }), [alerts]);

  async function act(a: AlertDTO, action: "acknowledge" | "resolve" | "reopen") {
    setBusyId(a.id);
    try {
      const res = await apiFetch(`/api/alerts/${a.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Action failed");
      applyAlertUpdate({ id: a.id, status: action === "acknowledge" ? "ACKNOWLEDGED" : action === "resolve" ? "RESOLVED" : "OPEN" });
      toast.success(`Alert ${action === "reopen" ? "reopened" : action + "d"}`);
      void loadAlerts();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Alerts</h1>
        <p className="text-sm text-muted-foreground">Automated early-warning alerts routed to the assigned clinician. Critical alerts include patient ID, vitals and timestamp.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Open" value={summary.open} tone={summary.crit > 0 ? "danger" : summary.open > 0 ? "warn" : "good"} icon={<BellRing />} />
        <StatCard label="Critical unresolved" value={summary.crit} tone={summary.crit > 0 ? "danger" : "good"} sub="need clinician review" />
        <StatCard label="Acknowledged" value={summary.ack} sub="being managed" />
        <StatCard label="Resolved" value={summary.resolved} tone="good" sub="closed episodes" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            <SelectItem value="OPEN">Open</SelectItem>
            <SelectItem value="ACKNOWLEDGED">Acknowledged</SelectItem>
            <SelectItem value="RESOLVED">Resolved</SelectItem>
          </SelectContent>
        </Select>
        <Select value={severity} onValueChange={setSeverity}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All severities</SelectItem>
            <SelectItem value="CRITICAL">Critical</SelectItem>
            <SelectItem value="WARNING">Warning</SelectItem>
            <SelectItem value="INFO">Info (system)</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">{filtered.length} alert{filtered.length === 1 ? "" : "s"}</span>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<CheckCheck className="size-8" />} title="No alerts match this filter" hint="New alerts appear here in realtime as the pipeline classifies incoming readings." />
      ) : (
        <ScrollArea className="max-h-[64vh] pr-2">
          <ul className="space-y-2.5">
            {filtered.map((a) => (
              <li key={a.id}>
                <Card className={cn("p-0", a.status !== "RESOLVED" && a.severity === "CRITICAL" && "border-rose-200 dark:border-rose-900")}>
                  <CardContent className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold", SEVERITY_STYLES[a.severity])}>{a.severity}</span>
                        <span className="text-sm font-semibold">{a.title}</span>
                        <Badge variant="outline" className={cn("text-[10px]", STATUS_STYLE[a.status])}>{a.status}</Badge>
                        <Badge variant="secondary" className="text-[10px]">{a.type.replaceAll("_", " ")}</Badge>
                        <Badge variant="outline" className="text-[10px] text-muted-foreground">via {a.trigger}</Badge>
                      </div>
                      <span className="text-[11px] text-muted-foreground">{timeAgo(a.createdAt)} · {new Date(a.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{a.message}</p>
                    {(() => {
                      const exp = alertExplanation(a);
                      return exp ? <WhyCard exp={exp} /> : null;
                    })()}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-muted-foreground">
                        Patient {a.patientMrn ?? a.patientId}{a.patientName ? ` · ${a.patientName}` : ""}{a.clinicianName ? ` · clinician ${a.clinicianName}` : ""}
                        {a.acknowledgedAt ? ` · ack ${timeAgo(a.acknowledgedAt)}` : ""}
                        {a.resolvedAt ? ` · resolved ${timeAgo(a.resolvedAt)}` : ""}
                      </p>
                      <div className="flex items-center gap-1.5">
                        {a.status === "OPEN" && (
                          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={busyId === a.id} onClick={() => act(a, "acknowledge")}>
                            <Check className="size-3" /> Acknowledge
                          </Button>
                        )}
                        {a.status !== "RESOLVED" ? (
                          <Button size="sm" variant="secondary" className="h-7 gap-1 text-xs" disabled={busyId === a.id} onClick={() => act(a, "resolve")}>
                            <CheckCheck className="size-3" /> Resolve
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" disabled={busyId === a.id} onClick={() => act(a, "reopen")}>
                            <RotateCcw className="size-3" /> Reopen
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </ScrollArea>
      )}
    </div>
  );
}
