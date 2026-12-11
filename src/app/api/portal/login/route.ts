import { db } from "@/lib/db";
import { setPatientSession, clearPatientSession, getPatientSession, createPatientToken } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/bus";
import { rateLimit, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** POST /api/portal/login { code } — patient-portal sign-in (own data only). */
export async function POST(req: Request) {
  return handle(async () => {
    // Brute-force guard for the 6-digit access code: 8 attempts / 5 min / IP.
    // (A full lockout + CAPTCHA would need durable storage — see limitations.)
    const rl = rateLimit(`portal:${clientIp(req)}`, 8, 5 * 60 * 1000);
    if (!rl.ok) {
      await audit({ actorType: "SYSTEM", action: "PORTAL_LOGIN_RATE_LIMITED", target: clientIp(req) });
      throw new HttpError(429, `Too many attempts. Try again in ${rl.retryAfterSec}s.`);
    }
    const { code } = await readJson<{ code: string }>(req);
    if (!code) throw new HttpError(400, "Access code required");
    const patient = await db.patient.findUnique({ where: { portalCode: code.trim().toUpperCase() } });
    if (!patient) {
      await audit({ actorType: "SYSTEM", action: "PORTAL_LOGIN_FAILED", target: code });
      throw new HttpError(401, "Invalid access code");
    }
    await setPatientSession({ patientId: patient.id, mrn: patient.mrn, name: patient.name });
    await audit({ actorType: "PATIENT", actorId: patient.id, actorName: patient.name, action: "PORTAL_LOGIN" });
    return json({ patient: { patientId: patient.id, mrn: patient.mrn, name: patient.name }, token: createPatientToken({ patientId: patient.id, mrn: patient.mrn, name: patient.name }) });
  });
}

/** GET /api/portal/login — current portal session. */
export async function GET() {
  return handle(async () => {
    const s = await getPatientSession();
    return json({ patient: s });
  });
}

/** DELETE /api/portal/login — portal logout. */
export async function DELETE() {
  return handle(async () => {
    const s = await getPatientSession();
    if (s) await audit({ actorType: "PATIENT", actorId: s.patientId, actorName: s.name, action: "PORTAL_LOGOUT" });
    await clearPatientSession();
    return json({ ok: true });
  });
}
