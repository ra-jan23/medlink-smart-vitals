import { db } from "@/lib/db";
import { handle, json, HttpError } from "@/lib/api";
import { DEVICE_API_KEY } from "@/lib/env";
import { startWatchdog } from "@/lib/watchdog";

export const dynamic = "force-dynamic";

/** GET /api/iot/roster — device-fleet configuration (edge bootstrap). */
export async function GET(req: Request) {
  return handle(async () => {
    const key = req.headers.get("x-device-key");
    if (key !== DEVICE_API_KEY) throw new HttpError(401, "Invalid device key");
    startWatchdog();
    const patients = await db.patient.findMany({
      select: { id: true, mrn: true, riskCategory: true, diabetic: true, baseline: true },
    });
    return json({
      intervalSec: 5,
      patients: patients.map((p) => ({
        id: p.id, mrn: p.mrn, risk: p.riskCategory, diabetic: p.diabetic,
        baseline: JSON.parse(p.baseline || "{}"),
      })),
    });
  });
}
