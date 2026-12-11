import { handle, json, readJson } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { reseed } from "@/lib/seed";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * POST /api/admin/seed { confirm: true } — wipe + reseed the demo dataset.
 * Bootstrap: if no clinician accounts exist yet (first run), seeding is allowed
 * without a session so the system can be initialised.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const clinicianCount = await db.clinician.count();
    if (clinicianCount > 0) await requireAdmin();
    const { confirm } = await readJson<{ confirm?: boolean }>(req);
    if (!confirm) return json({ error: "Send { confirm: true } to wipe and reseed" }, 400);
    const result = await reseed();
    return json({ ok: true, ...result });
  });
}
