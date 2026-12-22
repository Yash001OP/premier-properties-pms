import { requireAuth } from "@/server/auth/session";
import { ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  getLease,
  updateLease,
  updateLeaseSchema,
} from "@/server/modules/tenants/tenants.service";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    return ok(await getLease(ctx, id));
  }
);

export const PATCH = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const body = await parseJsonBody(request, updateLeaseSchema);
    return ok(await updateLease(ctx, id, body, requestId));
  }
);
