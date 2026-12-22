import { requireAuth } from "@/server/auth/session";
import { created, ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import {
  createAdobeAgreement,
  createAgreementSchema,
  getLatestAgreementForEntity,
  listAgreementsQuerySchema,
} from "@/server/integrations/adobe-sign/adobe-sign.service";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  const query = listAgreementsQuerySchema.parse({
    entityType: request.nextUrl.searchParams.get("entityType"),
    entityId: request.nextUrl.searchParams.get("entityId"),
  });
  return ok(await getLatestAgreementForEntity(ctx, query.entityType, query.entityId));
});

export const POST = withApiHandler(async (request, _ctx, requestId) => {
  const ctx = await requireAuth(request);
  const body = await parseJsonBody(request, createAgreementSchema);
  const idempotencyHeader = request.headers.get("idempotency-key") ?? undefined;
  const agreement = await createAdobeAgreement(
    ctx,
    { ...body, idempotencyKey: body.idempotencyKey ?? idempotencyHeader },
    requestId
  );
  return created(agreement);
});
