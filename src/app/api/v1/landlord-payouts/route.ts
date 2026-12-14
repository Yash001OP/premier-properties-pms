import { requireAuth } from "@/server/auth/session";
import { created, ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  createLandlordPayout,
  createPayoutSchema,
  listLandlordPayouts,
} from "@/server/modules/finance/finance.service";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  const branchId = request.nextUrl.searchParams.get("branchId") ?? undefined;
  const items = await listLandlordPayouts(ctx, { branchId });
  return ok(items);
});

export const POST = withApiHandler(async (request, _ctx, requestId) => {
  const ctx = await requireAuth(request);
  const body = await parseJsonBody(request, createPayoutSchema);
  const payout = await createLandlordPayout(ctx, body, requestId);
  return created(payout);
});
