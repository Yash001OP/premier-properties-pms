import { requireAuth } from "@/server/auth/session";
import { assertDirector } from "@/server/authorization/policy";
import { ok, withApiHandler } from "@/server/http/response";
import { runGoogleDrivePoc } from "@/server/integrations/storage/google-drive-oauth";

export const POST = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  assertDirector(ctx);
  return ok(await runGoogleDrivePoc(ctx.companyId));
});
