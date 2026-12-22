import { z } from "zod";
import {
  createPasswordResetRequest,
  signInWithPassword,
} from "@/server/auth/auth.service";
import { SESSION_COOKIE_NAME, SESSION_TTL_MS, sessionCookieSecure } from "@/server/auth/session";
import { getClientIp, ok, parseJsonBody, withApiHandler } from "@/server/http/response";
import { assertRateLimit } from "@/server/utils/rate-limit";

const signInSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(4),
  totpCode: z.string().optional(),
});

export const POST = withApiHandler(async (request, _ctx, requestId) => {
  const ip = getClientIp(request);
  assertRateLimit(`login:${ip}`, 20, 60_000);

  const body = await parseJsonBody(request, signInSchema);
  const result = await signInWithPassword({
    email: body.email,
    password: body.password,
    totpCode: body.totpCode,
    ip,
    userAgent: request.headers.get("user-agent") ?? "unknown",
    requestId,
  });

  const response = ok({
    user: result.user,
    mfaRequired: result.mfaRequired,
    mfaSetupRequired: result.mfaSetupRequired,
    permissions: result.permissions,
    allowedBranchIds: result.allowedBranchIds,
    isAllBranches: result.isAllBranches,
    mockMode: false,
  });

  response.cookies.set(SESSION_COOKIE_NAME, result.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: sessionCookieSecure(),
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });

  return response;
});

export { createPasswordResetRequest };
