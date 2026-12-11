import { io, type Socket } from "socket.io-client";
import { INTERNAL_EMIT_KEY, REALTIME_PORT } from "@/lib/env";
import { db } from "@/lib/db";

// ---------------------------------------------------------------------------
// Event bus: publishes pipeline events to the realtime hub (mini-service on
// port 3102) which fans them out to connected dashboards over socket.io.
// Also provides the audit-log helper (UK GDPR accountability — Article 5(2)).
// ---------------------------------------------------------------------------

const g = globalThis as unknown as { __svBus?: Socket };

function busClient(): Socket | null {
  if (g.__svBus && g.__svBus.connected) return g.__svBus;
  if (g.__svBus) return g.__svBus; // connecting — drop event rather than pile up
  try {
    const socket = io(`http://localhost:${REALTIME_PORT}`, {
      transports: ["websocket"],
      reconnection: true,
      reconnectionDelay: 2000,
      timeout: 4000,
      auth: { internalKey: INTERNAL_EMIT_KEY },
    });
    socket.on("connect_error", () => {/* hub may not be up yet; silent */});
    g.__svBus = socket;
    return socket;
  } catch {
    return null;
  }
}

export function emitEvent(event: string, payload: unknown): void {
  try {
    const s = busClient();
    if (s && s.connected) s.emit("broadcast", { event, payload });
  } catch {
    // realtime is best-effort; never break ingestion because of it
  }
}

export async function audit(entry: {
  actorType: "ADMIN" | "CLINICIAN" | "PATIENT" | "DEVICE" | "SYSTEM";
  actorId?: string;
  actorName?: string;
  action: string;
  target?: string;
  detail?: string;
}): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actorType: entry.actorType,
        actorId: entry.actorId,
        actorName: entry.actorName,
        action: entry.action,
        target: entry.target,
        detail: entry.detail ? entry.detail.slice(0, 2000) : undefined,
      },
    });
  } catch (e) {
    console.error("[audit] failed to write audit log:", e);
  }
}
