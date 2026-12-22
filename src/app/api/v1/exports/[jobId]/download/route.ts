import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { assertPermission } from "@/server/authorization/policy";
import { prisma } from "@/server/db/prisma";
import { NotFoundError } from "@/server/http/errors";
import { withApiHandler } from "@/server/http/response";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ jobId: string }> }) => {
    const ctx = await requireAuth(request);
    assertPermission(ctx, "reports:export");
    const { jobId } = await context.params;
    const job = await prisma.backgroundJob.findFirst({
      where: { id: jobId, companyId: ctx.companyId },
    });
    if (!job || job.status !== "COMPLETED") throw new NotFoundError("Export file");
    const result = job.resultJson as { providerFileId?: string; fileName?: string } | null;
    if (!result?.providerFileId) throw new NotFoundError("Export file");
    const provider = await getStorageProvider(ctx.companyId);
    const buffer = await provider.download(result.providerFileId);
    const fileName = result.fileName ?? "export.bin";
    const mime = fileName.endsWith(".pdf")
      ? "application/pdf"
      : fileName.endsWith(".xlsx")
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "text/csv";
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  }
);
