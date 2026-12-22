import { requireAuth } from "@/server/auth/session";
import { ok, withApiHandler } from "@/server/http/response";
import { getExportJob } from "@/server/modules/reports/reports.service";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ jobId: string }> }) => {
    const ctx = await requireAuth(request);
    const { jobId } = await context.params;
    return ok(await getExportJob(ctx, jobId));
  }
);
