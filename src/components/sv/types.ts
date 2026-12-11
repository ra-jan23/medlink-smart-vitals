// Shared client-side types mirroring the API contracts.
export type Role = "ADMIN" | "CLINICIAN";
export type Label = "NORMAL" | "WARNING" | "CRITICAL";
export type Risk = "LOW" | "MEDIUM" | "HIGH";

export interface SessionUser {
  id: string; email: string; name: string; role: Role;
}
export interface PatientSession {
  patientId: string; mrn: string; name: string;
}

export interface ReadingPoint {
  t: number;
  hr: number | null; spo2: number | null; sys: number | null; dia: number | null;
  temp: number | null; glu: number | null;
  label?: string | null; quality?: string;
}

export interface ThresholdsDTO {
  hrMin: number | null; hrMax: number | null;
  spo2Min: number | null; sysMin: number | null; sysMax: number | null;
  diasMax: number | null; tempMin: number | null; tempMax: number | null;
  glucoseMin: number | null; glucoseMax: number | null;
  updatedAt?: string | null;
}

export interface PatientSummary {
  id: string; mrn: string; name: string; ageYears: number; sex: string;
  riskCategory: Risk; conditions: string[]; diabetic: boolean;
  clinicianId?: string; clinicianName: string;
  deviceStatus: string; deviceBattery?: number; deviceRssi?: number;
  lastSeenAt: string | null; lastLabel: Label | null;
  openAlerts: number; criticalOpen: number;
  thresholds?: ThresholdsDTO | null;
  series?: ReadingPoint[];
  latest?: ReadingPoint | null;
  stale?: boolean;
}

export interface AlertExplanation {
  summary: string;
  drivers: { feature: string; value: string; detail: string }[];
}

export interface AlertDTO {
  id: string; patientId: string;
  patientName?: string; patientMrn?: string; patientRisk?: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
  type: string; title: string; message: string;
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
  trigger: string; createdAt: string;
  payload?: string;
  acknowledgedAt?: string | null; resolvedAt?: string | null;
  clinicianName?: string;
}

export interface Kpis {
  patients: number; onlineDevices: number; staleDevices: number;
  openAlerts: number; criticalOpen: number; readingsLastHour: number;
  dataQualityPct: number; activeModel: string;
}

export interface ModelRunDTO {
  id: string; modelName: "RULES" | "LOGREG" | "MLP" | "FOREST"; version: string;
  samples: number; isActive: boolean; trainSeconds: number;
  metrics: {
    evaluation?: {
      confusion: number[][]; accuracy: number; macroPrecision: number;
      macroRecall: number; macroF1: number; criticalRecall: number;
      perClass: { label: string; precision: number; recall: number; f1: number; support: number }[];
    };
    classDistribution?: { normal: number; warning: number; critical: number };
    trainSize?: number; testSize?: number; losses?: number[];
    avgInferenceMs?: number;
    baseline?: { accuracy: number; criticalRecall: number; macroF1: number };
    split?: { kind: string; patientsTotal: number; patientsTrain: number; patientsTest: number };
  };
  createdAt: string;
}

export interface SimStatus {
  online: boolean;
  running: boolean; intervalSec: number; devices: number;
  faultRates: Record<string, number>;
  lastPostOk?: boolean; lastPostAt?: string | null;
  postsSent?: number; readingsSent?: number; errors?: number;
  uptimeSec?: number;
  activeScenarios?: { mrn: string; key: string }[];
}

export interface HealthStatus {
  db: boolean; realtime: boolean;
  simulator: boolean | null; // true=running, false=paused, null=unreachable
  model: string | null; time: string;
}

export interface PredictionResult {
  modelName: "RULES" | "LOGREG" | "MLP" | "FOREST";
  probs: number[]; label: Label; ruleLabel: Label;
  explanation: { feature: string; contribution: number }[] | null;
  activeModel: string;
}

export interface TestCheck {
  id: string; req: string; name: string; pass: boolean; detail: string; ms: number;
}
export interface TestResult {
  passed: number; total: number; allPassed: boolean; ranAt: string; checks: TestCheck[];
}

export interface AuditEntry {
  id: string; actorType: string; actorName: string | null; action: string;
  target: string | null; detail: string | null; createdAt: string;
}

export interface UserInfo {
  id: string; email: string; name: string; role: Role;
  specialty?: string | null; patients?: { id: string; mrn: string; name: string }[];
}
