"use client";

import { useCallback, useEffect, useState } from "react";
import { toast, Toaster } from "sonner";
import {
  CircleStop, DatabaseZap, FlaskConical, Pause, Play, Plus, ScrollText, Users, Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api-client";
import { useSV } from "@/components/sv/store";
import type { AuditEntry, SimStatus, UserInfo } from "@/components/sv/types";
import { RiskBadge, timeAgo } from "@/components/sv/shared";

// ---------------------------------------------------------------------------
// Admin console: staff, patients, edge-simulator control (fault injection,
// interval, storm) and the UK GDPR audit trail.
// ---------------------------------------------------------------------------

export function AdminView() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Administration</h1>
        <p className="text-sm text-muted-foreground">Staff, patient assignments, edge-simulator control and the accountability audit trail.</p>
      </div>
      <Tabs defaultValue="simulator">
        <TabsList>
          <TabsTrigger value="simulator" className="gap-1.5"><Zap className="size-3.5" /> Edge simulator</TabsTrigger>
          <TabsTrigger value="staff" className="gap-1.5"><Users className="size-3.5" /> Staff</TabsTrigger>
          <TabsTrigger value="patients" className="gap-1.5"><DatabaseZap className="size-3.5" /> Patients</TabsTrigger>
          <TabsTrigger value="audit" className="gap-1.5"><ScrollText className="size-3.5" /> Audit trail</TabsTrigger>
        </TabsList>
        <TabsContent value="simulator"><SimulatorPanel /></TabsContent>
        <TabsContent value="staff"><StaffPanel /></TabsContent>
        <TabsContent value="patients"><PatientsPanel /></TabsContent>
        <TabsContent value="audit"><AuditPanel /></TabsContent>
      </Tabs>
      <Toaster richColors position="top-right" closeButton />
    </div>
  );
}

/* ------------------------------ simulator -------------------------------- */

