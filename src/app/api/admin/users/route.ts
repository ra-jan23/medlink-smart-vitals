import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json, readJson, HttpError } from "@/lib/api";
import { hashPassword } from "@/lib/auth";
import { audit } from "@/lib/bus";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    await requireClinician();
    const users = await db.clinician.findMany({
      select: { id: true, email: true, name: true, role: true, specialty: true, createdAt: true, patients: { select: { id: true, mrn: true, name: true } } },
      orderBy: [{ role: "desc" }, { name: "asc" }],
    });
    return json({ users });
  });
}

/** POST — admin creates a clinician account. */
export async function POST(req: Request) {
  return handle(async () => {
    const session = await requireClinician();
    if (session.role !== "ADMIN") throw new HttpError(403, "Administrator access required");
    const body = await readJson<{ email: string; name: string; password: string; role?: "ADMIN" | "CLINICIAN"; specialty?: string }>(req);
    if (!body.email || !body.name || !body.password) throw new HttpError(400, "email, name and password are required");
    if (body.password.length < 8) throw new HttpError(400, "Password must be at least 8 characters");

    const exists = await db.clinician.findUnique({ where: { email: body.email.toLowerCase().trim() } });
    if (exists) throw new HttpError(409, "A user with that email already exists");

    const user = await db.clinician.create({
      data: {
        email: body.email.toLowerCase().trim(), name: body.name,
        role: body.role ?? "CLINICIAN", specialty: body.specialty,
        passwordHash: hashPassword(body.password),
      },
    });
    await audit({ actorType: "ADMIN", actorId: session.id, actorName: session.name, action: "USER_CREATE", target: user.email });
    return json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } }, 201);
  });
}
