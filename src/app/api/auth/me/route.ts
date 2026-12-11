import { getClinicianSession, getPatientSession } from "@/lib/auth";
import { handle, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const clinician = await getClinicianSession();
    if (clinician) return json({ kind: "clinician", user: clinician });
    const patient = await getPatientSession();
    if (patient) return json({ kind: "patient", patient });
    return json({ kind: "anonymous" });
  });
}
