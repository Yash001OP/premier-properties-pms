import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { UserStatus } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { mfaChallengeRequired } from "@/server/auth/mfa";
import { MfaRequiredError, UnauthorizedError } from "@/server/http/errors";
import { getClientIp } from "@/server/http/response";
import { sha256Hex } from "@/server/utils/crypto";
import type { UserRole as FrontendUserRole } from "@/types/entities";

export const SESSION_COOKIE_NAME = "pp_session";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

export function sessionCookieSecure(): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;
  return (process.env.APP_BASE_URL ?? "").startsWith("https://");
}

export interface AuthContext {
  sessionId: string;
  userId: string;
  companyId: string;
  email: string;
  fullName: string;
  avatarInitials: string;
  jobTitle: string;
  role: FrontendUserRole;
  roleLabel: string;
  permissions: Set<string>;
  allowedBranchIds: string[];
  isAllBranches: boolean;
  primaryBranchId: string | null;
  primaryBranchName: string;
  mfaVerified: boolean;
  twoFactorEnabled: boolean;
  ip: string;
  userAgent: string;
}

export async function extractSessionToken(request?: NextRequest): Promise<string | null> {
  if (request) {
    const authHeader = request.headers.get("authorization");
    if (authHeader?.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.slice(7).trim();
      if (token) return token;
    }
    const cookieVal = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (cookieVal) return cookieVal;
  }

  try {
    const cookieStore = await cookies();
    return cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

export async function resolveAuthContextFromToken(
  token: string,
  meta: { ip?: string; userAgent?: string } = {}
): Promise<AuthContext | null> {
  const tokenHash = sha256Hex(token);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          userRoles: {
            include: {
              role: {
                include: {
                  rolePermissions: {
                    include: { permission: true },
                  },
                },
              },
            },
          },
          userBranches: {
            include: { branch: true },
          },
        },
      },
    },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    return null;
  }

  const { user } = session;
  if (user.deletedAt || user.status !== UserStatus.ACTIVE) {
    return null;
  }

  const primaryRoleAssignment = user.userRoles[0];
  const roleCode = (primaryRoleAssignment?.role.code ?? "property_officer") as FrontendUserRole;
  const roleLabel = primaryRoleAssignment?.role.name ?? "Property Officer";

  const permissions = new Set<string>();
  let hasCompanyWideRole = false;
  for (const ur of user.userRoles) {
    if (ur.branchId === null) {
      hasCompanyWideRole = true;
    }
    for (const rp of ur.role.rolePermissions) {
      permissions.add(rp.permission.code);
    }
  }

  const allowedBranchIds = user.userBranches.map((ub) => ub.branchId);
  const primaryBranchLink =
    user.userBranches.find((ub) => ub.isPrimary) ?? user.userBranches[0] ?? null;

  const isAllBranches = roleCode === "director" || hasCompanyWideRole;

  return {
    sessionId: session.id,
    userId: user.id,
    companyId: user.companyId,
    email: user.email,
    fullName: user.fullName,
    avatarInitials: user.avatarInitials,
    jobTitle: user.jobTitle,
    role: roleCode,
    roleLabel,
    permissions,
    allowedBranchIds,
    isAllBranches,
    primaryBranchId: isAllBranches ? "all" : (primaryBranchLink?.branchId ?? null),
    primaryBranchName: isAllBranches
      ? "All Branches"
      : (primaryBranchLink?.branch.name ?? "Unassigned"),
    mfaVerified: session.mfaVerified,
    twoFactorEnabled: user.twoFactorEnabled,
    ip: meta.ip ?? "unknown",
    userAgent: meta.userAgent ?? "unknown",
  };
}

export async function requireAuth(
  request: NextRequest,
  options: { allowUnverifiedMfa?: boolean } = {}
): Promise<AuthContext> {
  const token = await extractSessionToken(request);
  if (!token) {
    throw new UnauthorizedError("Authentication is required");
  }

  const ctx = await resolveAuthContextFromToken(token, {
    ip: getClientIp(request),
    userAgent: request.headers.get("user-agent") ?? "unknown",
  });

  if (!ctx) {
    throw new UnauthorizedError("Invalid or expired session");
  }

  if (
    !options.allowUnverifiedMfa &&
    mfaChallengeRequired({
      role: ctx.role,
      twoFactorEnabled: ctx.twoFactorEnabled,
      mfaVerified: ctx.mfaVerified,
    })
  ) {
    throw new MfaRequiredError();
  }

  return ctx;
}
