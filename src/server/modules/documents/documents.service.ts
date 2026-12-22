import { z } from "zod";
import {
  DocumentCategory,
  DocumentOwnerType,
  DocumentVisibility,
  Prisma,
  StorageProvider,
} from "@prisma/client";
import { prisma, withTransaction } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import {
  assertBranchAccess,
  assertDirector,
  assertDocumentAccess,
  assertPermission,
  buildBranchWhereFilter,
  canAccessDocument,
  CONFIDENTIAL_DOCUMENT_CATEGORIES,
} from "@/server/authorization/policy";
import { recordAuditLog } from "@/server/audit/audit.service";
import { NotFoundError, ValidationError } from "@/server/http/errors";
import { formatDateOnly } from "@/server/modules/common/mappers";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";
import { GoogleDriveStorageProvider } from "@/server/integrations/storage/google-drive.provider";
import { resolveOwnerFolderId } from "@/server/modules/documents/folder-tree";
import type { DocumentFile } from "@/types/entities";

// ============================================================================
// DTOs & Validation (Clarification #08 & #11)
// ============================================================================

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
]);

export const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB per clarification #08

const optionalUuid = z.preprocess((value) => {
  if (value === "" || value === undefined) return null;
  if (typeof value === "string" && !z.string().uuid().safeParse(value).success) {
    return null;
  }
  return value;
}, z.string().uuid().nullable().optional());

export const createDocumentMetadataSchema = z.object({
  name: z.string().trim().min(1).max(255),
  category: z.string().trim().min(1).max(80),
  entityType: z
    .enum([
      "Property",
      "Tenant",
      "Landlord",
      "Compliance",
      "System Template",
      "Maintenance Job",
      "Invoice",
      "Unit",
      "Contractor",
      "Unlinked",
    ])
    .default("Property"),
  ownerId: optionalUuid,
  entityReference: z.string().trim().default(""),
  propertyId: optionalUuid,
  branchId: z.string().uuid(),
  fileSize: z.string().trim().default("120 KB"),
  sizeBytes: z.coerce.number().int().min(0).max(MAX_PDF_BYTES).default(122880),
  fileType: z.enum(["PDF", "DOCX", "XLSX", "JPG"]).default("PDF"),
  mimeType: z.string().default("application/pdf"),
  providerFileId: z.string().trim().optional(),
  providerFolderId: z.string().trim().optional().nullable(),
  webViewUrl: z.string().trim().optional().nullable(),
  checksum: z.string().trim().optional().nullable(),
});

export const driveUploadSessionSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().refine((m) => ALLOWED_UPLOAD_MIME_TYPES.has(m), {
    message: "Unsupported file type. Allowed: PDF, JPG, PNG, DOCX, XLSX, CSV.",
  }),
  sizeBytes: z.coerce.number().int().positive().max(MAX_PDF_BYTES),
  branchId: z.string().uuid(),
  propertyCode: z.string().trim().optional(),
  folderId: z.string().trim().optional(),
});

export const linkExistingDriveFileSchema = createDocumentMetadataSchema.extend({
  providerFileId: z.string().trim().min(3),
});

export const changeConfidentialitySchema = z.object({
  isConfidential: z.boolean(),
});

// ============================================================================
// Mappers
// ============================================================================

