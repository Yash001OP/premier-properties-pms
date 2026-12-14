import { requireAuth } from "@/server/auth/session";
import { ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  approveLandlordPayout,
  approvePayoutSchema,
} from "@/server/modules/finance/finance.service";

export const POST = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const body = await parseJsonBody(request, approvePayoutSchema);
    const updated = await approveLandlordPayout(ctx, id, body, requestId);
    return ok(updated);
  }
);
