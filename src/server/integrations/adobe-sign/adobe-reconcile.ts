import {
  DocumentCategory,
  DocumentOwnerType,
  DocumentVisibility,
  ESignStatus,
  JobStatus,
  JobType,
  StorageProvider,
  WebhookStatus,
} from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";
import {
  getAdobeAgreementDetails,
  getAdobeCombinedDocument,
  getLiveAdobeAccessToken,
  readAdobeTokens,
} from "@/server/integrations/adobe-sign/adobe-oauth";
import { enqueueBackgroundJob } from "@/server/queue/queues";

function mapAdobeAgreementStatus(status: string): ESignStatus | null {
  const normalized = status.toUpperCase();
  if (
    normalized === "SIGNED" ||
    normalized === "APPROVED" ||
    normalized === "ACCEPTED" ||
    normalized === "DELIVERED" ||
    normalized === "FORM_FILLED"
  ) {
    return ESignStatus.SIGNED;
  }
  if (normalized === "CANCELLED" || normalized === "ABORTED") return ESignStatus.CANCELLED;
  if (normalized === "EXPIRED") return ESignStatus.EXPIRED;
  if (normalized.startsWith("OUT_FOR_") || normalized === "AUTHORING") {
    return ESignStatus.OUT_FOR_SIGNATURE;
  }
  return null;
}

export async function persistSignedAgreementPdf(agreementId: string): Promise<string | null> {
  const agreement = await prisma.externalAgreement.findUnique({
    where: { id: agreementId },
  });
  if (!agreement || agreement.status !== ESignStatus.SIGNED) return null;
  if (agreement.signedDocumentId) return agreement.signedDocumentId;
  if (agreement.agreementId.startsWith("adobe-sandbox-")) return null;

  const accessToken = await getLiveAdobeAccessToken(agreement.companyId);
  if (!accessToken) return null;
  const tokens = await readAdobeTokens(agreement.companyId);
  const pdf = await getAdobeCombinedDocument(
    accessToken,
    agreement.agreementId,
    tokens?.apiAccessPoint
  );

  const provider = await getStorageProvider(agreement.companyId);
  const folder = await provider.createFolder({ name: "Leases/Signed" });
  const fileName = `${agreement.title.replace(/[^a-zA-Z0-9._-]+/g, "_")}-signed.pdf`;
  const stored = await provider.upload({
    fileName,
    mimeType: "application/pdf",
    buffer: pdf,
    folderId: folder.providerFolderId,
  });

  const document = await prisma.document.create({
    data: {
      companyId: agreement.companyId,
      branchId: agreement.branchId,
      provider: provider.providerName as StorageProvider,
      providerFileId: stored.providerFileId,
      providerFolderId: stored.providerFolderId ?? folder.providerFolderId,
      name: fileName,
      mimeType: "application/pdf",
      fileType: "pdf",
      sizeBytes: stored.sizeBytes,
      fileSizeLabel: `${Math.max(1, Math.round(stored.sizeBytes / 1024))} KB`,
      checksum: stored.checksum,
      webViewUrl: stored.webViewUrl ?? null,
      ownerType: DocumentOwnerType.TENANT,
      ownerId: agreement.entityType === "TENANT" ? agreement.entityId : null,
      category: DocumentCategory.SIGNED_AGREEMENT,
      isConfidential: true,
      visibility: DocumentVisibility.CONFIDENTIAL,
      uploadedByName: "Adobe Sign",
      entityReference: agreement.agreementId,
    },
  });

  await prisma.externalAgreement.update({
    where: { id: agreement.id },
    data: { signedDocumentId: document.id },
  });
  return document.id;
}

export async function applyAdobeAgreementStatus(
  adobeAgreementId: string,
  nextStatus: ESignStatus
): Promise<void> {
  const local = await prisma.externalAgreement.findUnique({
    where: { agreementId: adobeAgreementId },
  });
  if (!local) return;

  await prisma.externalAgreement.update({
    where: { id: local.id },
    data: {
      status: nextStatus,
      ...(nextStatus === ESignStatus.SIGNED ? { signedAt: new Date() } : {}),
      ...(nextStatus === ESignStatus.CANCELLED ? { cancelledAt: new Date() } : {}),
    },
  });

  if (local.entityType === "LEASE") {
    await prisma.lease.updateMany({
      where: { id: local.entityId },
      data: { eSignStatus: nextStatus },
    });
  }

  if (nextStatus === ESignStatus.SIGNED) {
    await persistSignedAgreementPdf(local.id);
  }
}

