import { requireAuth } from "@/server/auth/session";
import { ok, withApiHandler } from "@/server/http/response";
import {
  DRIVE_OAUTH_STATE_COOKIE,
  startGoogleDriveOAuth,
} from "@/server/integrations/storage/google-drive-oauth";

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  const result = await startGoogleDriveOAuth(ctx);
  const response = ok(result);
  response.cookies.set(DRIVE_OAUTH_STATE_COOKIE, result.state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 10 * 60,
  });
  return response;
});