function mapCategory(val: string): DocumentCategory {
  const map: Record<string, DocumentCategory> = {
    "Lease Agreement": DocumentCategory.LEASE_AGREEMENT,
    Contract: DocumentCategory.LEASE_AGREEMENT,
    "Compliance Certificate": DocumentCategory.COMPLIANCE_CERTIFICATE,
    Certificate: DocumentCategory.COMPLIANCE_CERTIFICATE,
    "Inspection Report": DocumentCategory.INSPECTION_REPORT,
    "Landlord Contract": DocumentCategory.LANDLORD_CONTRACT,
    Agreement: DocumentCategory.LANDLORD_CONTRACT,
    Invoice: DocumentCategory.INVOICE,
    Receipt: DocumentCategory.INVOICE,
    Template: DocumentCategory.TEMPLATE,
    "Tenant ID": DocumentCategory.TENANT_ID,
    Identification: DocumentCategory.TENANT_ID,
    "Landlord ID": DocumentCategory.TENANT_ID,
    "ID & Supporting": DocumentCategory.TENANT_ID,
    Passport: DocumentCategory.PASSPORT,
    "Right to Rent": DocumentCategory.RIGHT_TO_RENT,
    "Bank Details": DocumentCategory.BANK_DETAILS,
    "Signed Agreement": DocumentCategory.SIGNED_AGREEMENT,
    "Repair Photo": DocumentCategory.REPAIR_PHOTO,
    Image: DocumentCategory.REPAIR_PHOTO,
    "Proof of Ownership": DocumentCategory.LANDLORD_CONTRACT,
    "Property Ownership": DocumentCategory.LANDLORD_CONTRACT,
    "PEP Search": DocumentCategory.TENANT_ID,
    "Sanctions Search": DocumentCategory.TENANT_ID,
    Other: DocumentCategory.LEASE_AGREEMENT,
  };
  return map[val] ?? DocumentCategory.LEASE_AGREEMENT;
}

function unmapCategory(val: DocumentCategory): DocumentFile["category"] {
  if (val === DocumentCategory.COMPLIANCE_CERTIFICATE) return "Compliance Certificate";
  if (val === DocumentCategory.INSPECTION_REPORT) return "Inspection Report";
  if (val === DocumentCategory.LANDLORD_CONTRACT) return "Landlord Contract";
  if (val === DocumentCategory.INVOICE) return "Invoice";
  if (val === DocumentCategory.TEMPLATE) return "Template";
  if (val === DocumentCategory.TENANT_ID) return "Tenant ID";
  if (val === DocumentCategory.PASSPORT) return "Passport";
  if (val === DocumentCategory.RIGHT_TO_RENT) return "Right to Rent";
  if (val === DocumentCategory.BANK_DETAILS) return "Bank Details";
  if (val === DocumentCategory.SIGNED_AGREEMENT) return "Signed Agreement";
  if (val === DocumentCategory.REPAIR_PHOTO) return "Repair Photo";
  return "Lease Agreement";
}

function mapOwnerType(val: string): DocumentOwnerType {
  if (val === "Tenant") return DocumentOwnerType.TENANT;
  if (val === "Landlord") return DocumentOwnerType.LANDLORD;
  if (val === "Compliance") return DocumentOwnerType.COMPLIANCE;
  if (val === "System Template") return DocumentOwnerType.SYSTEM_TEMPLATE;
  if (val === "Maintenance Job") return DocumentOwnerType.MAINTENANCE_JOB;
  if (val === "Invoice") return DocumentOwnerType.INVOICE;
  return DocumentOwnerType.PROPERTY;
}

function unmapOwnerType(val: DocumentOwnerType): DocumentFile["entityType"] {
  if (val === DocumentOwnerType.TENANT) return "Tenant";
  if (val === DocumentOwnerType.LANDLORD) return "Landlord";
  if (val === DocumentOwnerType.COMPLIANCE) return "Compliance";
  if (val === DocumentOwnerType.SYSTEM_TEMPLATE) return "System Template";
  return "Property";
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function documentAccessUrl(documentId: string): string {
  return `/api/v1/files/${documentId}/download`;
}

export async function findDocumentForAccess(companyId: string, idOrProviderFileId: string) {
  const key = decodeURIComponent(idOrProviderFileId);
  return prisma.document.findFirst({
    where: UUID_PATTERN.test(key)
      ? {
          companyId,
          deletedAt: null,
          OR: [{ id: key }, { providerFileId: key }],
        }
      : {
          companyId,
          deletedAt: null,
          providerFileId: key,
        },
  });
}

function clientWebViewUrl(
  d: Prisma.DocumentGetPayload<Record<string, never>>
): string {
  if (d.webViewUrl && /^https?:\/\//i.test(d.webViewUrl)) {
    return d.webViewUrl;
  }
  return documentAccessUrl(d.id);
}

export function mapDocumentDto(
  d: Prisma.DocumentGetPayload<Record<string, never>>
): DocumentFile {
  return {
    id: d.id,
    name: d.name,
    category: unmapCategory(d.category),
    entityType: unmapOwnerType(d.ownerType),
    entityReference: d.entityReference,
    propertyId: d.propertyId,
    branchId: d.branchId,
    uploadedBy: d.uploadedByName,
    uploadedAt: formatDateOnly(d.createdAt),
    fileSize: d.fileSizeLabel,
    fileType: (["PDF", "DOCX", "XLSX", "JPG"].includes(d.fileType)
      ? d.fileType
      : "PDF") as DocumentFile["fileType"],
    webViewUrl: clientWebViewUrl(d),
    ownerId: d.ownerId,
    isConfidential: d.isConfidential,
  };
}

// ============================================================================
// Service Functions
// ============================================================================

export async function listDocuments(
  ctx: AuthContext,
  filters: { branchId?: string; propertyId?: string; category?: string } = {}
): Promise<DocumentFile[]> {
  assertPermission(ctx, "files:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);

  const rows = await prisma.document.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...branchWhere,
      ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
      ...(filters.category ? { category: mapCategory(filters.category) } : {}),
    },
    orderBy: { createdAt: "desc" },
  });

  // Enforce confidentiality & maintenance-only access rules per user role!
  return rows.filter((doc) => canAccessDocument(ctx, doc)).map(mapDocumentDto);
}

