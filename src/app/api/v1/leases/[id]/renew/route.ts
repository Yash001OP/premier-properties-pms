import { requireAuth } from "@/server/auth/session";
import { ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import { renewLease, renewLeaseSchema } from "@/server/modules/tenants/tenants.service";

export const POST = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const body = await parseJsonBody(request, renewLeaseSchema);
    return ok(await renewLease(ctx, id, body, requestId));
  }
);