function SimulatorPanel() {
  const { sim, setSim, loadHealth, loadDashboard } = useSV();
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await apiFetch("/api/admin/simulator", { cache: "no-store" });
      if (res.ok) setSim(await res.json());
    } catch { /* ignore */ }
  }, [setSim]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function send(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      const res = await apiFetch("/api/admin/simulator", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Command failed");
      toast.success(`Simulator: ${action} OK`);
      await Promise.all([refresh(), loadHealth(), loadDashboard()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Command failed");
    } finally {
      setBusy(false);
    }
  }

  if (!sim) return <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Checking simulator status…</CardContent></Card>;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="flex items-center justify-between text-sm"><span>Device fleet</span>
          <Badge variant={sim.online ? "default" : "destructive"}>{sim.online ? "connected" : "unreachable"}</Badge>
        </CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">{sim.running ? "Streaming readings" : "Paused"}</p>
              <p className="text-xs text-muted-foreground">{sim.devices} simulated wearables · batch POST every {sim.intervalSec}s</p>
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={sim.running} onCheckedChange={(v) => send("config", { running: v })} disabled={busy || !sim.online} aria-label="Toggle simulator" />
              {sim.running ? <Pause className="size-3.5 text-muted-foreground" /> : <Play className="size-3.5 text-muted-foreground" />}
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between text-xs">
              <Label className="text-muted-foreground">Ingestion interval</Label>
              <span className="tabular-nums font-medium">{sim.intervalSec}s</span>
            </div>
            <Slider className="mt-2" min={3} max={60} step={1} value={[sim.intervalSec]} onValueCommit={(v) => send("config", { intervalSec: v[0] })} onValueChange={(v) => setSim({ ...sim, intervalSec: v[0] })} disabled={busy || !sim.online} />
            <p className="mt-1 text-[10px] text-muted-foreground">Drag and release to change the IoT feed cadence.</p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <Kv k="Batches sent" v={sim.postsSent !== undefined ? String(sim.postsSent) : "—"} />
            <Kv k="Readings sent" v={sim.readingsSent !== undefined ? String(sim.readingsSent) : "—"} />
            <Kv k="POST errors" v={sim.errors !== undefined ? String(sim.errors) : "—"} />
            <Kv k="Last batch" v={sim.lastPostAt ? timeAgo(sim.lastPostAt) : "—"} />
          </div>
          {sim.activeScenarios && sim.activeScenarios.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs dark:border-amber-900 dark:bg-amber-950/40">
              <p className="font-semibold text-amber-800 dark:text-amber-300">Active injected events</p>
              <ul className="mt-1 space-y-0.5 text-amber-700 dark:text-amber-400">
                {sim.activeScenarios.map((s, i) => <li key={i}>{s.mrn}: {s.key.replaceAll("_", " ")}</li>)}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Sensor-fault injection <span className="font-normal text-muted-foreground">(resilience testing — req. 9)</span></CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {Object.entries(sim.faultRates ?? {}).map(([k, v]) => (
            <div key={k}>
              <div className="flex items-center justify-between text-xs">
                <Label className="capitalize text-muted-foreground">{k} rate</Label>
                <span className="tabular-nums font-medium">{(v * 100).toFixed(1)}%</span>
              </div>
              <Slider
                className="mt-2" min={0} max={0.3} step={0.005}
                value={[v]}
                onValueChange={(nv) => setSim({ ...sim, faultRates: { ...sim.faultRates, [k]: nv[0] } })}
                onValueCommit={(nv) => send("config", { faults: { [k]: nv[0] } })}
                disabled={busy || !sim.online}
              />
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" variant="outline" className="gap-1.5" disabled={busy || !sim.online} onClick={() => send("storm")}>
              <FlaskConical className="size-3.5" /> Trigger deterioration storm
            </Button>
            <Button size="sm" variant="outline" className="gap-1.5" disabled={busy || !sim.online} onClick={() => send("config", { faults: { dropout: 0.01, flatline: 0.006, spike: 0.004, delay: 0.02 } })}>
              <CircleStop className="size-3.5" /> Reset faults
            </Button>
          </div>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            The storm injects clinical deterioration on 3 random patients and raises dropout/delay rates —
            use it to verify the alert engine fires correctly while the quality gate suppresses sensor faults.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 px-2.5 py-1.5">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{k}</p>
      <p className="text-sm font-semibold tabular-nums">{v}</p>
    </div>
  );
}

/* -------------------------------- staff ---------------------------------- */

function StaffPanel() {
  const { session } = useSV();
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "", specialty: "", role: "CLINICIAN" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/admin/users", { cache: "no-store" });
    if (res.ok) setUsers((await res.json()).users);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create() {
    setBusy(true);
    try {
      const res = await apiFetch("/api/admin/users", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Create failed");
      toast.success(`${form.name} added`);
      setOpen(false);
      setForm({ name: "", email: "", password: "", specialty: "", role: "CLINICIAN" });
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Create failed");
    } finally { setBusy(false); }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm">Staff accounts</CardTitle>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button size="sm" className="gap-1.5"><Plus className="size-3.5" /> Add clinician</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Add staff member</DialogTitle><DialogDescription>Credentials are stored as scrypt hashes; the new user can sign in immediately.</DialogDescription></DialogHeader>
            <div className="space-y-3">
              {([["name", "Full name"], ["email", "Work email"], ["password", "Temporary password (min 8 chars)"], ["specialty", "Specialty (optional)"]] as const).map(([k, label]) => (
                <div key={k} className="space-y-1">
                  <Label htmlFor={`staff-${k}`} className="text-xs">{label}</Label>
                  <Input id={`staff-${k}`} type={k === "password" ? "password" : k === "email" ? "email" : "text"} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                </div>
              ))}
              <div className="space-y-1">
                <Label className="text-xs">Role</Label>
                <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CLINICIAN">Clinician</SelectItem>
                    <SelectItem value="ADMIN">Administrator</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter><Button onClick={create} disabled={busy || !form.name || !form.email || form.password.length < 8}>{busy ? "Creating…" : "Create account"}</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="max-h-[52vh]">
          <table className="w-full text-xs">
            <thead className="text-left text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-4 py-2">Name</th><th className="px-2 py-2">Email</th><th className="px-2 py-2">Role</th><th className="px-2 py-2">Specialty</th><th className="px-2 py-2">Patients</th></tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t">
                  <td className="px-4 py-2 font-medium">{u.name}{session?.id === u.id && <span className="ml-1 text-[10px] text-teal-600">(you)</span>}</td>
                  <td className="px-2 py-2 text-muted-foreground">{u.email}</td>
                  <td className="px-2 py-2"><Badge variant={u.role === "ADMIN" ? "default" : "secondary"} className="text-[10px]">{u.role}</Badge></td>
                  <td className="px-2 py-2 text-muted-foreground">{u.specialty ?? "—"}</td>
                  <td className="px-2 py-2 text-muted-foreground">{u.patients?.length ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}

/* ------------------------------- patients -------------------------------- */

function PatientsPanel() {
  const { patients, loadDashboard, session } = useSV();
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", ageYears: "65", sex: "F", riskCategory: "MEDIUM", diabetic: false, clinicianId: "", conditions: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await apiFetch("/api/admin/users", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users);
        setForm((f) => ({ ...f, clinicianId: f.clinicianId || (data.users.find((u: UserInfo) => u.role === "CLINICIAN")?.id ?? "") }));
      }
    })();
  }, []);

  async function create() {
    setBusy(true);
    try {
      const res = await apiFetch("/api/patients", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.name, ageYears: Number(form.ageYears), sex: form.sex,
          riskCategory: form.riskCategory, diabetic: form.diabetic, clinicianId: form.clinicianId,
          conditions: form.conditions.split(",").map((s) => s.trim()).filter(Boolean),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Create failed");
      toast.success(`${form.name} enrolled — the simulator registers their wearable within 60s`);
      setOpen(false);
      setForm({ name: "", ageYears: "65", sex: "F", riskCategory: "MEDIUM", diabetic: false, clinicianId: users.find((u) => u.role === "CLINICIAN")?.id ?? "", conditions: "" });
      await loadDashboard();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Create failed");
    } finally { setBusy(false); }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm">Patient roster ({patients.length})</CardTitle>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button size="sm" className="gap-1.5"><Plus className="size-3.5" /> Enrol patient</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Enrol a new patient</DialogTitle><DialogDescription>A synthetic wearable is provisioned automatically; MRN and portal code are generated.</DialogDescription></DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1"><Label className="text-xs">Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="space-y-1"><Label className="text-xs">Age</Label><Input type="number" value={form.ageYears} onChange={(e) => setForm({ ...form, ageYears: e.target.value })} /></div>
              <div className="space-y-1"><Label className="text-xs">Sex</Label><Select value={form.sex} onValueChange={(v) => setForm({ ...form, sex: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="F">Female</SelectItem><SelectItem value="M">Male</SelectItem></SelectContent></Select></div>
              <div className="space-y-1"><Label className="text-xs">Risk category</Label><Select value={form.riskCategory} onValueChange={(v) => setForm({ ...form, riskCategory: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="LOW">Low</SelectItem><SelectItem value="MEDIUM">Medium</SelectItem><SelectItem value="HIGH">High</SelectItem></SelectContent></Select></div>
              <div className="space-y-1"><Label className="text-xs">Assigned clinician</Label><Select value={form.clinicianId} onValueChange={(v) => setForm({ ...form, clinicianId: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{users.filter((u) => u.role === "CLINICIAN").map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent></Select></div>
              <div className="col-span-2 space-y-1"><Label className="text-xs">Conditions (comma-separated)</Label><Input value={form.conditions} onChange={(e) => setForm({ ...form, conditions: e.target.value })} placeholder="hypertension, type 2 diabetes" /></div>
              <div className="col-span-2 flex items-center gap-2 text-xs"><Switch id="new-diabetic" checked={form.diabetic} onCheckedChange={(v) => setForm({ ...form, diabetic: v })} /><Label htmlFor="new-diabetic" className="text-muted-foreground">Diabetic — monitor blood glucose</Label></div>
            </div>
            <DialogFooter><Button onClick={create} disabled={busy || !form.name || !form.clinicianId}>{busy ? "Enrolling…" : "Enrol patient"}</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="max-h-[52vh]">
          <table className="w-full text-xs">
            <thead className="text-left text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-4 py-2">Patient</th><th className="px-2 py-2">MRN</th><th className="px-2 py-2">Risk</th><th className="px-2 py-2">Clinician</th><th className="px-2 py-2">Device</th><th className="px-2 py-2">Last label</th></tr>
            </thead>
            <tbody>
              {patients.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="px-4 py-2 font-medium">{p.name} <span className="font-normal text-muted-foreground">({p.ageYears}y {p.sex})</span></td>
                  <td className="px-2 py-2 text-muted-foreground">{p.mrn}</td>
                  <td className="px-2 py-2"><RiskBadge risk={p.riskCategory} /></td>
                  <td className="px-2 py-2 text-muted-foreground">{p.clinicianName}</td>
                  <td className={cn("px-2 py-2", p.deviceStatus === "ONLINE" ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400")}>{p.deviceStatus.toLowerCase()}</td>
                  <td className="px-2 py-2">{p.lastLabel ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      </CardContent>
      {session?.role !== "ADMIN" && <CardContent className="text-xs text-muted-foreground">Administrator access is required to modify patients.</CardContent>}
    </Card>
  );
}

/* --------------------------------- audit --------------------------------- */

function AuditPanel() {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchLogs = useCallback(async () => {
    const res = await apiFetch("/api/admin/audit?take=150", { cache: "no-store" });
    return res.ok ? ((await res.json()).logs as AuditEntry[]) : null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchLogs().then((rows) => {
      if (cancelled) return;
      if (rows) setLogs(rows);
      setLoading(false);
    }).catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [fetchLogs]);

  const refresh = useCallback(async () => {
    setLoading(true);
    const rows = await fetchLogs();
    if (rows) setLogs(rows);
    setLoading(false);
  }, [fetchLogs]);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm">Audit trail <span className="font-normal text-muted-foreground">(UK GDPR Art. 5(2) accountability)</span></CardTitle>
        <Button size="sm" variant="outline" onClick={refresh} disabled={loading}>Refresh</Button>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="max-h-[56vh]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-card text-left text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-4 py-2">When</th><th className="px-2 py-2">Actor</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Target</th><th className="px-2 py-2">Detail</th></tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-t align-top">
                  <td className="whitespace-nowrap px-4 py-1.5 text-muted-foreground">{new Date(l.createdAt).toLocaleString()}</td>
                  <td className="px-2 py-1.5"><Badge variant="outline" className="text-[9px]">{l.actorType}</Badge> <span className="text-muted-foreground">{l.actorName ?? ""}</span></td>
                  <td className="px-2 py-1.5 font-medium">{l.action}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">{l.target ?? "—"}</td>
                  <td className="max-w-72 truncate px-2 py-1.5 text-muted-foreground" title={l.detail ?? undefined}>{l.detail ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
