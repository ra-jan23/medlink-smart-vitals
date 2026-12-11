import { db } from "@/lib/db";
import { emitEvent } from "@/lib/bus";

// ---------------------------------------------------------------------------
// Watchdog: detects sensor dropout (missing/delayed readings) and surfaces it
// as an INFO alert — requirement 9: graceful handling WITHOUT false vital alerts.
// ---------------------------------------------------------------------------

const g = globalThis as unknown as { __svWatchdog?: NodeJS.Timeout };

const STALE_MS = 3 * 15_000;     // no reading for 45s (3× the 15s device cadence)
const OFFLINE_MS = 3 * 60_000;   // no reading for 3 minutes
const DROPOUT_ALERT_DEDUP_MS = 30 * 60 * 1000;

export function startWatchdog() {
  if (g.__svWatchdog) return;
  g.__svWatchdog = setInterval(() => {
    void tick();
  }, 10_000);
  // never keep the process alive just for the watchdog
  g.__svWatchdog.unref?.();
}

async function tick() {
  try {
    const patients = await db.patient.findMany({
      select: { id: true, name: true, mrn: true, lastSeenAt: true, deviceStatus: true, clinicianId: true },
    });
    const now = Date.now();
    for (const p of patients) {
      const lastSeen = p.lastSeenAt?.getTime() ?? 0;
      const silence = now - lastSeen;
      let next: "ONLINE" | "STALE" | "OFFLINE" | null = null;
      if (silence > OFFLINE_MS) next = "OFFLINE";
      else if (silence > STALE_MS) next = "STALE";
      else next = "ONLINE";

      if (next !== p.deviceStatus) {
        await db.patient.update({ where: { id: p.id }, data: { deviceStatus: next } });
        emitEvent("device", { patientId: p.id, deviceStatus: next, lastSeenAt: p.lastSeenAt?.toISOString() ?? null });

        if (next === "OFFLINE") {
          const recent = await db.alert.findFirst({
            where: {
              patientId: p.id, type: "SENSOR_DROPOUT",
              createdAt: { gte: new Date(now - DROPOUT_ALERT_DEDUP_MS) },
            },
          });
          if (!recent) {
            const alert = await db.alert.create({
              data: {
                patientId: p.id, clinicianId: p.clinicianId,
                severity: "INFO", type: "SENSOR_DROPOUT",
                title: `${p.name} (${p.mrn}) — sensor dropout detected`,
                message: `No readings received from the wearable of patient ${p.mrn} for over 3 minutes (last seen ${p.lastSeenAt?.toISOString() ?? "never"}). Monitoring continuity is broken — please check the device. No vital-sign alert has been raised to avoid false alarms.`,
                payload: JSON.stringify({ lastSeenAt: p.lastSeenAt, silenceMs: silence }),
                trigger: "SYSTEM",
              },
            });
            emitEvent("alert", {
              id: alert.id, patientId: p.id, clinicianId: p.clinicianId, severity: "INFO",
              type: alert.type, title: alert.title, message: alert.message, status: "OPEN",
              trigger: "SYSTEM", createdAt: alert.createdAt.toISOString(),
            });
          }
        }
      }
    }
  } catch (e) {
    // watchdog must never crash the server
    console.error("[watchdog] tick failed:", e);
  }
}
