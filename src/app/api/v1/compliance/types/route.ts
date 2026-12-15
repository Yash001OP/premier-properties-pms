import { requireAuth } from "@/server/auth/session";
import { ok, withApiHandler } from "@/server/http/response";
import { listComplianceTypes } from "@/server/modules/compliance/compliance.service";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  const types = await listComplianceTypes(ctx);
  return ok(types);
});
