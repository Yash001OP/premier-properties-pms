import crypto from "node:crypto";
import { z } from "zod";
import {
  ESignStatus,
  IntegrationProvider,
  WebhookStatus,
} from "@prisma/client";
import { prisma, withTransaction } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import { assertBranchAccess, assertPermission } from "@/server/authorization/policy";
import { recordAuditLog } from "@/server/audit/audit.service";
import { BusinessRuleError, NotFoundError } from "@/server/http/errors";
import { decryptSensitive } from "@/server/utils/crypto";

// ============================================================================
// DTOs
// ============================================================================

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

// ============================================================================
// Service Functions (Blueprint Section 9)
// ============================================================================

async function getAdobeAccessToken(companyId: string): Promise<string | null> {
  const conn = await prisma.integrationConnection.findUnique({
    where: {
      companyId_provider: {
        companyId,
        provider: IntegrationProvider.ADOBE_SIGN,
      },
    },
  });
  if (!conn || conn.status !== "CONNECTED" || !conn.tokenSecretRef) {
    return null;
  }
  try {
    const parsed = JSON.parse(decryptSensitive(conn.tokenSecretRef)) as {
      accessToken?: string;
    };
    return parsed.accessToken ?? null;
  } catch {
    return null;
  }
}

export async function createAdobeAgreement(
  ctx: AuthContext,
  input: z.infer<typeof createAgreementSchema>,
  requestId: string
) {
  assertPermission(ctx, "tenants:write");
  assertBranchAccess(ctx, input.branchId);

  if (input.idempotencyKey) {
    const existing = await prisma.externalAgreement.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) return existing;
  }

  const accessToken = await getAdobeAccessToken(ctx.companyId);
  const apiBase =
    process.env.ADOBE_API_BASE_URL ?? "https://api.eu1.adobesign.com/api/rest/v6";

  let agreementId: string;
  let initialStatus: ESignStatus = ESignStatus.OUT_FOR_SIGNATURE;

  if (accessToken && input.transientDocumentId) {
    const res = await fetch(`${apiBase}/agreements`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fileInfos: [{ transientDocumentId: input.transientDocumentId }],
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
      await prisma.integrationSyncLog.create({
        data: {
          provider: "ADOBE_SIGN",
          operation: "CREATE_AGREEMENT",
          entityType: input.entityType,
          entityId: input.entityId,
          status: "FAILED",
          finishedAt: new Date(),
          error: await res.text(),
        },
      });
      throw new BusinessRuleError(`Adobe Sign rejected agreement creation (${res.status})`);
    }

    const data = (await res.json()) as { id: string };
    agreementId = data.id;
  } else {
    agreementId = `adobe-sandbox-${crypto.randomUUID()}`;
    initialStatus = ESignStatus.OUT_FOR_SIGNATURE;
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
        detailsJson: { agreementId, status: initialStatus },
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

  return agreement;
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
  return agreement;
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

/**
 * Idempotent Adobe Acrobat Sign Webhook Processor (Blueprint Section 9.3).
 */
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
  const agreementObj = (input.payload.agreement ?? {}) as Record<string, unknown>;
  const adobeAgreementId = String(
    agreementObj.id ?? input.payload.agreementId ?? ""
  );

  // Deduplicate by unique(provider, externalEventId)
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

  await withTransaction(async (tx) => {
    const evt = await tx.webhookEvent.create({
      data: {
        provider: "ADOBE_SIGN",
        externalEventId: eventId,
        eventType,
        payloadJson: JSON.parse(JSON.stringify(input.payload)),
        signatureValid,
        status: WebhookStatus.RECEIVED,
      },
    });

    if (adobeAgreementId && nextStatus) {
      const local = await tx.externalAgreement.findUnique({
        where: { agreementId: adobeAgreementId },
      });

      if (local) {
        await tx.externalAgreement.update({
          where: { id: local.id },
          data: {
            status: nextStatus,
            ...(nextStatus === ESignStatus.SIGNED ? { signedAt: new Date() } : {}),
            ...(nextStatus === ESignStatus.CANCELLED ? { cancelledAt: new Date() } : {}),
          },
        });

        if (local.entityType === "LEASE") {
          await tx.lease.updateMany({
            where: { id: local.entityId },
            data: { eSignStatus: nextStatus },
          });
        }

        await recordAuditLog(
          {
            companyId: local.companyId,
            branchId: local.branchId,
            action: `esign.webhook_${eventType.toLowerCase()}`,
            entityType: "ExternalAgreement",
            entityId: local.id,
            afterJson: { adobeAgreementId, nextStatus },
          },
          tx
        );
      }
    }

    await tx.webhookEvent.update({
      where: { id: evt.id },
      data: { status: WebhookStatus.PROCESSED, processedAt: new Date() },
    });
  });

  return { status: "PROCESSED", eventId, eventType, nextStatus };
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