export async function createDriveUploadSession(
  ctx: AuthContext,
  input: z.infer<typeof driveUploadSessionSchema>
) {
  assertPermission(ctx, "files:write");
  assertBranchAccess(ctx, input.branchId);

  let folderId = input.folderId;
  if (!folderId && input.propertyCode) {
    const property = await prisma.property.findFirst({
      where: {
        companyId: ctx.companyId,
        code: input.propertyCode,
        deletedAt: null,
      },
      select: { id: true, driveFolderId: true },
    });
    folderId = property?.driveFolderId ?? undefined;
  }

  const provider = await getStorageProvider(ctx.companyId);
  if (provider instanceof GoogleDriveStorageProvider) {
    const session = await provider.createResumableUploadSession({
      fileName: input.fileName,
      mimeType: input.mimeType,
      folderId,
    });
    return {
      provider: "GOOGLE_DRIVE",
      uploadUrl: session.uploadUrl,
      folderId: session.folderId ?? folderId ?? null,
    };
  }

  return {
    provider: provider.providerName,
    uploadUrl: "/api/v1/files",
    folderId: folderId ?? null,
    directUploadMode: true,
  };
}

export async function createDocumentMetadata(
  ctx: AuthContext,
  input: z.infer<typeof createDocumentMetadataSchema>,
  requestId: string
): Promise<DocumentFile> {
  assertPermission(ctx, "files:write");
  assertBranchAccess(ctx, input.branchId);

  if (input.mimeType && !ALLOWED_UPLOAD_MIME_TYPES.has(input.mimeType)) {
    throw new ValidationError("Unsupported file MIME type");
  }

  const category = mapCategory(input.category);
  const ownerType = mapOwnerType(input.entityType);
  const isConfidential = CONFIDENTIAL_DOCUMENT_CATEGORIES.has(category);
  const visibility =
    ownerType === DocumentOwnerType.MAINTENANCE_JOB
      ? DocumentVisibility.MAINTENANCE_JOB_ONLY
      : isConfidential
      ? DocumentVisibility.CONFIDENTIAL
      : DocumentVisibility.STANDARD;

  const provider = await getStorageProvider(ctx.companyId);
  const providerFileId =
    input.providerFileId || `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const providerFolderId =
    input.providerFolderId ??
    (await resolveOwnerFolderId({
      companyId: ctx.companyId,
      ownerType: input.entityType,
      ownerId: input.ownerId,
      propertyId: input.propertyId,
    })) ??
    null;

  const created = await withTransaction(async (tx) => {
    const doc = await tx.document.create({
      data: {
        companyId: ctx.companyId,
        branchId: input.branchId,
        provider: provider.providerName as StorageProvider,
        providerFileId,
        providerFolderId,
        name: input.name,
        mimeType: input.mimeType,
        fileType: input.fileType,
        sizeBytes: input.sizeBytes,
        fileSizeLabel: input.fileSize,
        checksum: input.checksum ?? null,
        webViewUrl:
          provider.providerName === "LOCAL_DEV"
            ? null
            : (input.webViewUrl ?? null),
        ownerType,
        ownerId: input.ownerId ?? input.propertyId ?? null,
        propertyId: input.propertyId ?? null,
        entityReference: input.entityReference,
        category,
        isConfidential,
        visibility,
        uploadedByUserId: ctx.userId,
        uploadedByName: ctx.fullName,
      },
    });

    await tx.documentAccessLog.create({
      data: {
        documentId: doc.id,
        actorUserId: ctx.userId,
        action: "UPLOAD",
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: doc.branchId,
        actorUserId: ctx.userId,
        action: "document.upload",
        entityType: "Document",
        entityId: doc.id,
        afterJson: {
          name: doc.name,
          category: doc.category,
          isConfidential: doc.isConfidential,
          provider: doc.provider,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    if (provider.providerName === "LOCAL_DEV") {
      return tx.document.update({
        where: { id: doc.id },
        data: { webViewUrl: documentAccessUrl(doc.id) },
      });
    }

    return doc;
  });

  return mapDocumentDto(created);
}

export async function openDocument(
  ctx: AuthContext,
  id: string,
  requestId: string
) {
  assertPermission(ctx, "files:view");
  const doc = await findDocumentForAccess(ctx.companyId, id);
  if (!doc) throw new NotFoundError("Document");
  assertDocumentAccess(ctx, doc);

  const provider = await getStorageProvider(ctx.companyId);
  const accessUrl =
    provider.providerName === "LOCAL_DEV"
      ? documentAccessUrl(doc.id)
      : (doc.webViewUrl && /^https?:\/\//i.test(doc.webViewUrl)
          ? doc.webViewUrl
          : await provider.createAccessLink(doc.providerFileId));

  await withTransaction(async (tx) => {
    await tx.documentAccessLog.create({
      data: {
        documentId: doc.id,
        actorUserId: ctx.userId,
        action: "VIEW",
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });

    if (doc.isConfidential) {
      await recordAuditLog(
        {
          companyId: ctx.companyId,
          branchId: doc.branchId,
          actorUserId: ctx.userId,
          action: "document.confidential_accessed",
          entityType: "Document",
          entityId: doc.id,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
          requestId,
        },
        tx
      );
    }
  });

  return {
    id: doc.id,
    name: doc.name,
    mimeType: doc.mimeType,
    isConfidential: doc.isConfidential,
    accessUrl,
  };
}

export async function changeDocumentConfidentiality(
  ctx: AuthContext,
  id: string,
  isConfidential: boolean,
  requestId: string
) {
  assertDirector(ctx);
  const doc = await prisma.document.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
  });
  if (!doc) throw new NotFoundError("Document");

  const updated = await withTransaction(async (tx) => {
    const res = await tx.document.update({
      where: { id },
      data: {
        isConfidential,
        visibility: isConfidential
          ? DocumentVisibility.CONFIDENTIAL
          : DocumentVisibility.STANDARD,
      },
    });
    await tx.documentAccessLog.create({
      data: {
        documentId: id,
        actorUserId: ctx.userId,
        action: "CONFIDENTIALITY_CHANGED",
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: doc.branchId,
        actorUserId: ctx.userId,
        action: "document.confidentiality_changed",
        entityType: "Document",
        entityId: id,
        beforeJson: { isConfidential: doc.isConfidential },
        afterJson: { isConfidential },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return res;
  });

  return mapDocumentDto(updated);
}

export async function deleteDocument(
  ctx: AuthContext,
  id: string,
  requestId: string
): Promise<void> {
  assertPermission(ctx, "files:write");
  const doc = await prisma.document.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
  });
  if (!doc) throw new NotFoundError("Document");
  assertDocumentAccess(ctx, doc);

  await withTransaction(async (tx) => {
    await tx.document.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    await tx.documentAccessLog.create({
      data: {
        documentId: id,
        actorUserId: ctx.userId,
        action: "DELETE",
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: doc.branchId,
        actorUserId: ctx.userId,
        action: "document.delete",
        entityType: "Document",
        entityId: id,
        beforeJson: { name: doc.name, providerFileId: doc.providerFileId },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
  });
}
