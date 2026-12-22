import { requireAuth } from "@/server/auth/session";
import { assertDirector } from "@/server/authorization/policy";
import { ok, withApiHandler } from "@/server/http/response";
import { listDriveReconcileFlags } from "@/server/jobs/drive-reconcile";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  assertDirector(ctx);
  const flags = await listDriveReconcileFlags();
  return ok(
    flags.map((row) => ({
      id: row.id,
      status: row.status,
      entityId: row.entityId,
      error: row.error,
      details: row.detailsJson,
      startedAt: row.startedAt.toISOString(),
    }))
  );
});
