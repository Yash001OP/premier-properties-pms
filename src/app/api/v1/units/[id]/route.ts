import { requireAuth } from "@/server/auth/session";
import { ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  getUnitById,
  updateUnit,
  updateUnitSchema,
} from "@/server/modules/units/units.service";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    return ok(await getUnitById(ctx, id));
  }
);

export const PATCH = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const body = await parseJsonBody(request, updateUnitSchema);
    const updated = await updateUnit(ctx, id, body, requestId);
    return ok(updated);
  }
);
