import { JobStatus, JobType } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { processExportJob } from "@/server/jobs/generate-export";
import { processReceiptPdfJob } from "@/server/jobs/receipt-pdf";
import { processQueuedEmailJobs } from "@/server/jobs/send-email";
import { reconcileAdobeAgreements } from "@/server/integrations/adobe-sign/adobe-reconcile";
import { processDriveFolderSyncJob } from "@/server/modules/documents/folder-tree";
import { processDriveReconcileJob } from "@/server/jobs/drive-reconcile";

export async function processBackgroundJobById(jobId: string) {
  const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job) throw new Error(`Background job ${jobId} not found`);
  if (job.status === JobStatus.COMPLETED) return { jobId, status: job.status, skipped: true };

  if (
    job.jobType === JobType.EXPORT_CSV ||
    job.jobType === JobType.EXPORT_XLSX ||
    job.jobType === JobType.EXPORT_PDF
  ) {
    return processExportJob(job.id);
  }

  if (job.jobType === JobType.RECEIPT_PDF) {
    return processReceiptPdfJob(job.id);
  }

  if (job.jobType === JobType.EMAIL_DIGEST) {
    return processQueuedEmailJobs(1);
  }

  if (job.jobType === JobType.DRIVE_FOLDER_SYNC) {
    const payload = job.payloadJson as { kind?: string; ownerType?: string } | null;
    if (payload?.ownerType) {
      return processDriveFolderSyncJob(job.id);
    }
    return processDriveReconcileJob(job.companyId ?? undefined);
  }

  if (job.jobType === JobType.ADOBE_RECONCILE) {
    const result = await reconcileAdobeAgreements(job.companyId ?? undefined);
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.COMPLETED,
        completedAt: new Date(),
        resultJson: result,
      },
    });
    return result;
  }

  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: {
      status: JobStatus.FAILED,
      completedAt: new Date(),
      lastError: `Unsupported job type ${job.jobType}`,
    },
  });
  throw new Error(`Unsupported job type ${job.jobType}`);
}

export async function processQueuedBackgroundJobs(limit = 20) {
  const jobs = await prisma.backgroundJob.findMany({
    where: { status: JobStatus.QUEUED },
    orderBy: { runAt: "asc" },
    take: limit,
  });
  const results = [];
  for (const job of jobs) {
    try {
      results.push({ jobId: job.id, result: await processBackgroundJobById(job.id) });
    } catch (error) {
      results.push({
        jobId: job.id,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }
  return { processed: results.length, results };
}
