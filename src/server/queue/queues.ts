import { Queue } from "bullmq";
import { createRedisConnection } from "@/server/queue/redis";

export const JOB_QUEUE_NAME = "premier-jobs";
export const ADOBE_WEBHOOK_QUEUE_NAME = "adobe-webhooks";
export const ADOBE_RECONCILE_QUEUE_NAME = "adobe-reconcile";

const globalForQueues = globalThis as unknown as {
  premierJobQueue?: Queue;
  adobeWebhookQueue?: Queue;
  adobeReconcileQueue?: Queue;
};

function queueConnection() {
  return createRedisConnection();
}

export function getJobQueue(): Queue {
  if (!globalForQueues.premierJobQueue) {
    globalForQueues.premierJobQueue = new Queue(JOB_QUEUE_NAME, {
      connection: queueConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }
  return globalForQueues.premierJobQueue;
}

export function getAdobeWebhookQueue(): Queue {
  if (!globalForQueues.adobeWebhookQueue) {
    globalForQueues.adobeWebhookQueue = new Queue(ADOBE_WEBHOOK_QUEUE_NAME, {
      connection: queueConnection(),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 200,
        removeOnFail: 200,
      },
    });
  }
  return globalForQueues.adobeWebhookQueue;
}

export function getAdobeReconcileQueue(): Queue {
  if (!globalForQueues.adobeReconcileQueue) {
    globalForQueues.adobeReconcileQueue = new Queue(ADOBE_RECONCILE_QUEUE_NAME, {
      connection: queueConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 50,
        removeOnFail: 50,
      },
    });
  }
  return globalForQueues.adobeReconcileQueue;
}

export async function enqueueBackgroundJob(backgroundJobId: string): Promise<boolean> {
  try {
    await getJobQueue().add(
      "process-background-job",
      { backgroundJobId },
      { jobId: `bg-${backgroundJobId}` }
    );
    return true;
  } catch (error) {
    console.error("Failed to enqueue background job", backgroundJobId, error);
    return false;
  }
}

export async function enqueueAdobeWebhookEvent(webhookEventId: string): Promise<boolean> {
  try {
    await getAdobeWebhookQueue().add(
      "process-adobe-webhook",
      { webhookEventId },
      { jobId: `adobe-webhook-${webhookEventId}` }
    );
    return true;
  } catch (error) {
    console.error("Failed to enqueue Adobe webhook", webhookEventId, error);
    return false;
  }
}

export async function scheduleAdobeReconcile(): Promise<void> {
  const queue = getAdobeReconcileQueue();
  await queue.upsertJobScheduler(
    "hourly-adobe-reconcile",
    { pattern: "0 * * * *" },
    { name: "hourly-adobe-reconcile", data: {} }
  );
}
