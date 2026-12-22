import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { withApiHandler } from "@/server/http/response";
import { NotFoundError } from "@/server/http/errors";
import { assertDocumentAccess, assertPermission } from "@/server/authorization/policy";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";
import { findDocumentForAccess } from "@/server/modules/documents/documents.service";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }) => {
    const ctx = await requireAuth(request);
    assertPermission(ctx, "files:view");
    const { id } = await context.params;

    const doc = await findDocumentForAccess(ctx.companyId, id);
    if (!doc) throw new NotFoundError("Document");
    assertDocumentAccess(ctx, doc);

    const provider = await getStorageProvider(ctx.companyId);
    try {
      const buffer = await provider.download(doc.providerFileId);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": doc.mimeType || "application/octet-stream",
          "Content-Disposition": `inline; filename="${doc.name.replace(/"/g, "")}"`,
        },
      });
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String((error as { code?: string }).code)
          : "";
      if (code === "ENOENT") throw new NotFoundError("Document file");
      throw error;
    }
  }
);
