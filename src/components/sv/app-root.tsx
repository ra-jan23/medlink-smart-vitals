"use client";

import { useCallback, useEffect, useRef } from "react";
import { io, type Socket } from "socket.io-client";
import { Toaster, toast } from "sonner";
import {
  Activity, BellRing, FlaskConical, HeartPulse, LayoutDashboard, LogOut, Settings2,
  Smartphone, UserRound, BookOpenText, Wifi, WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useSV, type View } from "@/components/sv/store";
import { apiFetch } from "@/lib/api-client";
import { storeToken } from "@/lib/session-token";
import type { AlertDTO } from "@/components/sv/types";
import { LoginView } from "@/components/sv/views/login-view";
import { DashboardView } from "@/components/sv/views/dashboard-view";
import { PatientView } from "@/components/sv/views/patient-view";
import { AlertsView } from "@/components/sv/views/alerts-view";
import { AdminView } from "@/components/sv/views/admin-view";
import { PortalView } from "@/components/sv/views/portal-view";
import { DocsView } from "@/components/sv/views/docs-view";
import { ModelLabView } from "@/components/sv/views/model-lab-view";
import { DemoVideoButton } from "@/components/sv/demo-video";
import { timeAgo } from "@/components/sv/shared";

// ---------------------------------------------------------------------------
// App root: session bootstrap, realtime socket, view routing, shell chrome.
// Single-page application — all views render inside this shell (preview panel
// only exposes the / route) with client-side navigation.
// ---------------------------------------------------------------------------

const NAV: { id: View; label: string; icon: React.ReactNode; adminOnly?: boolean }[] = [
  { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard className="size-4" /> },
  { id: "alerts", label: "Alerts", icon: <BellRing className="size-4" /> },
  { id: "model", label: "Model Lab", icon: <FlaskConical className="size-4" /> },
  { id: "admin", label: "Admin", icon: <Settings2 className="size-4" />, adminOnly: true },
  { id: "docs", label: "Documentation", icon: <BookOpenText className="size-4" /> },
];

