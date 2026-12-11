import { handle, json, readJson, HttpError } from "@/lib/api";
import { ingestReadings, requireDeviceKey, type IncomingReading } from "@/lib/pipeline";
import { startWatchdog } from "@/lib/watchdog";

export const dynamic = "force-dynamic";

/**
 * POST /api/iot/ingest — IoT-style data feed (req. 2 & 3).
 * Authenticated with a shared device API key; accepts a batch of readings
 * from the device-fleet simulator (edge layer) and runs the full pipeline.
 */
export async function POST(req: Request) {
  return handle(async () => {
    requireDeviceKey(req);
    const body = await readJson<{ readings: IncomingReading[] } | IncomingReading[]>(req);
    const readings = Array.isArray(body) ? body : body.readings;
    if (!Array.isArray(readings) || readings.length === 0) throw new HttpError(400, "readings[] required");
    if (readings.length > 500) throw new HttpError(413, "Batch too large (max 500)");
    startWatchdog();
    const summary = await ingestReadings(readings);
    return json({ ok: true, ...summary });
  });
}
