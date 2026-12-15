import { requireAuth } from "@/server/auth/session";
import { ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  getComplianceById,
  updateCompliance,
  updateComplianceSchema,
} from "@/server/modules/compliance/compliance.service";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const item = await getComplianceById(ctx, id);
    return ok(item);
  }
);

export const PATCH = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const body = await parseJsonBody(request, updateComplianceSchema);
    const item = await updateCompliance(ctx, id, body, requestId);
    return ok(item);
  }
);
