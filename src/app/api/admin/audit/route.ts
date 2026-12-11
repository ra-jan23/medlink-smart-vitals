import { db } from "@/lib/db";
import { requireClinician } from "@/lib/auth";
import { handle, json } from "@/lib/api";

export const dynamic = "force-dynamic";

/** GET /api/admin/audit?take=100 — accountability trail (UK GDPR Art. 5(2)). */
export async function GET(req: Request) {
  return handle(async () => {
    await requireClinician();
    const url = new URL(req.url);
    const take = Math.min(200, Math.max(1, Number(url.searchParams.get("take") ?? 100)));
    const logs = await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take });
    return json({
      logs: logs.map((l) => ({
        id: l.id, actorType: l.actorType, actorName: l.actorName, action: l.action,
        target: l.target, detail: l.detail, createdAt: l.createdAt.toISOString(),
      })),
    });
  });
}
