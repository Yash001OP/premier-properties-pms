import { requireAuth } from "@/server/auth/session";
import { assertDirector } from "@/server/authorization/policy";
import { ForbiddenError } from "@/server/http/errors";
import { ok, withApiHandler } from "@/server/http/response";
import {
  isLondonHour,
  processDriveReconcileJob,
} from "@/server/jobs/drive-reconcile";

export const POST = withApiHandler(async (request) => {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  const force = request.nextUrl.searchParams.get("force") === "true";
  let companyId: string | undefined;

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    companyId = request.nextUrl.searchParams.get("companyId") ?? undefined;
  } else {
    const ctx = await requireAuth(request);
    assertDirector(ctx);
    companyId = ctx.companyId;
  }

  if (!force && !isLondonHour(new Date(), 2)) {
    throw new ForbiddenError(
      "Drive reconciliation runs at 02:00 Europe/London (pass force=true to override)"
    );
  }

  return ok(await processDriveReconcileJob(companyId));
});
