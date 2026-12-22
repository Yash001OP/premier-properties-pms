import { NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { BusinessRuleError } from "@/server/http/errors";
import { ok, withApiHandler } from "@/server/http/response";
import {
  ADOBE_OAUTH_STATE_COOKIE,
  completeAdobeOAuth,
  connectAdobeSandbox,
} from "@/server/integrations/adobe-sign/adobe-oauth";

function appBaseUrl(): string {
  return process.env.APP_BASE_URL ?? "http://localhost:3000";
}

export const GET = withApiHandler(async (request) => {
  const sandbox = request.nextUrl.searchParams.get("sandbox") === "1";
  if (sandbox) {
    const ctx = await requireAuth(request);
    return ok(await connectAdobeSandbox(ctx));
  }

  const ctx = await requireAuth(request);
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const cookieState = request.cookies.get(ADOBE_OAUTH_STATE_COOKIE)?.value;
  if (!code || !state) {
    throw new BusinessRuleError("Adobe Sign callback requires code and state");
  }
  if (cookieState && cookieState !== state) {
    throw new BusinessRuleError("Adobe Sign OAuth state is invalid or expired");
  }

  try {
    await completeAdobeOAuth({
      code,
      state,
      companyId: ctx.companyId,
      userId: ctx.userId,
    });
    const redirect = NextResponse.redirect(`${appBaseUrl()}/admin?adobe=connected`);
    redirect.cookies.set(ADOBE_OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return redirect;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Adobe Sign connection failed";
    return NextResponse.redirect(
      `${appBaseUrl()}/admin?adobe=error&message=${encodeURIComponent(message)}`
    );
  }
});

export const POST = withApiHandler(async (request) => {
  const ctx = await requireAuth(request);
  return ok(await connectAdobeSandbox(ctx));
});
