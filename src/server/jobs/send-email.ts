import fs from "node:fs/promises";
import path from "node:path";
import {
  JobStatus,
  JobType,
  NotificationChannel,
  NotificationStatus,
} from "@prisma/client";
import { prisma } from "@/server/db/prisma";

const TEMPLATES: Record<string, { subject: string }> = {
  MAINTENANCE_ASSIGNMENT: { subject: "Maintenance job assignment" },
  MAINTENANCE_APPROVAL: { subject: "Maintenance approval recorded" },
  COMPLIANCE_REMINDER: { subject: "Compliance reminder" },
  PRIVATE_RENT_REMINDER: { subject: "Rent reminder" },
  GENERIC_ALERT: { subject: "Premier Properties notification" },
};

async function deliverEmail(input: {
  to: string;
  subject: string;
  text: string;
}): Promise<{ provider: string; id: string }> {
  const apiKey = process.env.EMAIL_API_KEY;
  const from = process.env.EMAIL_FROM ?? "noreply@premierproperties.co.uk";

  if (apiKey) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        text: input.text,
      }),
    });
    if (!res.ok) {
      throw new Error(`Resend send failed (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as { id?: string };
    return { provider: "RESEND", id: data.id ?? "resend" };
  }

  const dir = path.join(process.cwd(), ".local-storage", "emails");
  await fs.mkdir(dir, { recursive: true });
  const id = `local-email-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await fs.writeFile(
    path.join(dir, `${id}.json`),
    JSON.stringify({ ...input, from, sentAt: new Date().toISOString() }, null, 2)
  );
  return { provider: "LOCAL_DEV", id };
}

export async function enqueueEmailNotification(input: {
  companyId: string;
  branchId?: string | null;
  userId?: string | null;
  toEmail?: string | null;
  templateCode: string;
  title: string;
  message: string;
  category: "COMPLIANCE" | "MAINTENANCE" | "FINANCE" | "TENANCY" | "SYSTEM";
  severity?: "INFO" | "WARNING" | "CRITICAL" | "SUCCESS";
  href: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
}) {
  const notification = await prisma.notification.create({
    data: {
      companyId: input.companyId,
      branchId: input.branchId ?? null,
      userId: input.userId ?? null,
      channel: NotificationChannel.EMAIL,
      templateCode: input.templateCode,
      title: input.title,
      message: input.message,
      category: input.category,
      severity: input.severity ?? "INFO",
      href: input.href,
      relatedEntityType: input.relatedEntityType,
      relatedEntityId: input.relatedEntityId,
      status: NotificationStatus.PENDING,
      sentAt: null,
    },
  });

  const createdJob = await prisma.backgroundJob.create({
    data: {
      companyId: input.companyId,
      jobType: JobType.EMAIL_DIGEST,
      payloadJson: {
        notificationId: notification.id,
        toEmail: input.toEmail ?? null,
        templateCode: input.templateCode,
      },
      status: JobStatus.QUEUED,
    },
  });
  const { enqueueBackgroundJob } = await import("@/server/queue/queues");
  await enqueueBackgroundJob(createdJob.id);

  return notification;
}

export async function processQueuedEmailJobs(limit = 20) {
  const jobs = await prisma.backgroundJob.findMany({
    where: { jobType: JobType.EMAIL_DIGEST, status: JobStatus.QUEUED },
    orderBy: { runAt: "asc" },
    take: limit,
  });

  const results = [];
  for (const job of jobs) {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: JobStatus.RUNNING, attempts: { increment: 1 } },
    });

    const payload = job.payloadJson as {
      notificationId?: string;
      toEmail?: string | null;
      templateCode?: string;
    };

    try {
      const notification = payload.notificationId
        ? await prisma.notification.findUnique({ where: { id: payload.notificationId } })
        : null;
      if (!notification) {
        throw new Error("Email notification row not found");
      }

      let toEmail = payload.toEmail ?? null;
      if (!toEmail && notification.userId) {
        const user = await prisma.user.findUnique({
          where: { id: notification.userId },
          select: { email: true },
        });
        toEmail = user?.email ?? null;
      }
      if (!toEmail) {
        const director = await prisma.user.findFirst({
          where: { companyId: notification.companyId, status: "ACTIVE" },
          orderBy: { createdAt: "asc" },
          select: { email: true },
        });
        toEmail = director?.email ?? "ops@premierproperties.local";
      }

      const template = TEMPLATES[payload.templateCode ?? notification.templateCode ?? ""] ?? TEMPLATES.GENERIC_ALERT;
      const delivered = await deliverEmail({
        to: toEmail,
        subject: `${template.subject}: ${notification.title}`,
        text: notification.message,
      });

      await prisma.notification.update({
        where: { id: notification.id },
        data: { status: NotificationStatus.SENT, sentAt: new Date() },
      });
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: JobStatus.COMPLETED,
          completedAt: new Date(),
          resultJson: delivered,
        },
      });
      results.push({ jobId: job.id, notificationId: notification.id, ...delivered });
    } catch (error) {
      if (payload.notificationId) {
        await prisma.notification.updateMany({
          where: { id: payload.notificationId },
          data: { status: NotificationStatus.FAILED },
        });
      }
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: JobStatus.FAILED,
          completedAt: new Date(),
          lastError: error instanceof Error ? error.message : "Unknown error",
        },
      });
      results.push({
        jobId: job.id,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  return { processed: results.length, results };
}
