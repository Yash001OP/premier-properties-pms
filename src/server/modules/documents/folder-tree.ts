import { JobStatus, JobType } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { enqueueBackgroundJob } from "@/server/queue/queues";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";

export type FolderOwnerType = "PROPERTY" | "TENANT" | "LANDLORD";

const CHILD_FOLDERS: Record<FolderOwnerType, string[]> = {
  PROPERTY: ["Documents", "Compliance", "Maintenance", "Leases"],
  TENANT: ["Identity", "Right to Rent", "Tenancy", "Correspondence"],
  LANDLORD: ["Contracts", "Statements", "Correspondence"],
};

async function persistFolderId(
  ownerType: FolderOwnerType,
  ownerId: string,
  folderId: string
): Promise<void> {
  if (ownerType === "PROPERTY") {
    await prisma.property.update({
      where: { id: ownerId },
      data: { driveFolderId: folderId },
    });
    return;
  }
  if (ownerType === "TENANT") {
    await prisma.tenant.update({
      where: { id: ownerId },
      data: { driveFolderId: folderId },
    });
    return;
  }
  await prisma.landlord.update({
    where: { id: ownerId },
    data: { driveFolderId: folderId },
  });
}

export async function createEntityFolderTree(input: {
  companyId: string;
  ownerType: FolderOwnerType;
  ownerId: string;
  code: string;
  name: string;
}): Promise<string> {
  const existingId = await resolveOwnerFolderId({
    companyId: input.companyId,
    ownerType: input.ownerType,
    ownerId: input.ownerId,
    propertyId: input.ownerType === "PROPERTY" ? input.ownerId : null,
  });
  if (existingId) return existingId;

  const provider = await getStorageProvider(input.companyId);
  const rootName =
    input.ownerType === "PROPERTY"
      ? "Properties"
      : input.ownerType === "TENANT"
        ? "Tenants"
        : "Landlords";

  const companyRoot = await provider.createFolder({ name: "Premier Properties" });
  const group = await provider.createFolder({
    name: rootName,
    parentFolderId: companyRoot.providerFolderId,
  });
  const entityFolder = await provider.createFolder({
    name: `${input.code} ${input.name}`.trim(),
    parentFolderId: group.providerFolderId,
  });

  for (const child of CHILD_FOLDERS[input.ownerType]) {
    await provider.createFolder({
      name: child,
      parentFolderId: entityFolder.providerFolderId,
    });
  }

  await persistFolderId(input.ownerType, input.ownerId, entityFolder.providerFolderId);
  return entityFolder.providerFolderId;
}

export async function enqueueEntityFolderTree(input: {
  companyId: string;
  ownerType: FolderOwnerType;
  ownerId: string;
  code: string;
  name: string;
  createdByUserId?: string;
}): Promise<void> {
  const job = await prisma.backgroundJob.create({
    data: {
      companyId: input.companyId,
      jobType: JobType.DRIVE_FOLDER_SYNC,
      status: JobStatus.QUEUED,
      createdByUserId: input.createdByUserId ?? null,
      payloadJson: input,
    },
  });
  await enqueueBackgroundJob(job.id);

  try {
    await createEntityFolderTree(input);
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: JobStatus.COMPLETED, completedAt: new Date() },
    });
  } catch (error) {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.FAILED,
        completedAt: new Date(),
        lastError: error instanceof Error ? error.message : "Folder tree creation failed",
      },
    });
  }
}

export async function processDriveFolderSyncJob(jobId: string): Promise<unknown> {
  const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job) throw new Error(`Background job ${jobId} not found`);
  const payload = job.payloadJson as {
    companyId: string;
    ownerType: FolderOwnerType;
    ownerId: string;
    code: string;
    name: string;
  };
  const folderId = await createEntityFolderTree(payload);
  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: {
      status: JobStatus.COMPLETED,
      completedAt: new Date(),
      resultJson: { folderId },
    },
  });
  return { folderId };
}

export async function resolveOwnerFolderId(input: {
  companyId: string;
  ownerType?: string | null;
  ownerId?: string | null;
  propertyId?: string | null;
}): Promise<string | undefined> {
  if (input.propertyId) {
    const property = await prisma.property.findFirst({
      where: { id: input.propertyId, companyId: input.companyId, deletedAt: null },
      select: { driveFolderId: true },
    });
    if (property?.driveFolderId) return property.driveFolderId;
  }

  if (!input.ownerType || !input.ownerId) return undefined;

  if (input.ownerType === "Property" || input.ownerType === "PROPERTY") {
    const property = await prisma.property.findFirst({
      where: { id: input.ownerId, companyId: input.companyId, deletedAt: null },
      select: { driveFolderId: true },
    });
    return property?.driveFolderId ?? undefined;
  }
  if (input.ownerType === "Tenant" || input.ownerType === "TENANT") {
    const tenant = await prisma.tenant.findFirst({
      where: { id: input.ownerId, companyId: input.companyId, deletedAt: null },
      select: { driveFolderId: true },
    });
    return tenant?.driveFolderId ?? undefined;
  }
  if (input.ownerType === "Landlord" || input.ownerType === "LANDLORD") {
    const landlord = await prisma.landlord.findFirst({
      where: { id: input.ownerId, companyId: input.companyId, deletedAt: null },
      select: { driveFolderId: true },
    });
    return landlord?.driveFolderId ?? undefined;
  }
  return undefined;
}
