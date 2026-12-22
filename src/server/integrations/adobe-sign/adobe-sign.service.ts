import crypto from "node:crypto";
import { z } from "zod";
import { DocumentCategory, ESignStatus, WebhookStatus } from "@prisma/client";
import { prisma, withTransaction } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import { assertBranchAccess, assertPermission } from "@/server/authorization/policy";
import { recordAuditLog } from "@/server/audit/audit.service";
import { BusinessRuleError, NotFoundError } from "@/server/http/errors";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";
import {
  buildLeaseAgreementPdf,
  getAdobeAgreementDetails,
  getAdobeRestApiBase,
  getAdobeSigningUrl,
  getLiveAdobeAccessToken,
  isAdobeConfigured,
  isAdobeSandboxAllowed,
  readAdobeTokens,
  uploadAdobeTransientDocument,
} from "@/server/integrations/adobe-sign/adobe-oauth";

export const createAgreementSchema = z.object({
  entityType: z.enum(["LEASE", "LANDLORD", "TENANT"]),
  entityId: z.string().uuid(),
  branchId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  signers: z
    .array(
      z.object({
        email: z.string().trim().email(),
        name: z.string().trim().min(1),
        role: z.enum(["SIGNER", "APPROVER", "WITNESS"]).default("SIGNER"),
        order: z.coerce.number().int().min(1).default(1),
      })
    )
    .min(1),
  transientDocumentId: z.string().optional(),
  idempotencyKey: z.string().optional(),
});

export const listAgreementsQuerySchema = z.object({
  entityType: z.enum(["LEASE", "LANDLORD", "TENANT"]),
  entityId: z.string().uuid(),
});

type AgreementRecord = Awaited<ReturnType<typeof prisma.externalAgreement.findFirstOrThrow>>;

function isSandboxAgreementId(agreementId: string): boolean {
  return agreementId.startsWith("adobe-sandbox-");
}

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
  if (
    normalized === "OUT_FOR_SIGNATURE" ||
    normalized === "OUT_FOR_DELIVERY" ||
    normalized === "OUT_FOR_ACCEPTANCE" ||
    normalized === "OUT_FOR_APPROVAL" ||
    normalized === "OUT_FOR_FORM_FILLING" ||
    normalized === "AUTHORING" ||
    normalized === "DOCUMENTS_NOT_YET_PROCESSED"
  ) {
    return ESignStatus.OUT_FOR_SIGNATURE;
  }
  return null;
}

async function requireLiveAdobe(companyId: string): Promise<{
  accessToken: string;
  apiAccessPoint?: string;
}> {
  if (!isAdobeConfigured()) {
    throw new BusinessRuleError(
      "Adobe Sign is not configured. Add ADOBE_CLIENT_ID and ADOBE_CLIENT_SECRET from the Adobe API application."
    );
  }
  const accessToken = await getLiveAdobeAccessToken(companyId);
  if (!accessToken) {
    throw new BusinessRuleError(
      "Adobe Sign is not connected. A Director must connect Adobe Sign in Admin Settings."
    );
  }
  const tokens = await readAdobeTokens(companyId);
  return { accessToken, apiAccessPoint: tokens?.apiAccessPoint };
}

async function loadLeaseAgreementDocument(
  ctx: AuthContext,
  leaseId: string
): Promise<{ fileName: string; buffer: Buffer } | null> {
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, companyId: ctx.companyId, deletedAt: null },
    include: { primaryTenant: true, property: true, unit: true },
  });
  if (!lease) throw new NotFoundError("Lease");

  const docs = await prisma.document.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      category: DocumentCategory.LEASE_AGREEMENT,
      OR: [{ ownerId: lease.primaryTenantId }, { propertyId: lease.propertyId }],
    },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const preferred =
    docs.find((doc) => doc.ownerId === lease.primaryTenantId && doc.mimeType === "application/pdf") ??
    docs.find((doc) => doc.mimeType === "application/pdf");

  if (preferred) {
    try {
      const provider = await getStorageProvider(ctx.companyId);
      const buffer = await provider.download(preferred.providerFileId);
      if (buffer.length > 0) {
        return { fileName: preferred.name.endsWith(".pdf") ? preferred.name : `${preferred.name}.pdf`, buffer };
      }
    } catch {
      // Generate a lease PDF from the live record when the stored file cannot be read.
    }
  }

  return {
    fileName: `${lease.leaseNumber}.pdf`,
    buffer: buildLeaseAgreementPdf([
      "Premier Properties Tenancy Agreement",
      `Lease: ${lease.leaseNumber}`,
      `Tenant: ${lease.primaryTenant.fullName}`,
      `Email: ${lease.primaryTenant.email}`,
      `Property: ${lease.property.title}`,
      `Unit: ${lease.unit.code}`,
      `Term: ${lease.startDate.toISOString().slice(0, 10)} to ${lease.endDate.toISOString().slice(0, 10)}`,
      `Monthly rent: GBP ${lease.rentAmount.toString()}`,
      "Please review this agreement and sign using Adobe Acrobat Sign.",
    ]),
  };
}

