// ---------------------------------------------------------------------------
// MedLink IPMS — Device-fleet simulator (microservice #1, port 3101)
// Plays the role of the patients' wearables ("edge layer"): generates vital-sign
// readings every intervalSec and POSTs batches to the cloud ingestion API.
// Also simulates realistic sensor faults: dropout (missing readings), flatline,
// implausible spikes and delayed delivery — the pipeline must handle all of
// them without raising false alerts.
// ---------------------------------------------------------------------------
interface Device {
  id: string; mrn: string; risk: string; diabetic: boolean;
  baseline: { hr: number; spo2: number; sys: number; dia: number; temp: number; glu: number };
  battery: number; rssi: number;
  frozen: Map<string, { value: number; ticks: number }>;
  scenario: { key: string; d: Record<string, number>; startedAt: number; durationMs: number } | null;
  missedTicks: number;
}

import { requireEnv } from "../shared-env";

const PORT = 3101;
const API_BASE = process.env.NEXT_API_URL || "http://localhost:3000";
const DEVICE_API_KEY = requireEnv("DEVICE_API_KEY");

const state = {
  running: true,
  intervalSec: 5,
  devices: [] as Device[],
  faultRates: { dropout: 0.01, flatline: 0.006, spike: 0.004, delay: 0.02 } as Record<string, number>,
  lastPostOk: false,
  lastPostAt: 0,
  postsSent: 0,
  readingsSent: 0,
  errors: 0,
  startedAt: Date.now(),
  loop: null as Timer | null,
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (v: number, sd: number) => v + (Math.random() * 2 - 1) * sd;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

async function fetchRoster(): Promise<void> {
  try {
    const res = await fetch(`${API_BASE}/api/iot/roster`, {
      headers: { "x-device-key": DEVICE_API_KEY },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`roster ${res.status}`);
    const data = (await res.json()) as {
      patients: { id: string; mrn: string; risk: string; diabetic: boolean; baseline: Record<string, number> }[];
    };
    const known = new Set(state.devices.map((d) => d.id));
    for (const p of data.patients) {
      if (!known.has(p.id)) {
        state.devices.push({
          id: p.id, mrn: p.mrn, risk: p.risk, diabetic: p.diabetic,
          baseline: {
            hr: p.baseline.hr ?? 72, spo2: p.baseline.spo2 ?? 97, sys: p.baseline.sys ?? 124,
            dia: p.baseline.dia ?? 78, temp: p.baseline.temp ?? 36.6, glu: p.baseline.glu ?? 105,
          },
          battery: 55 + Math.floor(Math.random() * 45), rssi: -55 - Math.floor(Math.random() * 20),
          frozen: new Map(), scenario: null, missedTicks: 0,
        });
        console.log(`[sim] registered device for ${p.mrn}`);
      }
    }
    const rosterIds = new Set(data.patients.map((p) => p.id));
    state.devices = state.devices.filter((d) => rosterIds.has(d.id));
  } catch (e) {
    console.log(`[sim] roster fetch failed (${e instanceof Error ? e.message : e}) — retrying in 10s`);
  }
}

function circadian(): number {
  const h = new Date().getHours();
  return 0.95 + 0.05 * Math.sin(((h - 6) / 24) * 2 * Math.PI);
}

function scenarioDelta(dev: Device): Record<string, number> {
  if (!dev.scenario) return {};
  const elapsed = Date.now() - dev.scenario.startedAt;
  const ramp = 60_000; // 60s ramp up, hold, ramp down in the last 25%
  let amp: number;
  if (elapsed < ramp) amp = elapsed / ramp;
  else if (elapsed > dev.scenario.durationMs * 0.75) {
    amp = Math.max(0, 1 - (elapsed - dev.scenario.durationMs * 0.75) / (dev.scenario.durationMs * 0.25));
  } else amp = 1;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(dev.scenario.d)) out[k] = v * amp;
  return out;
}

function generateReading(dev: Device) {
  const circ = circadian();
  const ev = scenarioDelta(dev);
  const reading: Record<string, number | null> = {
    heartRate: clamp(dev.baseline.hr * circ + (ev.hr ?? 0) + jitter(0, 2.4), 34, 190),
    spo2: clamp(dev.baseline.spo2 + (ev.spo2 ?? 0) + jitter(0, 0.6), 60, 100),
    systolic: dev.baseline.sys * (0.985 + 0.015 * circ) + (ev.sys ?? 0) + jitter(0, 3),
    diastolic: dev.baseline.dia + (ev.dia ?? 0) + jitter(0, 2.4),
    temperature: dev.baseline.temp + (ev.temp ?? 0) + jitter(0, 0.07),
    glucose: dev.diabetic ? clamp(dev.baseline.glu * circ + (ev.glu ?? 0) + jitter(0, 6), 30, 480) : null,
  };
  if (!dev.diabetic) reading.glucose = null;

  // --- sensor faults (the cloud pipeline must handle these gracefully) ------

  // 1. implausible spike (must be caught by the plausibility gate)
  if (Math.random() < (state.faultRates.spike ?? 0)) {
    const key = Math.random() < 0.5 ? "heartRate" : "systolic";
    reading[key] = key === "heartRate" ? 240 + Math.random() * 40 : 270 + Math.random() * 30;
  }

  // 2. flatline: freeze a vital at its current value for 4 consecutive ticks
  for (const [key, frozen] of dev.frozen) {
    reading[key] = frozen.value;
    frozen.ticks -= 1;
    if (frozen.ticks <= 0) dev.frozen.delete(key);
  }
  if (dev.frozen.size === 0 && Math.random() < (state.faultRates.flatline ?? 0)) {
    const key = ["heartRate", "spo2", "temperature"][Math.floor(Math.random() * 3)];
    dev.frozen.set(key, { value: Number((reading[key] as number).toFixed(2)), ticks: 4 });
  }

  // 3. partial dropout: missing fields (quality gate should note, not alert)
  if (Math.random() < (state.faultRates.dropout ?? 0)) {
    reading.heartRate = null;
    if (Math.random() < 0.5) reading.spo2 = null;
  }

  return reading;
}

function deviceBatteryTick(dev: Device) {
  dev.battery = Math.max(4, dev.battery - (Math.random() < 0.15 ? 1 : 0));
  dev.rssi = clamp(dev.rssi + Math.round(jitter(0, 3)), -92, -42);
}

async function postBatch() {
  if (!state.running || state.devices.length === 0) return;
  const readings: Record<string, unknown>[] = [];
  for (const dev of state.devices) {
    // occasional full device dropout: skip this tick entirely
    if (Math.random() < (state.faultRates.dropout ?? 0) * 0.5) { dev.missedTicks++; continue; }
    dev.missedTicks = 0;
    deviceBatteryTick(dev);
    const r = generateReading(dev);
    const delayed = Math.random() < (state.faultRates.delay ?? 0);
    readings.push({
      patientId: dev.id,
      collectedAt: new Date(delayed ? Date.now() - 40_000 - Math.random() * 60_000 : Date.now()).toISOString(),
      ...r,
      battery: dev.battery,
      rssi: dev.rssi,
      source: "IOT_SIM",
    });
  }
  if (readings.length === 0) return;
  try {
    const res = await fetch(`${API_BASE}/api/iot/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-device-key": DEVICE_API_KEY },
      body: JSON.stringify({ readings }),
      signal: AbortSignal.timeout(8000),
    });
    state.lastPostOk = res.ok;
    state.lastPostAt = Date.now();
    state.postsSent++;
    state.readingsSent += readings.length;
    if (!res.ok) { state.errors++; console.log(`[sim] ingest POST ${res.status}`); }
  } catch (e) {
    state.errors++;
    state.lastPostOk = false;
    console.log(`[sim] ingest POST failed: ${e instanceof Error ? e.message : e}`);
  }
}

function startLoop() {
  if (state.loop) clearInterval(state.loop);
  state.loop = setInterval(() => { void postBatch(); }, state.intervalSec * 1000);
  state.loop.unref?.();
}

// ------------------------- tiny control REST API ---------------------------
const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const key = req.headers.get("x-device-key");
    const authed = key === DEVICE_API_KEY;

    if (url.pathname === "/health") {
      return Response.json({
        running: state.running,
        intervalSec: state.intervalSec,
        devices: state.devices.length,
        faultRates: state.faultRates,
        lastPostOk: state.lastPostOk,
        lastPostAt: state.lastPostAt ? new Date(state.lastPostAt).toISOString() : null,
        postsSent: state.postsSent,
        readingsSent: state.readingsSent,
        errors: state.errors,
        uptimeSec: Math.floor((Date.now() - state.startedAt) / 1000),
        activeScenarios: state.devices.filter((d) => d.scenario).map((d) => ({ mrn: d.mrn, key: d.scenario?.key })),
      });
    }

    if (!authed) return Response.json({ error: "Invalid device key" }, { status: 401 });

    if (url.pathname === "/config" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { running?: boolean; intervalSec?: number; faults?: Record<string, number> };
      if (typeof body.running === "boolean") state.running = body.running;
      if (typeof body.intervalSec === "number" && body.intervalSec >= 2 && body.intervalSec <= 120) {
        state.intervalSec = body.intervalSec;
        startLoop();
      }
      if (body.faults) {
        for (const [k, v] of Object.entries(body.faults)) {
          if (k in state.faultRates && typeof v === "number") state.faultRates[k] = Math.min(0.5, Math.max(0, v));
        }
      }
      return Response.json({ ok: true, ...await healthBody() });
    }

    if (url.pathname === "/inject" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { patientId?: string; scenario?: string; durationSec?: number };
      const dev = state.devices.find((d) => d.id === body.patientId);
      if (!dev) return Response.json({ error: "Unknown patient/device" }, { status: 404 });
      const catalog: Record<string, Record<string, number>> = {
        tachycardia: { hr: 58 },
        bradycardia: { hr: -22 },
        desaturation: { spo2: -8.5, hr: 10 },
        hypertensive_crisis: { sys: 52, dia: 22 },
        hypotension: { sys: -38, dia: -18 },
        fever: { temp: 2.3, hr: 14 },
        hypoglycemia: { glu: -68 },
        hyperglycemia: { glu: 145 },
        multi_deterioration: { hr: 34, spo2: -5.5, temp: 1.3 },
      };
      const d = catalog[body.scenario ?? ""];
      if (!d) return Response.json({ error: `Unknown scenario. Available: ${Object.keys(catalog).join(", ")}` }, { status: 400 });
      if (body.scenario === "hypoglycemia" && !dev.diabetic) {
        return Response.json({ error: "Patient is not diabetic — glucose is not monitored" }, { status: 400 });
      }
      dev.scenario = { key: body.scenario!, d, startedAt: Date.now(), durationMs: (body.durationSec ?? 180) * 1000 };
      console.log(`[sim] injected ${body.scenario} on ${dev.mrn}`);
      return Response.json({ ok: true, mrn: dev.mrn, scenario: body.scenario });
    }

    if (url.pathname === "/storm" && req.method === "POST") {
      const eligible = state.devices;
      const picks = [...eligible].sort(() => Math.random() - 0.5).slice(0, 3);
      const catalog = ["tachycardia", "desaturation", "hypertensive_crisis", "fever", "multi_deterioration"];
      const injected: string[] = [];
      picks.forEach((dev, i) => {
        if (dev.scenario) return;
        const key = catalog[i % catalog.length];
        const map: Record<string, Record<string, number>> = {
          tachycardia: { hr: 58 }, desaturation: { spo2: -8.5, hr: 10 },
          hypertensive_crisis: { sys: 52, dia: 22 }, fever: { temp: 2.3, hr: 14 },
          multi_deterioration: { hr: 34, spo2: -5.5, temp: 1.3 },
        };
        dev.scenario = { key, d: map[key], startedAt: Date.now(), durationMs: 240_000 };
        injected.push(`${dev.mrn}:${key}`);
      });
      state.faultRates.dropout = Math.min(0.5, (state.faultRates.dropout ?? 0) + 0.05);
      state.faultRates.delay = Math.min(0.5, (state.faultRates.delay ?? 0) + 0.05);
      return Response.json({ ok: true, injected, faultRates: state.faultRates });
    }

    return new Response("Not found", { status: 404 });
  },
});

async function healthBody() {
  return {
    running: state.running, intervalSec: state.intervalSec, devices: state.devices.length,
    faultRates: state.faultRates,
  };
}

console.log(`Device simulator listening on port ${PORT}`);

// bootstrap: fetch roster, retry until Next.js is ready, then start the loop
void (async () => {
  for (let i = 0; i < 60 && state.devices.length === 0; i++) {
    await fetchRoster();
    if (state.devices.length === 0) await sleep(10_000);
  }
  startLoop();
  // refresh roster every 60s (new patients added by admin)
  setInterval(() => { void fetchRoster(); }, 60_000).unref?.();
})();
