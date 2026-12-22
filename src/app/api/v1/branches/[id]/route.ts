import { requireAuth } from "@/server/auth/session";
import { ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  archiveBranch,
  getBranchById,
  updateBranch,
  updateBranchSchema,
} from "@/server/modules/admin/admin.service";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const branch = await getBranchById(ctx, id);
    return ok(branch);
  }
);

export const PATCH = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const body = await parseJsonBody(request, updateBranchSchema);
    const branch = await updateBranch(ctx, id, body, requestId);
    return ok(branch);
  }
);

export const DELETE = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const branch = await archiveBranch(ctx, id, requestId);
    return ok(branch);
  }
);