async function persistLeaseStatus(
  companyId: string,
  entityType: string,
  entityId: string,
  status: ESignStatus
): Promise<void> {
  if (entityType !== "LEASE") return;
  await prisma.lease.updateMany({
    where: { id: entityId, companyId },
    data: { eSignStatus: status },
  });
}

async function attachSigningMetadata<T extends AgreementRecord>(
  companyId: string,
  agreement: T
): Promise<T & { signingUrl: string | null; sandbox: boolean }> {
  const sandbox = isSandboxAgreementId(agreement.agreementId);
  if (sandbox || agreement.status !== ESignStatus.OUT_FOR_SIGNATURE) {
    return { ...agreement, signingUrl: null, sandbox };
  }
  const accessToken = await getLiveAdobeAccessToken(companyId);
  if (!accessToken) return { ...agreement, signingUrl: null, sandbox: false };
  const tokens = await readAdobeTokens(companyId);
  const signingUrl = await getAdobeSigningUrl(
    accessToken,
    agreement.agreementId,
    tokens?.apiAccessPoint
  );
  return { ...agreement, signingUrl, sandbox: false };
}

export async function refreshAgreementFromAdobe<T extends AgreementRecord>(
  ctx: AuthContext,
  agreement: T
): Promise<T> {
  if (isSandboxAgreementId(agreement.agreementId)) return agreement;
  const accessToken = await getLiveAdobeAccessToken(ctx.companyId);
  if (!accessToken) return agreement;
  const tokens = await readAdobeTokens(ctx.companyId);
  const remote = await getAdobeAgreementDetails(
    accessToken,
    agreement.agreementId,
    tokens?.apiAccessPoint
  );
  const nextStatus = mapAdobeAgreementStatus(remote.status);
  if (!nextStatus || nextStatus === agreement.status) return agreement;

  const updated = await prisma.externalAgreement.update({
    where: { id: agreement.id },
    data: {
      status: nextStatus,
      ...(nextStatus === ESignStatus.SIGNED ? { signedAt: new Date() } : {}),
      ...(nextStatus === ESignStatus.CANCELLED ? { cancelledAt: new Date() } : {}),
    },
  });
  await persistLeaseStatus(ctx.companyId, agreement.entityType, agreement.entityId, nextStatus);
  return { ...agreement, ...updated };
}