export default function SmartVitalsApp() {
  const {
    booted, session, portal, view, selectedPatientId, socketState, health, alerts,
    setBooted, setSession, setPortal, setView, setSocketState, setHealth,
    loadDashboard, loadAlerts, loadHealth, applyReading, applyAlert, applyAlertUpdate, applyDevice,
  } = useSV();
  const socketRef = useRef<Socket | null>(null);

  // ---- session bootstrap --------------------------------------------------
  const bootstrap = useCallback(async () => {
    try {
      const res = await apiFetch("/api/auth/me", { cache: "no-store" });
      const data = await res.json();
      if (data.kind === "clinician") {
        setSession(data.user);
        await Promise.all([loadDashboard(), loadAlerts()]);
      } else if (data.kind === "patient") {
        setPortal(data.patient);
      }
    } catch {
      /* network hiccup — show login */
    } finally {
      setBooted(true);
    }
  }, [setSession, setPortal, setBooted, loadDashboard, loadAlerts]);

  useEffect(() => { void bootstrap(); }, [bootstrap]);

  // ---- realtime socket ----------------------------------------------------
  useEffect(() => {
    if (!session) return;
    const socket = io("/?XTransformPort=3102", {
      transports: ["websocket", "polling"],
      forceNew: true,
      reconnection: true,
      reconnectionAttempts: 999,
      reconnectionDelay: 1500,
      timeout: 10000,
    });
    socketRef.current = socket;
    socket.on("connect", () => setSocketState("open"));
    socket.on("disconnect", () => setSocketState("closed"));
    socket.on("connect_error", () => setSocketState("closed"));

    socket.on("reading", (p: Parameters<typeof applyReading>[0]) => applyReading(p));
    socket.on("alert", (a: AlertDTO) => {
      applyAlert({ ...a, patientName: undefined });
      if (a.severity === "CRITICAL" && a.status === "OPEN") {
        toast.error(a.title, { description: a.message.slice(0, 160), duration: 8000 });
      } else if (a.severity === "WARNING") {
        toast.warning(a.title, { description: a.message.slice(0, 140), duration: 5000 });
      }
    });
    socket.on("alert:update", (u: { id: string; status: string }) => applyAlertUpdate(u));
    socket.on("device", (d: { patientId: string; deviceStatus: string; lastSeenAt?: string }) => {
      applyDevice(d);
      if (d.deviceStatus === "OFFLINE") toast.info("Sensor dropout detected", { description: "A wearable stopped sending readings. Watchdog raised an INFO alert." });
    });

    return () => { socket.disconnect(); socketRef.current = null; };
  }, [session, applyReading, applyAlert, applyAlertUpdate, applyDevice, setSocketState]);

  // ---- periodic health refresh --------------------------------------------
  useEffect(() => {
    if (!session) return;
    void loadHealth();
    const t = setInterval(() => { void loadHealth(); }, 15_000);
    return () => clearInterval(t);
  }, [session, loadHealth]);

  // ---- session guard ------------------------------------------------------
  if (!booted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <HeartPulse className="size-8 animate-pulse text-teal-600" />
          <p className="text-sm">Connecting to MedLink IPMS…</p>
        </div>
      </div>
    );
  }

  if (!session && !portal) {
    return (
      <>
        <LoginView />
        <Toaster richColors position="top-right" closeButton />
      </>
    );
  }

  if (!session && portal) {
    return (
      <>
        <PortalView />
        <Toaster richColors position="top-right" closeButton />
      </>
    );
  }

  const isAdmin = session?.role === "ADMIN";
  const openAlerts = alerts.filter((a) => a.status === "OPEN").length;
  const criticalOpen = alerts.filter((a) => a.status === "OPEN" && a.severity === "CRITICAL").length;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* ---------------- top bar ---------------- */}
      <header className="sticky top-0 z-40 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-3 sm:px-6">
          <button
            onClick={() => setView("dashboard")}
            className="flex items-center gap-2 rounded-lg px-1 py-0.5 focus-visible:outline-ring"
            aria-label="MedLink IPMS home"
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <Activity className="size-4.5" />
            </span>
            <span className="text-left leading-tight">
              <span className="block text-sm font-semibold tracking-tight">MedLink IPMS</span>
              <span className="block text-[10px] font-medium uppercase tracking-widest text-teal-700 dark:text-teal-400">Smart Vitals</span>
            </span>
          </button>

          <nav aria-label="Primary" className="ml-2 hidden items-center gap-1 md:flex">
            {NAV.filter((n) => !n.adminOnly || isAdmin).map((n) => (
              <button
                key={n.id}
                onClick={() => setView(n.id)}
                aria-current={view === n.id ? "page" : undefined}
                className={cn(
                  "relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  view === n.id || (n.id === "dashboard" && view === "patient")
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                {n.icon}
                {n.label}
                {n.id === "alerts" && openAlerts > 0 && (
                  <span className={cn("ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none", criticalOpen > 0 ? "bg-rose-500 text-white" : "bg-amber-400/90 text-amber-950")}>{openAlerts}</span>
                )}
              </button>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-2 rounded-full border bg-muted/50 px-2.5 py-1 text-[11px] text-muted-foreground sm:flex" title="Microservice status (edge simulator · realtime hub · database)">
              {health?.simulator === true ? <Wifi className="size-3.5 text-emerald-500" /> : <WifiOff className="size-3.5 text-rose-500" />}
              <span>{health?.simulator === true ? `${health.simulator ? "ingest" : ""}` : "sim offline"}</span>
              <span className="text-border">|</span>
              <span className={cn("size-1.5 rounded-full", health?.realtime ? "bg-emerald-500 sv-live-dot" : "bg-rose-500")} />
              <span>realtime</span>
              <span className="text-border">|</span>
              <span className="truncate max-w-28">{health?.model ?? "rules"}</span>
            </div>
            <div className="flex items-center gap-2" title={`Signed in as ${session?.name} (${session?.role})`}>
              <div className="hidden text-right leading-tight sm:block">
                <p className="text-xs font-semibold">{session?.name}</p>
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{isAdmin ? "Administrator" : "Clinician"}</p>
              </div>
              <span className="flex size-8 items-center justify-center rounded-full bg-accent text-accent-foreground">
                <UserRound className="size-4" />
              </span>
            </div>
            <Button
              variant="ghost" size="sm"
              onClick={async () => { storeToken(null); await apiFetch("/api/auth/logout", { method: "POST" }); setSession(null); setView("dashboard"); }}
            >
              <LogOut className="size-4" />
              <span className="sr-only sm:not-sr-only">Sign out</span>
            </Button>
          </div>
        </div>

        {/* mobile nav */}
        <nav aria-label="Primary mobile" className="scroll-slim flex items-center gap-1 overflow-x-auto border-t px-3 py-1.5 md:hidden">
          {NAV.filter((n) => !n.adminOnly || isAdmin).map((n) => (
            <button
              key={n.id}
              onClick={() => setView(n.id)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium",
                view === n.id || (n.id === "dashboard" && view === "patient")
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground",
              )}
            >
              {n.icon}
              {n.label}
              {n.id === "alerts" && openAlerts > 0 && (
                <span className={cn("rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none", criticalOpen > 0 ? "bg-rose-500 text-white" : "bg-amber-400/90 text-amber-950")}>{openAlerts}</span>
              )}
            </button>
          ))}
        </nav>
      </header>

      {/* ---------------- main content ---------------- */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-6 sm:py-6">
        {view === "dashboard" && <DashboardView />}
        {view === "patient" && selectedPatientId && <PatientView patientId={selectedPatientId} />}
        {view === "alerts" && <AlertsView />}
        {view === "model" && <ModelLabView />}
        {view === "admin" && isAdmin && <AdminView />}
        {view === "docs" && <DocsView />}
      </main>

      {/* ---------------- sticky footer ---------------- */}
      <footer className="mt-auto border-t bg-card/70 pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-3 py-3 text-[11px] text-muted-foreground sm:px-6">
          <p className="flex items-center gap-1.5">
            <Smartphone className="size-3.5" />
            MedLink Community Health Trust — Smart Vitals IPMS prototype (CMS22301)
            <DemoVideoButton variant="ghost" size="sm" className="ml-1 h-6 gap-1 px-2 text-[11px]" label="Watch demo" />
          </p>
          <p className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className={cn("size-1.5 rounded-full", socketState === "open" ? "bg-emerald-500 sv-live-dot" : "bg-rose-500")} />
              realtime {socketState}
            </span>
            <span className="text-border">·</span>
            <span>Model: {health?.model ?? "…"}</span>
            <span className="text-border">·</span>
            <span>Updated {timeAgo(health?.time ? new Date(health.time).getTime() : null)}</span>
            <span className="text-border">·</span>
            <span className="font-medium text-amber-700 dark:text-amber-400">Simulated data only — not a medical device</span>
          </p>
        </div>
      </footer>

      <Toaster richColors position="top-right" closeButton />
    </div>
  );
}
