import net from "net";
import { db } from "@/lib/db";
import { handle, json } from "@/lib/api";
import { SIMULATOR_URL } from "@/lib/env";
import { getActiveModel } from "@/lib/ml/model-store";

export const dynamic = "force-dynamic";

function probePort(port: number, timeoutMs = 900): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    const done = (ok: boolean) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function simulatorRunning(): Promise<boolean | null> {
  try {
    const res = await fetch(`${SIMULATOR_URL}/health`, { signal: AbortSignal.timeout(1200) });
    if (!res.ok) return false;
    const j = (await res.json()) as { running?: boolean };
    return j.running ?? false;
  } catch {
    return null;
  }
}

/** GET /api/system/health — service-mesh status for the dashboard footer. */
export async function GET() {
  return handle(async () => {
    const [dbOk, realtimeOk, simulatorOk, model] = await Promise.all([
      db.patient.count().then(() => true).catch(() => false),
      probePort(3102),
      simulatorRunning(),
      getActiveModel(),
    ]);
    return json({
      db: dbOk,
      realtime: realtimeOk,
      simulator: simulatorOk, // true = running, false = connected but paused, null = unreachable
      model: model ? `${model.name} ${model.version}` : null,
      time: new Date().toISOString(),
    });
  });
}
