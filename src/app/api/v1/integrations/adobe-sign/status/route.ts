import { requireAuth } from "@/server/auth/session";
import { assertDirector } from "@/server/authorization/policy";
import { ok, withApiHandler } from "@/server/http/response";
import { getAdobeConnectionStatus } from "@/server/integrations/adobe-sign/adobe-oauth";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  assertDirector(ctx);
  return ok(await getAdobeConnectionStatus(ctx.companyId));
});
