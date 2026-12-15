import { requireAuth } from "@/server/auth/session";
import { assertPermission } from "@/server/authorization/policy";
import { ok, withApiHandler } from "@/server/http/response";
import { processQueuedReceiptJobs } from "@/server/jobs/receipt-pdf";


export const POST = withApiHandler(async (request) => {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    // cron path
  } else {
    const ctx = await requireAuth(request);
    assertPermission(ctx, "finance:write");
  }

  const limitParam = request.nextUrl.searchParams.get("limit");
  const limit = Math.min(50, Math.max(1, Number(limitParam ?? 10) || 10));
  const result = await processQueuedReceiptJobs(limit);
  return ok(result);
});
