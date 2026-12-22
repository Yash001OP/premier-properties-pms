import { JobStatus, JobType } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";

export function isLondonHour(now: Date, hour: number): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const londonHour = Number(parts.find((part) => part.type === "hour")?.value ?? "-1");
  return londonHour === hour;
}

export async function runDriveReconciliation(companyId?: string) {
  const companies = companyId
    ? [{ id: companyId }]
    : await prisma.company.findMany({ select: { id: true } });

  const summary = {
    checked: 0,
    missing: 0,
    moved: 0,
    ok: 0,
    flags: [] as Array<{
      documentId: string;
      name: string;
      issue: "MISSING" | "MOVED";
      detail: string;
    }>,
  };

  for (const company of companies) {
    const provider = await getStorageProvider(company.id);
    const documents = await prisma.document.findMany({
      where: { companyId: company.id, deletedAt: null },
    });

    for (const doc of documents) {
      summary.checked += 1;
      try {
        const meta = await provider.getMetadata(doc.providerFileId);
        const folderChanged =
          Boolean(doc.providerFolderId) &&
          Boolean(meta.providerFolderId) &&
          meta.providerFolderId !== doc.providerFolderId;
        const nameChanged = Boolean(meta.name) && meta.name !== doc.name && meta.name !== doc.providerFileId;

        if (folderChanged || nameChanged) {
          summary.moved += 1;
          summary.flags.push({
            documentId: doc.id,
            name: doc.name,
            issue: "MOVED",
            detail: folderChanged
              ? `Folder changed from ${doc.providerFolderId} to ${meta.providerFolderId}`
              : `Name changed from ${doc.name} to ${meta.name}`,
          });
          await prisma.integrationSyncLog.create({
            data: {
              provider: provider.providerName,
              operation: "DRIVE_RECONCILE",
              entityType: "Document",
              entityId: doc.id,
              status: "MOVED",
              finishedAt: new Date(),
              detailsJson: {
                documentId: doc.id,
                name: doc.name,
                previousFolderId: doc.providerFolderId,
                currentFolderId: meta.providerFolderId ?? null,
                previousName: doc.name,
                currentName: meta.name,
              },
            },
          });
        } else {
          summary.ok += 1;
        }
      } catch (error) {
        summary.missing += 1;
        const detail = error instanceof Error ? error.message : "File missing or inaccessible";
        summary.flags.push({
          documentId: doc.id,
          name: doc.name,
          issue: "MISSING",
          detail,
        });
        await prisma.integrationSyncLog.create({
          data: {
            provider: provider.providerName,
            operation: "DRIVE_RECONCILE",
            entityType: "Document",
            entityId: doc.id,
            status: "MISSING",
            finishedAt: new Date(),
            error: detail,
            detailsJson: { documentId: doc.id, name: doc.name, providerFileId: doc.providerFileId },
          },
        });
      }
    }
  }

  return summary;
}

export async function processDriveReconcileJob(companyId?: string) {
  const job = await prisma.backgroundJob.create({
    data: {
      companyId: companyId ?? null,
      jobType: JobType.DRIVE_FOLDER_SYNC,
      payloadJson: { kind: "DRIVE_RECONCILE" },
      status: JobStatus.RUNNING,
      attempts: 1,
    },
  });

  try {
    const result = await runDriveReconciliation(companyId);
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.COMPLETED,
        completedAt: new Date(),
        resultJson: result,
      },
    });
    return { jobId: job.id, ...result };
  } catch (error) {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.FAILED,
        completedAt: new Date(),
        lastError: error instanceof Error ? error.message : "Unknown error",
      },
    });
    throw error;
  }
}

export async function listDriveReconcileFlags(limit = 50) {
  return prisma.integrationSyncLog.findMany({
    where: {
      operation: "DRIVE_RECONCILE",
      status: { in: ["MISSING", "MOVED"] },
    },
    orderBy: { startedAt: "desc" },
    take: limit,
  });
}
