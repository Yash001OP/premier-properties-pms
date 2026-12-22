import { requireAuth } from "@/server/auth/session";
import { assertDirector } from "@/server/authorization/policy";
import { ok, withApiHandler } from "@/server/http/response";
import { pingRedis } from "@/server/queue/redis";
import {
  getAdobeReconcileQueue,
  getAdobeWebhookQueue,
  getJobQueue,
} from "@/server/queue/queues";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  assertDirector(ctx);
  const redisUp = await pingRedis();
  if (!redisUp) {
    return ok({ redis: false, queues: [] });
  }

  const queues = [getJobQueue(), getAdobeWebhookQueue(), getAdobeReconcileQueue()];
  const summaries = [];
  for (const queue of queues) {
    const counts = await queue.getJobCounts(
      "waiting",
      "active",
      "completed",
      "failed",
      "delayed"
    );
    summaries.push({ name: queue.name, counts });
  }

  return ok({
    redis: true,
    boardPath: "/admin/queues",
    queues: summaries,
  });
});
