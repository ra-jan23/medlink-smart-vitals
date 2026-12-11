"use client";

import { useState } from "react";
import { toast, Toaster } from "sonner";
import { Activity, ArrowRight, KeyRound, Lock, Mail, ShieldCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSV } from "@/components/sv/store";
import { apiFetch } from "@/lib/api-client";
import { storeToken } from "@/lib/session-token";
import { DemoVideoButton } from "@/components/sv/demo-video";

// ---------------------------------------------------------------------------
// Sign-in for clinicians (RBAC: clinician vs administrator) and the optional
// patient portal (own-data-only view, requirement 5).
// ---------------------------------------------------------------------------

export function LoginView() {
  const { setSession, setPortal, loadDashboard, loadAlerts } = useSV();
  const [email, setEmail] = useState("a.chen@medlink.nhs.uk");
  const [password, setPassword] = useState("Demo#2026");
  const [busy, setBusy] = useState(false);
  const [portalCode, setPortalCode] = useState("");
  const [portalBusy, setPortalBusy] = useState(false);

  async function clinicianLogin(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Login failed");
      storeToken(data.token); // bearer fallback for cookie-blocked contexts
      setSession(data.user);
      await Promise.all([loadDashboard(), loadAlerts()]);
      toast.success(`Welcome back, ${data.user.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  async function portalLogin(e?: React.FormEvent) {
    e?.preventDefault();
    setPortalBusy(true);
    try {
      const res = await apiFetch("/api/portal/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: portalCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Invalid access code");
      storeToken(data.token); // bearer fallback for cookie-blocked contexts
      setPortal(data.patient);
      toast.success(`Signed in to the patient portal`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid access code");
    } finally {
      setPortalBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center gap-10 px-4 py-10 lg:flex-row lg:items-stretch">
        {/* brand panel */}
        <section className="flex max-w-lg flex-col justify-center gap-6">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md">
              <Activity className="size-6" />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">MedLink IPMS</h1>
              <p className="text-sm font-medium uppercase tracking-widest text-teal-700 dark:text-teal-400">Smart Vitals · Remote Patient Monitoring</p>
            </div>
          </div>
          <p className="text-lg leading-relaxed text-muted-foreground">
            Continuous IoT-style vital-sign ingestion, machine-learning risk
            classification (<span className="font-medium text-foreground">Normal / Warning / Critical</span>)
            and an early-warning alerting service for the assigned clinician — before a crisis develops.
          </p>
          <ul className="space-y-2.5 text-sm text-muted-foreground">
            <li className="flex items-start gap-2.5"><ShieldCheck className="mt-0.5 size-4 text-teal-600" /> Role-based access: clinicians see only their own patients; patients only their own data</li>
            <li className="flex items-start gap-2.5"><Activity className="mt-0.5 size-4 text-teal-600" /> Live pipeline: ingest → data-quality gate → ML model → alert engine → realtime dashboard</li>
            <li className="flex items-start gap-2.5"><UserRound className="mt-0.5 size-4 text-teal-600" /> Fully simulated, synthetic data — no real patient information is processed (UK GDPR)</li>
          </ul>
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
            Prototype for education (CMS22301). Not a medical device. All patient data on this system is simulated.
          </p>
        </section>

        {/* login cards */}
        <Card className="w-full max-w-md self-center shadow-lg">
          <Tabs defaultValue="clinician">
            <CardHeader>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="clinician" className="gap-1.5"><Lock className="size-3.5" /> Clinician</TabsTrigger>
                <TabsTrigger value="portal" className="gap-1.5"><KeyRound className="size-3.5" /> Patient portal</TabsTrigger>
              </TabsList>
            </CardHeader>
            <CardContent>
              <TabsContent value="clinician">
                <CardTitle className="text-lg">Staff sign-in</CardTitle>
                <CardDescription className="mt-1">Clinicians and administrators of the MedLink trust.</CardDescription>
                <form onSubmit={clinicianLogin} className="mt-4 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="email">Work email</Label>
                    <div className="relative">
                      <Mail className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                      <Input id="email" type="email" autoComplete="username" className="pl-8" value={email} onChange={(e) => setEmail(e.target.value)} required />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="password">Password</Label>
                    <div className="relative">
                      <Lock className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                      <Input id="password" type="password" autoComplete="current-password" className="pl-8" value={password} onChange={(e) => setPassword(e.target.value)} required />
                    </div>
                  </div>
                  <Button type="submit" className="w-full gap-2" disabled={busy}>
                    {busy ? "Signing in…" : <>Sign in <ArrowRight className="size-4" /></>}
                  </Button>
                </form>
                <div className="mt-4 rounded-lg border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                  <p className="font-semibold text-foreground">Demo accounts</p>
                  <p>Clinician — <code className="rounded bg-muted px-1">a.chen@medlink.nhs.uk</code> / <code className="rounded bg-muted px-1">Demo#2026</code></p>
                  <p>Administrator — <code className="rounded bg-muted px-1">admin@medlink.nhs.uk</code> / <code className="rounded bg-muted px-1">MedLink#2026</code></p>
                  <p className="mt-1">Also: j.okafor@medlink.nhs.uk · s.khan@medlink.nhs.uk (Demo#2026)</p>
                </div>
                <div className="mt-3">
                  <DemoVideoButton variant="secondary" className="w-full gap-2" label="Watch the 5-minute project demo" />
                  <p className="mt-1 text-center text-[10px] text-muted-foreground">Silent walkthrough with subtitles — the whole system in one video.</p>
                </div>
              </TabsContent>

              <TabsContent value="portal">
                <CardTitle className="text-lg">Patient portal</CardTitle>
                <CardDescription className="mt-1">Enter the access code from your care team to see your own readings.</CardDescription>
                <form onSubmit={portalLogin} className="mt-4 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="code">Access code</Label>
                    <div className="relative">
                      <KeyRound className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                      <Input id="code" inputMode="numeric" placeholder="6-digit code" className="pl-8 tracking-[0.3em]" value={portalCode} onChange={(e) => setPortalCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))} required />
                    </div>
                  </div>
                  <Button type="submit" variant="secondary" className="w-full gap-2" disabled={portalBusy || portalCode.length !== 6}>
                    {portalBusy ? "Checking…" : <>Open my portal <ArrowRight className="size-4" /></>}
                  </Button>
                </form>
                <div className="mt-4 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                  <p className="font-semibold text-foreground">Demo code</p>
                  <p>Patient Fatima Noor (SV-1005): <code className="rounded bg-muted px-1">581204</code> — shows only her own data.</p>
                </div>
              </TabsContent>
            </CardContent>
          </Tabs>
        </Card>
      </main>
      <footer className="mx-auto w-full max-w-6xl px-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] text-center text-[11px] text-muted-foreground">
        MedLink Community Health Trust · Intelligent Systems &amp; Emerging Technologies (CMS22301) · simulated data only
      </footer>
      <Toaster richColors position="top-right" closeButton />
    </div>
  );
}