export async function createAdobeAgreement(
  ctx: AuthContext,
  input: z.infer<typeof createAgreementSchema>,
  requestId: string
) {
  assertPermission(ctx, "tenants:write");
  assertBranchAccess(ctx, input.branchId);

  const sandboxAllowed = isAdobeSandboxAllowed();
  const live = sandboxAllowed ? null : await requireLiveAdobe(ctx.companyId);

  if (input.idempotencyKey) {
    const existing = await prisma.externalAgreement.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      const existingIsSandbox = isSandboxAgreementId(existing.agreementId);
      if (sandboxAllowed || !existingIsSandbox) {
        const refreshed = await refreshAgreementFromAdobe(ctx, existing);
        return attachSigningMetadata(ctx.companyId, refreshed);
      }
      await prisma.externalAgreement.update({
        where: { id: existing.id },
        data: { idempotencyKey: `${input.idempotencyKey}-sandbox-${existing.id}` },
      });
    }
  }

  const accessToken = live?.accessToken ?? (await getLiveAdobeAccessToken(ctx.companyId));
  const tokens = accessToken ? await readAdobeTokens(ctx.companyId) : null;
  const apiBase = accessToken ? getAdobeRestApiBase(tokens?.apiAccessPoint) : null;

  let agreementId: string;
  let initialStatus: ESignStatus = ESignStatus.OUT_FOR_SIGNATURE;
  let transientDocumentId = input.transientDocumentId;
  let signingUrl: string | null = null;

  if (!sandboxAllowed && (!accessToken || !apiBase)) {
    throw new BusinessRuleError(
      "Adobe Sign is not connected. A Director must connect Adobe Sign in Admin Settings."
    );
  }

  if (accessToken && !transientDocumentId) {
    const document =
      input.entityType === "LEASE"
        ? await loadLeaseAgreementDocument(ctx, input.entityId)
        : {
            fileName: `${input.title.replace(/[^a-zA-Z0-9._-]/g, "_")}.pdf`,
            buffer: buildLeaseAgreementPdf([input.title]),
          };
    if (!document) {
      throw new BusinessRuleError("No lease agreement document is available to send for signature");
    }
    transientDocumentId = await uploadAdobeTransientDocument(
      accessToken,
      document.fileName.replace(/[^a-zA-Z0-9._-]/g, "_"),
      document.buffer,
      tokens?.apiAccessPoint
    );
  }

  if (accessToken && transientDocumentId && apiBase) {
    const res = await fetch(`${apiBase}/agreements`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fileInfos: [{ transientDocumentId }],
        name: input.title,
        participantSetsInfo: input.signers.map((s) => ({
          memberInfos: [{ email: s.email, name: s.name }],
          order: s.order,
          role: s.role,
        })),
        signatureType: "ESIGN",
        state: "IN_PROCESS",
      }),
    });

    if (!res.ok) {
      const errorText = await res.text();
      await prisma.integrationSyncLog.create({
        data: {
          provider: "ADOBE_SIGN",
          operation: "CREATE_AGREEMENT",
          entityType: input.entityType,
          entityId: input.entityId,
          status: "FAILED",
          finishedAt: new Date(),
          error: errorText,
        },
      });
      throw new BusinessRuleError(
        `Adobe Sign rejected agreement creation (${res.status})${errorText ? `: ${errorText.slice(0, 240)}` : ""}`
      );
    }

    const data = (await res.json()) as { id: string };
    agreementId = data.id;
    signingUrl = await getAdobeSigningUrl(accessToken, agreementId, tokens?.apiAccessPoint);
  } else if (sandboxAllowed) {
    agreementId = `adobe-sandbox-${crypto.randomUUID()}`;
    initialStatus = ESignStatus.OUT_FOR_SIGNATURE;
  } else {
    throw new BusinessRuleError("Adobe Sign could not create a live agreement");
  }

  const agreement = await withTransaction(async (tx) => {
    const created = await tx.externalAgreement.create({
      data: {
        companyId: ctx.companyId,
        branchId: input.branchId,
        provider: "ADOBE_SIGN",
        agreementId,
        entityType: input.entityType,
        entityId: input.entityId,
        title: input.title,
        signersJson: input.signers,
        status: initialStatus,
        idempotencyKey: input.idempotencyKey ?? null,
        sentAt: initialStatus === ESignStatus.OUT_FOR_SIGNATURE ? new Date() : null,
        createdByUserId: ctx.userId,
      },
    });

    if (input.entityType === "LEASE") {
      await tx.lease.updateMany({
        where: { id: input.entityId, companyId: ctx.companyId },
        data: { eSignStatus: initialStatus },
      });
    }

    await tx.integrationSyncLog.create({
      data: {
        provider: "ADOBE_SIGN",
        operation: "CREATE_AGREEMENT",
        entityType: input.entityType,
        entityId: input.entityId,
        status: "SUCCESS",
        finishedAt: new Date(),
        detailsJson: { agreementId, status: initialStatus, sandbox: isSandboxAgreementId(agreementId) },
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: input.branchId,
        actorUserId: ctx.userId,
        action: "esign.agreement_created",
        entityType: "ExternalAgreement",
        entityId: created.id,
        afterJson: { agreementId, title: input.title, status: initialStatus },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return created;
  });

  return {
    ...agreement,
    signingUrl,
    sandbox: isSandboxAgreementId(agreement.agreementId),
  };
}

export async function getAgreementById(ctx: AuthContext, id: string) {
  assertPermission(ctx, "tenants:view");
  const agreement = await prisma.externalAgreement.findFirst({
    where: {
      companyId: ctx.companyId,
      OR: [{ id }, { agreementId: id }],
    },
    include: { signedDocument: true },
  });
  if (!agreement) throw new NotFoundError("E-Sign agreement");
  assertBranchAccess(ctx, agreement.branchId);
  const refreshed = await refreshAgreementFromAdobe(ctx, agreement);
  return attachSigningMetadata(ctx.companyId, refreshed);
}

export async function getLatestAgreementForEntity(
  ctx: AuthContext,
  entityType: "LEASE" | "LANDLORD" | "TENANT",
  entityId: string
) {
  assertPermission(ctx, "tenants:view");
  const agreement = await prisma.externalAgreement.findFirst({
    where: {
      companyId: ctx.companyId,
      entityType,
      entityId,
      ...(isAdobeSandboxAllowed()
        ? {}
        : { NOT: { agreementId: { startsWith: "adobe-sandbox-" } } }),
    },
    orderBy: { createdAt: "desc" },
    include: { signedDocument: true },
  });
  if (!agreement) return null;
  assertBranchAccess(ctx, agreement.branchId);
  const refreshed = await refreshAgreementFromAdobe(ctx, agreement);
  return attachSigningMetadata(ctx.companyId, refreshed);
}

function mapAdobeEventToStatus(eventType: string): ESignStatus | null {
  if (eventType === "AGREEMENT_WORKFLOW_COMPLETED") return ESignStatus.SIGNED;
  if (eventType === "AGREEMENT_RECALLED" || eventType === "AGREEMENT_CANCELLED")
    return ESignStatus.CANCELLED;
  if (eventType === "AGREEMENT_REJECTED" || eventType === "AGREEMENT_DECLINED")
    return ESignStatus.DECLINED;
  if (eventType === "AGREEMENT_EXPIRED") return ESignStatus.EXPIRED;
  if (eventType === "AGREEMENT_CREATED" || eventType === "AGREEMENT_ACTION_REQUESTED")
    return ESignStatus.OUT_FOR_SIGNATURE;
  return null;
}

export async function processAdobeSignWebhook(input: {
  clientIdHeader: string | null;
  payload: Record<string, unknown>;
}) {
  const expectedClientId = process.env.ADOBE_WEBHOOK_CLIENT_ID;
  const signatureValid =
    !expectedClientId || input.clientIdHeader === expectedClientId;

  if (!signatureValid) {
    throw new BusinessRuleError("Adobe Sign webhook client ID verification failed");
  }

  const eventId =
    (input.payload.webhookNotificationId as string) ||
    (input.payload.eventId as string) ||
    crypto
      .createHash("sha256")
      .update(JSON.stringify(input.payload))
      .digest("hex");

  const eventType = String(input.payload.event ?? input.payload.eventType ?? "UNKNOWN");

  const existing = await prisma.webhookEvent.findUnique({
    where: {
      provider_externalEventId: {
        provider: "ADOBE_SIGN",
        externalEventId: eventId,
      },
    },
  });
  if (existing) {
    return { status: "IGNORED_DUPLICATE", eventId };
  }

  const nextStatus = mapAdobeEventToStatus(eventType);
  const stored = await prisma.webhookEvent.create({
    data: {
      provider: "ADOBE_SIGN",
      externalEventId: eventId,
      eventType,
      payloadJson: JSON.parse(JSON.stringify(input.payload)),
      signatureValid,
      status: WebhookStatus.RECEIVED,
    },
  });

  const { enqueueAdobeWebhookEvent } = await import("@/server/queue/queues");
  const { processStoredAdobeWebhook } = await import(
    "@/server/integrations/adobe-sign/adobe-reconcile"
  );
  const queued = await enqueueAdobeWebhookEvent(stored.id);
  if (!queued) {
    const processed = await processStoredAdobeWebhook(stored.id);
    return { ...processed, queued: false };
  }

  return { status: "QUEUED", eventId, eventType, nextStatus, queued: true };
}

export async function markAgreementSigned(
  ctx: AuthContext,
  id: string,
  requestId: string
) {
  assertPermission(ctx, "tenants:write");
  const agreement = await prisma.externalAgreement.findFirst({
    where: {
      companyId: ctx.companyId,
      OR: [{ id }, { agreementId: id }],
    },
  });
  if (!agreement) throw new NotFoundError("E-Sign agreement");
  assertBranchAccess(ctx, agreement.branchId);

  if (!isAdobeSandboxAllowed() && !isSandboxAgreementId(agreement.agreementId)) {
    const refreshed = await refreshAgreementFromAdobe(ctx, agreement);
    if (refreshed.status !== ESignStatus.SIGNED) {
      throw new BusinessRuleError(
        "Adobe Sign has not confirmed this agreement as signed. Status is updated from Adobe, not from the browser."
      );
    }
    return attachSigningMetadata(ctx.companyId, refreshed);
  }

  if (!isAdobeSandboxAllowed()) {
    throw new BusinessRuleError(
      "Sandbox e-sign agreements cannot be marked signed while live Adobe Sign is required."
    );
  }

  if (
    agreement.status === ESignStatus.SIGNED ||
    agreement.status === ESignStatus.CANCELLED ||
    agreement.status === ESignStatus.DECLINED
  ) {
    return agreement;
  }

  return withTransaction(async (tx) => {
    const updated = await tx.externalAgreement.update({
      where: { id: agreement.id },
      data: {
        status: ESignStatus.SIGNED,
        signedAt: new Date(),
      },
    });

    if (agreement.entityType === "LEASE") {
      await tx.lease.updateMany({
        where: { id: agreement.entityId, companyId: ctx.companyId },
        data: { eSignStatus: ESignStatus.SIGNED },
      });
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: agreement.branchId,
        actorUserId: ctx.userId,
        action: "esign.agreement_signed",
        entityType: "ExternalAgreement",
        entityId: agreement.id,
        beforeJson: { status: agreement.status },
        afterJson: { status: ESignStatus.SIGNED },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return updated;
  });
}
