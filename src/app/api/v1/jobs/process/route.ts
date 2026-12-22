import { requireAuth } from "@/server/auth/session";
import { assertPermission } from "@/server/authorization/policy";
import { ok, withApiHandler } from "@/server/http/response";
import { processQueuedBackgroundJobs } from "@/server/jobs/process-background-job";
import { processReceivedAdobeWebhooks, queueAdobeReconcileJob } from "@/server/integrations/adobe-sign/adobe-reconcile";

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
  const jobs = await processQueuedBackgroundJobs(limit);
  const webhooks = await processReceivedAdobeWebhooks(limit);
  const reconcile = request.nextUrl.searchParams.get("reconcile") === "1"
    ? await queueAdobeReconcileJob()
    : null;
  return ok({ jobs, webhooks, reconcileJobId: reconcile?.id ?? null });
});
