"use client";

import { create } from "zustand";
import { apiFetch } from "@/lib/api-client";
import type {
  AlertDTO, HealthStatus, Kpis, PatientSession, PatientSummary, ReadingPoint, SessionUser, SimStatus,
} from "@/components/sv/types";

export type View = "dashboard" | "patient" | "alerts" | "model" | "admin" | "docs" | "portal";

interface SVState {
  booted: boolean;
  session: SessionUser | null;
  portal: PatientSession | null;
  view: View;
  selectedPatientId: string | null;
  patients: PatientSummary[];
  alerts: AlertDTO[];
  kpis: Kpis | null;
  series: Record<string, ReadingPoint[]>;
  socketState: "connecting" | "open" | "closed";
  health: HealthStatus | null;
  sim: SimStatus | null;

  setBooted: (b: boolean) => void;
  setSession: (s: SessionUser | null) => void;
  setPortal: (p: PatientSession | null) => void;
  setView: (v: View, patientId?: string | null) => void;
  setSocketState: (s: "connecting" | "open" | "closed") => void;
  setHealth: (h: HealthStatus | null) => void;
  setSim: (s: SimStatus | null) => void;

  loadDashboard: () => Promise<void>;
  loadAlerts: () => Promise<void>;
  loadHealth: () => Promise<void>;
  applyReading: (p: {
    patientId: string; t: number; hr: number | null; spo2: number | null;
    sys: number | null; dia: number | null; temp: number | null; glu: number | null;
    label: string | null; quality: string; battery?: number | null;
  }) => void;
  applyAlert: (a: AlertDTO) => void;
  applyAlertUpdate: (u: { id: string; status: string }) => void;
  applyDevice: (d: { patientId: string; deviceStatus: string; lastSeenAt?: string | null }) => void;
}

const MAX_POINTS = 90;

export const useSV = create<SVState>((set, get) => ({
  booted: false,
  session: null,
  portal: null,
  view: "dashboard",
  selectedPatientId: null,
  patients: [],
  alerts: [],
  kpis: null,
  series: {},
  socketState: "connecting",
  health: null,
  sim: null,

  setBooted: (b) => set({ booted: b }),
  setSession: (s) => set({ session: s }),
  setPortal: (p) => set({ portal: p }),
  setView: (v, patientId) => set({ view: v, selectedPatientId: patientId ?? null }),
  setSocketState: (s) => set({ socketState: s }),
  setHealth: (h) => set({ health: h }),
  setSim: (s) => set({ sim: s }),

  loadDashboard: async () => {
    const res = await apiFetch("/api/dashboard", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    set({
      kpis: data.kpis,
      patients: data.patients,
      series: data.series,
      alerts: data.recentAlerts ?? get().alerts,
    });
  },

  loadAlerts: async () => {
    const res = await apiFetch("/api/alerts", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    set({ alerts: data.alerts });
  },

  loadHealth: async () => {
    try {
      const res = await apiFetch("/api/system/health", { cache: "no-store" });
      if (res.ok) set({ health: await res.json() });
    } catch { /* ignore */ }
  },

  applyReading: (p) => {
    set((st) => {
      const series = { ...st.series };
      const arr = [...(series[p.patientId] ?? []), {
        t: p.t, hr: p.hr, spo2: p.spo2, sys: p.sys, dia: p.dia, temp: p.temp, glu: p.glu,
        label: p.label, quality: p.quality,
      }];
      while (arr.length > MAX_POINTS) arr.shift();
      series[p.patientId] = arr;

      const patients = st.patients.map((pt) =>
        pt.id === p.patientId
          ? {
              ...pt,
              lastLabel: (p.label as PatientSummary["lastLabel"]) ?? pt.lastLabel,
              lastSeenAt: new Date().toISOString(),
              deviceStatus: "ONLINE",
              deviceBattery: p.battery ?? pt.deviceBattery,
              latest: {
                t: p.t, hr: p.hr, spo2: p.spo2, sys: p.sys, dia: p.dia,
                temp: p.temp, glu: p.glu, label: p.label, quality: p.quality,
              },
            }
          : pt,
      );
      return { series, patients };
    });
  },

  applyAlert: (a) => {
    set((st) => {
      const alerts = [a, ...st.alerts.filter((x) => x.id !== a.id)].slice(0, 120);
      const patients = st.patients.map((pt) =>
        pt.id === a.patientId
          ? { ...pt, openAlerts: pt.openAlerts + 1, criticalOpen: pt.criticalOpen + (a.severity === "CRITICAL" ? 1 : 0) }
          : pt,
      );
      const kpis = st.kpis
        ? {
            ...st.kpis,
            openAlerts: st.kpis.openAlerts + (a.status === "OPEN" ? 1 : 0),
            criticalOpen: st.kpis.criticalOpen + (a.severity === "CRITICAL" && a.status === "OPEN" ? 1 : 0),
          }
        : st.kpis;
      return { alerts, patients, kpis };
    });
  },

  applyAlertUpdate: (u) => {
    set((st) => ({
      alerts: st.alerts.map((a) => (a.id === u.id ? { ...a, status: u.status as AlertDTO["status"] } : a)),
    }));
  },

  applyDevice: (d) => {
    set((st) => ({
      patients: st.patients.map((pt) =>
        pt.id === d.patientId
          ? { ...pt, deviceStatus: d.deviceStatus, lastSeenAt: d.lastSeenAt ?? pt.lastSeenAt }
          : pt,
      ),
    }));
  },
}));
