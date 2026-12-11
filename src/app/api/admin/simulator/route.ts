import { requireAdmin } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/bus";
import { SIMULATOR_URL, DEVICE_API_KEY } from "@/lib/env";

export const dynamic = "force-dynamic";

/** GET — simulator status (proxied to the edge-device simulator service). */
export async function GET() {
  return handle(async () => {
    await requireAdmin();
    try {
      const res = await fetch(`${SIMULATOR_URL}/health`, { signal: AbortSignal.timeout(1500) });
      const data = await res.json();
      return json({ online: true, ...data });
    } catch {
      return json({ online: false, running: false, intervalSec: 15, faultRates: {}, devices: 0 });
    }
  });
}

/** POST — control the simulator: config / inject event / storm. */
export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireAdmin();
    const body = await readJson<Record<string, unknown>>(req);
    const action = body.action as string;
    if (!["config", "inject", "storm"].includes(action)) throw new HttpError(400, "Unknown action");

    let simulatorPayload: Record<string, unknown>;
    if (action === "config") {
      simulatorPayload = { running: body.running, intervalSec: body.intervalSec, faults: body.faults };
    } else if (action === "inject") {
      if (!body.patientId || !body.scenario) throw new HttpError(400, "patientId and scenario required");
      simulatorPayload = { patientId: body.patientId, scenario: body.scenario, durationSec: body.durationSec ?? 180 };
    } else {
      simulatorPayload = {};
    }

    const endpoint = action === "config" ? "/config" : action === "inject" ? "/inject" : "/storm";
    const res = await fetch(`${SIMULATOR_URL}${endpoint}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-device-key": DEVICE_API_KEY },
      body: JSON.stringify(simulatorPayload),
      signal: AbortSignal.timeout(2500),
    });
    const data = await res.json();

    await audit({
      actorType: "ADMIN", actorId: session.id, actorName: session.name,
      action: `SIMULATOR_${action.toUpperCase()}`, target: JSON.stringify(simulatorPayload).slice(0, 300),
    });
    return json(data);
  });
}