export async function processStoredAdobeWebhook(webhookEventId: string) {
  const event = await prisma.webhookEvent.findUnique({ where: { id: webhookEventId } });
  if (!event) throw new Error("Webhook event not found");
  if (event.status === WebhookStatus.PROCESSED) {
    return { status: "ALREADY_PROCESSED", eventId: event.externalEventId };
  }

  try {
    const payload = event.payloadJson as Record<string, unknown>;
    const agreementObj = (payload.agreement ?? {}) as Record<string, unknown>;
    const adobeAgreementId = String(agreementObj.id ?? payload.agreementId ?? "");
    const eventType = event.eventType;
    let nextStatus: ESignStatus | null = null;
    if (eventType === "AGREEMENT_WORKFLOW_COMPLETED") nextStatus = ESignStatus.SIGNED;
    else if (eventType === "AGREEMENT_RECALLED" || eventType === "AGREEMENT_CANCELLED")
      nextStatus = ESignStatus.CANCELLED;
    else if (eventType === "AGREEMENT_REJECTED" || eventType === "AGREEMENT_DECLINED")
      nextStatus = ESignStatus.DECLINED;
    else if (eventType === "AGREEMENT_EXPIRED") nextStatus = ESignStatus.EXPIRED;
    else if (eventType === "AGREEMENT_CREATED" || eventType === "AGREEMENT_ACTION_REQUESTED")
      nextStatus = ESignStatus.OUT_FOR_SIGNATURE;

    if (adobeAgreementId && nextStatus) {
      await applyAdobeAgreementStatus(adobeAgreementId, nextStatus);
    }

    await prisma.webhookEvent.update({
      where: { id: event.id },
      data: { status: WebhookStatus.PROCESSED, processedAt: new Date(), error: null },
    });
    return { status: "PROCESSED", eventId: event.externalEventId, eventType, nextStatus };
  } catch (error) {
    await prisma.webhookEvent.update({
      where: { id: event.id },
      data: {
        status: WebhookStatus.FAILED,
        error: error instanceof Error ? error.message : "Unknown error",
      },
    });
    throw error;
  }
}

export async function processReceivedAdobeWebhooks(limit = 20) {
  const events = await prisma.webhookEvent.findMany({
    where: { provider: "ADOBE_SIGN", status: WebhookStatus.RECEIVED },
    orderBy: { receivedAt: "asc" },
    take: limit,
  });
  const results = [];
  for (const event of events) {
    results.push(await processStoredAdobeWebhook(event.id));
  }
  return { processed: results.length, results };
}

export async function reconcileAdobeAgreements(companyId?: string) {
  const agreements = await prisma.externalAgreement.findMany({
    where: {
      ...(companyId ? { companyId } : {}),
      status: { in: [ESignStatus.OUT_FOR_SIGNATURE, ESignStatus.DRAFT] },
      NOT: { agreementId: { startsWith: "adobe-sandbox-" } },
    },
    take: 100,
  });

  let updated = 0;
  let signedCopied = 0;
  for (const agreement of agreements) {
    const accessToken = await getLiveAdobeAccessToken(agreement.companyId);
    if (!accessToken) continue;
    const tokens = await readAdobeTokens(agreement.companyId);
    try {
      const remote = await getAdobeAgreementDetails(
        accessToken,
        agreement.agreementId,
        tokens?.apiAccessPoint
      );
      const nextStatus = mapAdobeAgreementStatus(remote.status);
      if (nextStatus && nextStatus !== agreement.status) {
        await applyAdobeAgreementStatus(agreement.agreementId, nextStatus);
        updated += 1;
        if (nextStatus === ESignStatus.SIGNED) signedCopied += 1;
      } else if (agreement.status === ESignStatus.SIGNED && !agreement.signedDocumentId) {
        const copied = await persistSignedAgreementPdf(agreement.id);
        if (copied) signedCopied += 1;
      }
    } catch (error) {
      console.error("Adobe reconcile failed", agreement.agreementId, error);
    }
  }

  const signedMissing = await prisma.externalAgreement.findMany({
    where: {
      ...(companyId ? { companyId } : {}),
      status: ESignStatus.SIGNED,
      signedDocumentId: null,
      NOT: { agreementId: { startsWith: "adobe-sandbox-" } },
    },
    take: 50,
  });
  for (const agreement of signedMissing) {
    const copied = await persistSignedAgreementPdf(agreement.id);
    if (copied) signedCopied += 1;
  }

  return { checked: agreements.length, updated, signedCopied };
}

export async function queueAdobeReconcileJob(companyId?: string) {
  const job = await prisma.backgroundJob.create({
    data: {
      companyId: companyId ?? null,
      jobType: JobType.ADOBE_RECONCILE,
      payloadJson: { companyId: companyId ?? null },
      status: JobStatus.QUEUED,
    },
  });
  await enqueueBackgroundJob(job.id);
  return job;
}
