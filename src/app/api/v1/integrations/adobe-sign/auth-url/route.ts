import { requireAuth } from "@/server/auth/session";
import { ok, withApiHandler } from "@/server/http/response";
import {
  ADOBE_OAUTH_STATE_COOKIE,
  startAdobeOAuth,
} from "@/server/integrations/adobe-sign/adobe-oauth";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  const result = await startAdobeOAuth(ctx);
  const response = ok(result);
  response.cookies.set(ADOBE_OAUTH_STATE_COOKIE, result.state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 10 * 60,
  });
  return response;
});
