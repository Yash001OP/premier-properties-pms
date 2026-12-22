import { requireAuth } from "@/server/auth/session";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";
import { created, ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import { ValidationError } from "@/server/http/errors";
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  createDocumentMetadata,
  createDocumentMetadataSchema,
  listDocuments,
  MAX_PDF_BYTES,
} from "@/server/modules/documents/documents.service";
import { resolveOwnerFolderId } from "@/server/modules/documents/folder-tree";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  const sp = request.nextUrl.searchParams;
  const items = await listDocuments(ctx, {
    branchId: sp.get("branchId") ?? undefined,
    propertyId: sp.get("propertyId") ?? undefined,
    category: sp.get("category") ?? undefined,
  });
  return ok(items);
});

export const POST = withApiHandler(async (request, _ctx, requestId) => {
  const ctx = await requireAuth(request);
  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new ValidationError("Missing 'file' field in multipart upload");
    }
    if (!ALLOWED_UPLOAD_MIME_TYPES.has(file.type)) {
      throw new ValidationError(
        `Unsupported MIME type '${file.type}'. Allowed: PDF, JPG, PNG, DOCX, XLSX, CSV.`
      );
    }
    if (file.size > MAX_PDF_BYTES) {
      throw new ValidationError("File size exceeds 20 MB limit");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const storage = await getStorageProvider(ctx.companyId);
    const propertyId = (form.get("propertyId") as string | null) ?? null;
    const ownerId = (form.get("ownerId") as string | null) ?? null;
    const entityType = (form.get("entityType") as string | null) ?? "Property";
    const folderId =
      (form.get("folderId") as string | null) ??
      (await resolveOwnerFolderId({
        companyId: ctx.companyId,
        ownerType: entityType,
        ownerId,
        propertyId,
      }));
    const uploaded = await storage.upload({
      fileName: file.name,
      mimeType: file.type,
      buffer,
      folderId: folderId ?? undefined,
    });

    const ext = file.name.split(".").pop()?.toUpperCase();
    const fileType =
      ext === "DOCX" || ext === "XLSX" || ext === "JPG" || ext === "JPEG" || ext === "PNG"
        ? ext === "JPEG" || ext === "PNG"
          ? "JPG"
          : ext
        : "PDF";

    const doc = await createDocumentMetadata(
      ctx,
      createDocumentMetadataSchema.parse({
        name: (form.get("name") as string | null) ?? file.name,
        category: (form.get("category") as string | null) ?? "Lease Agreement",
        entityType,
        ownerId,
        entityReference: (form.get("entityReference") as string | null) ?? "",
        propertyId,
        branchId:
          (form.get("branchId") as string | null) ||
          (ctx.primaryBranchId && ctx.primaryBranchId !== "all"
            ? ctx.primaryBranchId
            : ctx.allowedBranchIds[0]),
        fileSize: `${Math.max(1, Math.round(file.size / 1024))} KB`,
        sizeBytes: file.size,
        fileType,
        mimeType: file.type,
        providerFileId: uploaded.providerFileId,
        providerFolderId: uploaded.providerFolderId ?? null,
        webViewUrl: uploaded.webViewUrl ?? null,
        checksum: uploaded.checksum,
      }),
      requestId
    );
    return created(doc);
  }

  const body = await parseJsonBody(request, createDocumentMetadataSchema);
  const doc = await createDocumentMetadata(ctx, body, requestId);
  return created(doc);
});
