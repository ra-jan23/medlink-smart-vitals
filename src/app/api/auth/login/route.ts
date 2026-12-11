import { db } from "@/lib/db";
import { verifyPassword, setClinicianSession, createClinicianToken } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { audit } from "@/lib/bus";
import { startWatchdog } from "@/lib/watchdog";
import { rateLimit, clientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handle(async () => {
    // Brute-force guard: 10 attempts / 5 min / IP (online-attack mitigation).
    const rl = rateLimit(`clinlogin:${clientIp(req)}`, 10, 5 * 60 * 1000);
    if (!rl.ok) {
      await audit({ actorType: "SYSTEM", action: "LOGIN_RATE_LIMITED", target: clientIp(req) });
      throw new HttpError(429, `Too many sign-in attempts. Try again in ${rl.retryAfterSec}s.`);
    }
    const { email, password } = await readJson<{ email: string; password: string }>(req);
    if (!email || !password) throw new HttpError(400, "Email and password are required");

    const clinician = await db.clinician.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (!clinician || !verifyPassword(password, clinician.passwordHash)) {
      await audit({ actorType: "SYSTEM", action: "LOGIN_FAILED", target: email });
      throw new HttpError(401, "Invalid email or password");
    }

    const user = { id: clinician.id, email: clinician.email, name: clinician.name, role: clinician.role as "ADMIN" | "CLINICIAN" };
    await setClinicianSession(user);
    startWatchdog();
    await audit({ actorType: clinician.role === "ADMIN" ? "ADMIN" : "CLINICIAN", actorId: clinician.id, actorName: clinician.name, action: "LOGIN_SUCCESS" });
    // token: same signed session as the cookie, returned for clients that
    // cannot hold cookies (e.g. embedded-preview iframes) — sent as Bearer.
    return json({ user, token: createClinicianToken(user) });
  });
}
