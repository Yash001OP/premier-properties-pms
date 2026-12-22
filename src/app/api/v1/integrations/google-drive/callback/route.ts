import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { BusinessRuleError } from "@/server/http/errors";
import { withApiHandler } from "@/server/http/response";
import {
  DRIVE_OAUTH_STATE_COOKIE,
  completeGoogleDriveOAuth,
} from "@/server/integrations/storage/google-drive-oauth";

function appBaseUrl(): string {
  return process.env.APP_BASE_URL ?? "http://localhost:3000";
}

export const GET = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const cookieState = request.cookies.get(DRIVE_OAUTH_STATE_COOKIE)?.value;
  if (!code || !state) {
    throw new BusinessRuleError("Google Drive callback requires code and state");
  }
  if (cookieState && cookieState !== state) {
    throw new BusinessRuleError("Google Drive OAuth state is invalid or expired");
  }

  try {
    await completeGoogleDriveOAuth({
      code,
      state,
      companyId: ctx.companyId,
      userId: ctx.userId,
    });
    const redirect = NextResponse.redirect(`${appBaseUrl()}/admin?drive=connected`);
    redirect.cookies.set(DRIVE_OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return redirect;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Google Drive connection failed";
    return NextResponse.redirect(
      `${appBaseUrl()}/admin?drive=error&message=${encodeURIComponent(message)}`
    );
  }
});
