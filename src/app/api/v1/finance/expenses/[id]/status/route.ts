import { requireAuth } from "@/server/auth/session";
import { ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  updateExpenseStatus,
  updateExpenseStatusSchema,
} from "@/server/modules/finance/finance.service";

export const PATCH = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const body = await parseJsonBody(request, updateExpenseStatusSchema);
    const updated = await updateExpenseStatus(ctx, id, body, requestId);
    return ok(updated);
  }
);
