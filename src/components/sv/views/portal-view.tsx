"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, BatteryMedium, Bell, HeartPulse, LogOut, ShieldCheck, Thermometer, Wind, Droplets, Gauge } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSV } from "@/components/sv/store";
import type { ReadingPoint } from "@/components/sv/types";
import { VitalTrend, bandsFor } from "@/components/sv/charts";
import { LabelPill, timeAgo } from "@/components/sv/shared";
import { apiFetch } from "@/lib/api-client";
import { storeToken } from "@/lib/session-token";

// ---------------------------------------------------------------------------
// Patient portal — optional patient-facing view (requirement 5): strictly the
// signed-in patient's own data, plain-language, reassurance-first.
// ---------------------------------------------------------------------------

interface PortalData {
  patient: {
    mrn: string; name: string; ageYears: number; sex: string; riskCategory: string;
    conditions: string[]; diabetic: boolean;
    clinicianName: string; clinicianSpecialty: string | null;
    deviceStatus: string; deviceBattery: number; lastSeenAt: string | null;
  };
  series: ReadingPoint[];
  latest: ReadingPoint | null;
  alerts: { id: string; severity: string; title: string; summary: string; createdAt: string; status: string }[];
}

export function PortalView() {
  const { setPortal } = useSV();
  const [data, setData] = useState<PortalData | null>(null);
  const [err, setErr] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch("/api/portal/me", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setData(await res.json());
      setErr(false);
    } catch {
      setErr(true);
    }
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 10_000); return () => clearInterval(t); }, [load]);

  async function logout() {
    storeToken(null);
    await apiFetch("/api/portal/login", { method: "DELETE" });
    setPortal(null);
  }

  const refreshIn = data ? Math.max(0, 10 - Math.floor((Date.now() - (data.latest?.t ?? 0)) / 1000)) : 0;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Activity className="size-4" /></span>
          <div className="leading-tight">
            <p className="text-sm font-semibold">My Smart Vitals</p>
            <p className="text-[10px] uppercase tracking-widest text-teal-700 dark:text-teal-400">MedLink patient portal</p>
          </div>
          <Button variant="ghost" size="sm" className="ml-auto gap-1.5" onClick={logout}><LogOut className="size-4" /> Sign out</Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-6">
        {!data ? (
          <p className="py-20 text-center text-sm text-muted-foreground">{err ? "Session expired — please sign in again." : "Loading your readings…"}</p>
        ) : (
          <>
            <Card className="border-teal-200 bg-teal-50/60 dark:border-teal-900 dark:bg-teal-950/30">
              <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 p-4 text-sm">
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Monitoring</p>
                  <p className="font-semibold">{data.patient.name}</p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Care team</p>
                  <p className="font-medium">{data.patient.clinicianName} <span className="text-xs font-normal text-muted-foreground">· {data.patient.clinicianSpecialty}</span></p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Your device</p>
                  <p className="flex items-center gap-1.5 font-medium">
                    {data.patient.deviceStatus === "ONLINE" ? <span className="size-2 rounded-full bg-emerald-500 sv-live-dot" /> : <span className="size-2 rounded-full bg-amber-500" />}
                    {data.patient.deviceStatus.toLowerCase()} · battery {data.patient.deviceBattery}%
                  </p>
                </div>
                <div className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                  <ShieldCheck className="size-4 text-teal-600" /> You are viewing only your own data
                </div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <PortalVital icon={<HeartPulse className="size-4" />} label="Heart rate" value={data.latest?.hr?.toFixed(0) ?? "—"} unit="bpm" />
              <PortalVital icon={<Wind className="size-4" />} label="Blood oxygen" value={data.latest?.spo2?.toFixed(0) ?? "—"} unit="%" />
              <PortalVital icon={<Gauge className="size-4" />} label="Blood pressure" value={data.latest?.sys?.toFixed(0) ?? "—"} unit={`/${data.latest?.dia?.toFixed(0) ?? "—"} mmHg`} />
              <PortalVital icon={<Thermometer className="size-4" />} label="Temperature" value={data.latest?.temp?.toFixed(1) ?? "—"} unit="°C" />
              {data.patient.diabetic && (
                <PortalVital icon={<Droplets className="size-4" />} label="Glucose" value={data.latest?.glu?.toFixed(0) ?? "—"} unit="mg/dL" />
              )}
              <PortalVital icon={<BatteryMedium className="size-4" />} label="Last reading" value={timeAgo(data.latest?.t ?? data.patient.lastSeenAt)} unit="" />
            </div>

            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-sm font-semibold">Your last 24 hours</CardTitle></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Heart rate (bpm)</p>
                  <VitalTrend data={data.series.map((r) => ({ t: r.t, v: r.hr }))} unit="bpm" {...bandsFor("hr", null)} height={150} />
                </div>
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Blood oxygen (%)</p>
                  <VitalTrend data={data.series.map((r) => ({ t: r.t, v: r.spo2 }))} unit="%" {...bandsFor("spo2", null)} height={150} color="#059669" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold"><Bell className="size-4 text-amber-500" /> Notifications from your care team</CardTitle>
              </CardHeader>
              <CardContent>
                {data.alerts.length === 0 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">Nothing to report — all your readings look steady.</p>
                ) : (
                  <ul className="space-y-2">
                    {data.alerts.map((a) => (
                      <li key={a.id} className="rounded-lg border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-medium">{a.title}</p>
                          <Badge variant="outline" className="text-[10px]">{a.status.toLowerCase()}</Badge>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{a.summary}</p>
                        <p className="mt-1 text-[10px] text-muted-foreground">{timeAgo(a.createdAt)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <p className="pb-2 text-center text-[11px] leading-relaxed text-muted-foreground">
              Updated automatically every 10 seconds{refreshIn > 0 ? "" : ""}. This portal is informational and does not replace medical advice.
              If you feel unwell, contact your care team or call NHS 111. · Simulated data for education (CMS22301).
            </p>
          </>
        )}
      </main>
      <footer className="mt-auto border-t bg-card/70 pb-[env(safe-area-inset-bottom)]">
        <p className="mx-auto max-w-5xl px-4 py-3 text-center text-[11px] text-muted-foreground">
          MedLink Community Health Trust · patient portal · your data is processed under UK GDPR with due regard for confidentiality
        </p>
      </footer>
    </div>
  );
}

function PortalVital({ icon, label, value, unit }: { icon: React.ReactNode; label: string; value: string; unit: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-4">
        <span className="flex size-9 items-center justify-center rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-950 dark:text-teal-300">{icon}</span>
        <div className="leading-tight">
          <p className="text-[11px] text-muted-foreground">{label}</p>
          <p className="text-lg font-semibold tabular-nums">
            {value} {unit && <span className="text-xs font-normal text-muted-foreground">{unit}</span>}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
