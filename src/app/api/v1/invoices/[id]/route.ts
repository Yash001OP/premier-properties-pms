import { requireAuth } from "@/server/auth/session";
import { ok, withApiHandler } from "@/server/http/response";
import { getInvoiceById } from "@/server/modules/finance/finance.service";

export const GET = withApiHandler(
  async (request, context: { params: Promise<{ id: string }> }) => {
    const ctx = await requireAuth(request);
    const { id } = await context.params;
    const invoice = await getInvoiceById(ctx, id);
    return ok(invoice);
  }
);
