import { clearClinicianSession, getClinicianSession } from "@/lib/auth";
import { handle, json } from "@/lib/api";
import { audit } from "@/lib/bus";

export const dynamic = "force-dynamic";

export async function POST() {
  return handle(async () => {
    const s = await getClinicianSession();
    if (s) await audit({ actorType: s.role === "ADMIN" ? "ADMIN" : "CLINICIAN", actorId: s.id, actorName: s.name, action: "LOGOUT" });
    await clearClinicianSession();
    return json({ ok: true });
  });
}
