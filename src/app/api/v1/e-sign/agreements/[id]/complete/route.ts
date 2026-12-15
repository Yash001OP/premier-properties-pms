import { requireAuth } from "@/server/auth/session";
import { ok, withApiHandler } from "@/server/http/response";
import { markAgreementSigned } from "@/server/integrations/adobe-sign/adobe-sign.service";

export const POST = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const agreement = await markAgreementSigned(ctx, id, requestId);
    return ok(agreement);
  }
);
