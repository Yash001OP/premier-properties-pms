import { Worker } from "bullmq";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import express from "express";
import { createRedisConnection } from "../src/server/queue/redis";
import {
  ADOBE_RECONCILE_QUEUE_NAME,
  ADOBE_WEBHOOK_QUEUE_NAME,
  JOB_QUEUE_NAME,
  getAdobeReconcileQueue,
  getAdobeWebhookQueue,
  getJobQueue,
  scheduleAdobeReconcile,
} from "../src/server/queue/queues";
import { processBackgroundJobById, processQueuedBackgroundJobs } from "../src/server/jobs/process-background-job";
import {
  processReceivedAdobeWebhooks,
  processStoredAdobeWebhook,
  queueAdobeReconcileJob,
} from "../src/server/integrations/adobe-sign/adobe-reconcile";

async function main() {
  const jobWorker = new Worker(
    JOB_QUEUE_NAME,
    async (job) => {
      const backgroundJobId = String(job.data.backgroundJobId ?? "");
      if (!backgroundJobId) throw new Error("backgroundJobId missing");
      return processBackgroundJobById(backgroundJobId);
    },
    { connection: createRedisConnection() }
  );

  const webhookWorker = new Worker(
    ADOBE_WEBHOOK_QUEUE_NAME,
    async (job) => {
      const webhookEventId = String(job.data.webhookEventId ?? "");
      if (!webhookEventId) throw new Error("webhookEventId missing");
      return processStoredAdobeWebhook(webhookEventId);
    },
    { connection: createRedisConnection() }
  );

  const reconcileWorker = new Worker(
    ADOBE_RECONCILE_QUEUE_NAME,
    async () => {
      const queued = await queueAdobeReconcileJob();
      return processBackgroundJobById(queued.id);
    },
    { connection: createRedisConnection() }
  );

  await scheduleAdobeReconcile();

  setInterval(() => {
    void processQueuedBackgroundJobs(10).catch((error) => {
      console.error("DB job poll failed", error);
    });
    void processReceivedAdobeWebhooks(10).catch((error) => {
      console.error("Webhook poll failed", error);
    });
  }, 15_000);

  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath("/api/v1/admin/queues/board");
  createBullBoard({
    queues: [
      new BullMQAdapter(getJobQueue()),
      new BullMQAdapter(getAdobeWebhookQueue()),
      new BullMQAdapter(getAdobeReconcileQueue()),
    ],
    serverAdapter,
  });

  const app = express();
  app.use("/api/v1/admin/queues/board", (req, res, next) => {
    const secret = process.env.BULL_BOARD_SECRET || process.env.AUTH_SECRET;
    if (!secret || req.headers["x-bull-board-secret"] !== secret) {
      res.status(403).json({ error: "Bull Board is admin-only" });
      return;
    }
    next();
  });
  app.use("/api/v1/admin/queues/board", serverAdapter.getRouter());

  const port = Number(process.env.BULL_BOARD_PORT ?? 3001);
  app.listen(port, () => {
    console.log(`Worker listening; Bull Board on ${port}`);
  });

  const shutdown = async () => {
    await Promise.all([jobWorker.close(), webhookWorker.close(), reconcileWorker.close()]);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
