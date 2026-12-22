import { requireAuth } from "@/server/auth/session";
import { created, ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  addMaintenanceUpdate,
  addMaintenanceUpdateSchema,
  listMaintenanceUpdates,
} from "@/server/modules/maintenance/maintenance.service";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const updates = await listMaintenanceUpdates(ctx, id);
    return ok(updates);
  }
);

export const POST = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const body = await parseJsonBody(request, addMaintenanceUpdateSchema);
    const update = await addMaintenanceUpdate(ctx, id, body, requestId);
    return created(update);
  }
);
