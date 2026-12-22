import { requireAuth } from "@/server/auth/session";
import { ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  getLandlordById,
  updateLandlord,
  updateLandlordSchema,
} from "@/server/modules/landlords/landlords.service";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    return ok(await getLandlordById(ctx, id));
  }
);

export const PATCH = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const body = await parseJsonBody(request, updateLandlordSchema);
    const updated = await updateLandlord(ctx, id, body, requestId);
    return ok(updated);
  }
);
