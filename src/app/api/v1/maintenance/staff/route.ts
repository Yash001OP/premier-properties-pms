import { requireAuth } from "@/server/auth/session";
import { ok, withApiHandler } from "@/server/http/response";
import { listAssignableStaff } from "@/server/modules/maintenance/maintenance.service";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  const branchId = request.nextUrl.searchParams.get("branchId") ?? undefined;
  const staff = await listAssignableStaff(ctx, branchId);
  return ok(staff);
});
