import { UserStatus } from "@prisma/client";
import { prisma, withTransaction } from "@/server/db/prisma";
import { recordAuditLog } from "@/server/audit/audit.service";
import {
  BusinessRuleError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from "@/server/http/errors";
import {
  LOGIN_FAILURE_LIMIT,
  LOGIN_FAILURE_WINDOW_MS,
  MFA_FAILURE_LIMIT,
  MFA_FAILURE_WINDOW_MS,
  isPrivilegedMfaRole,
  mfaSetupRequired,
} from "@/server/auth/mfa";
import {
  assertNotRateLimited,
  recordRateLimitFailure,
  resetRateLimit,
} from "@/server/utils/rate-limit";
import {
  buildTotpOtpAuthUri,
  decryptSensitive,
  encryptSensitive,
  generateRandomToken,
  generateTotpSecret,
  hashPassword,
  sha256Hex,
  verifyPassword,
  verifyTotpCode,
} from "@/server/utils/crypto";
import {
  resolveAuthContextFromToken,
  SESSION_TTL_MS,
  type AuthContext,
} from "./session";
import type { AuthUser } from "@/types/entities";

export function toAuthUserDto(ctx: AuthContext): AuthUser {
  return {
    id: ctx.userId,
    name: ctx.fullName,
    email: ctx.email,
    role: ctx.role,
    roleLabel: ctx.roleLabel,
    branchId: ctx.primaryBranchId ?? "all",
    branchName: ctx.primaryBranchName,
    avatarInitials: ctx.avatarInitials,
    jobTitle: ctx.jobTitle,
  };
}

export async function signInWithPassword(input: {
  email: string;
  password: string;
  totpCode?: string;
  ip: string;
  userAgent: string;
  requestId: string;
}) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const loginKey = `login-fail:${normalizedEmail}:${input.ip}`;
  assertNotRateLimited(loginKey, LOGIN_FAILURE_LIMIT);

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (!user || user.deletedAt || !verifyPassword(input.password, user.passwordHash)) {
    try {
      recordRateLimitFailure(loginKey, LOGIN_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW_MS);
    } catch (error) {
      if (error instanceof RateLimitError) throw error;
      throw error;
    }
    throw new UnauthorizedError("Invalid email or password");
  }

  resetRateLimit(loginKey);

  if (user.status !== UserStatus.ACTIVE) {
    throw new UnauthorizedError(`Account is ${user.status.toLowerCase()}; contact Director or HR`);
  }

  const userRole = await prisma.userRole.findFirst({
    where: { userId: user.id },
    include: { role: true },
  });
  const roleCode = userRole?.role.code ?? "property_officer";

  let mfaVerified = !user.twoFactorEnabled && !isPrivilegedMfaRole(roleCode);
  if (user.twoFactorEnabled && input.totpCode) {
    const mfaKey = `mfa-fail:${user.id}`;
    assertNotRateLimited(mfaKey, MFA_FAILURE_LIMIT);
    if (!user.twoFactorSecretEnc) {
      throw new BusinessRuleError("2FA is enabled but secret is missing");
    }
    const secret = decryptSensitive(user.twoFactorSecretEnc);
    if (!verifyTotpCode(secret, input.totpCode)) {
      await recordAuditLog({
        companyId: user.companyId,
        actorUserId: user.id,
        action: "auth.2fa_failed",
        entityType: "User",
        entityId: user.id,
        ip: input.ip,
        userAgent: input.userAgent,
        requestId: input.requestId,
      });
      recordRateLimitFailure(mfaKey, MFA_FAILURE_LIMIT, MFA_FAILURE_WINDOW_MS);
      throw new UnauthorizedError("Invalid two-factor authentication code");
    }
    resetRateLimit(mfaKey);
    mfaVerified = true;
  }

  const rawToken = generateRandomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await withTransaction(async (tx) => {
    await tx.session.create({
      data: {
        userId: user.id,
        tokenHash,
        mfaVerified,
        ipAddress: input.ip,
        userAgent: input.userAgent,
        expiresAt,
      },
    });

    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await recordAuditLog(
      {
        companyId: user.companyId,
        actorUserId: user.id,
        action: mfaVerified ? "auth.login" : "auth.login_mfa_pending",
        entityType: "User",
        entityId: user.id,
        ip: input.ip,
        userAgent: input.userAgent,
        requestId: input.requestId,
      },
      tx
    );
  });

  const ctx = await resolveAuthContextFromToken(rawToken, {
    ip: input.ip,
    userAgent: input.userAgent,
  });
  if (!ctx) {
    throw new UnauthorizedError("Failed to establish session");
  }

  return {
    token: rawToken,
    expiresAt,
    mfaRequired: user.twoFactorEnabled && !mfaVerified,
    mfaSetupRequired: mfaSetupRequired({
      role: roleCode,
      twoFactorEnabled: user.twoFactorEnabled,
    }),
    user: toAuthUserDto(ctx),
    permissions: Array.from(ctx.permissions),
    allowedBranchIds: ctx.allowedBranchIds,
    isAllBranches: ctx.isAllBranches,
  };
}

export async function signOutSession(
  rawToken: string | null,
  ctx: AuthContext | null,
  requestId: string
): Promise<void> {
  if (!rawToken) return;
  const tokenHash = sha256Hex(rawToken);
  await prisma.session.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  if (ctx) {
    await recordAuditLog({
      companyId: ctx.companyId,
      actorUserId: ctx.userId,
      action: "auth.logout",
      entityType: "User",
      entityId: ctx.userId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      requestId,
    });
  }
}

export async function initiateTwoFactorSetup(ctx: AuthContext) {
  const existing = await prisma.user.findUnique({ where: { id: ctx.userId } });
  if (existing?.twoFactorEnabled) {
    throw new BusinessRuleError("Two-factor authentication is already enabled");
  }

  const secret = generateTotpSecret();
  const encrypted = encryptSensitive(secret);

  await prisma.user.update({
    where: { id: ctx.userId },
    data: {
      twoFactorSecretEnc: encrypted,
    },
  });

  return {
    secret,
    otpauthUri: buildTotpOtpAuthUri(ctx.email, secret),
  };
}

export async function confirmTwoFactorSetup(
  ctx: AuthContext,
  code: string,
  requestId: string
) {
  const user = await prisma.user.findUnique({ where: { id: ctx.userId } });
  if (!user?.twoFactorSecretEnc) {
    throw new BusinessRuleError("2FA setup has not been initiated");
  }

  const mfaKey = `mfa-fail:${ctx.userId}`;
  assertNotRateLimited(mfaKey, MFA_FAILURE_LIMIT);
  const secret = decryptSensitive(user.twoFactorSecretEnc);
  if (!verifyTotpCode(secret, code)) {
    await recordAuditLog({
      companyId: ctx.companyId,
      actorUserId: ctx.userId,
      action: "auth.2fa_failed",
      entityType: "User",
      entityId: ctx.userId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      requestId,
    });
    recordRateLimitFailure(mfaKey, MFA_FAILURE_LIMIT, MFA_FAILURE_WINDOW_MS);
    throw new ValidationError("Invalid verification code", [
      { field: "code", message: "The 6-digit TOTP code is invalid or expired" },
    ]);
  }
  resetRateLimit(mfaKey);

  const backupCodes = Array.from({ length: 8 }, () =>
    generateRandomToken(6).toUpperCase().slice(0, 10)
  );
  const backupHashes = backupCodes.map((c) => sha256Hex(c));

  await withTransaction(async (tx) => {
    await tx.user.update({
      where: { id: ctx.userId },
      data: {
        twoFactorEnabled: true,
        twoFactorBackupCodesHash: backupHashes,
      },
    });
    await tx.session.update({
      where: { id: ctx.sessionId },
      data: { mfaVerified: true },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "auth.2fa_enabled",
        entityType: "User",
        entityId: ctx.userId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
  });

  return { enabled: true, backupCodes };
}

export async function verifySessionTwoFactor(
  ctx: AuthContext,
  code: string,
  requestId: string
) {
  const user = await prisma.user.findUnique({ where: { id: ctx.userId } });
  if (!user || !user.twoFactorEnabled || !user.twoFactorSecretEnc) {
    throw new BusinessRuleError("Two-factor authentication is not enabled on this account");
  }

  const mfaKey = `mfa-fail:${ctx.userId}`;
  assertNotRateLimited(mfaKey, MFA_FAILURE_LIMIT);

  const secret = decryptSensitive(user.twoFactorSecretEnc);
  let verified = verifyTotpCode(secret, code);

  if (!verified && Array.isArray(user.twoFactorBackupCodesHash)) {
    const candidateHash = sha256Hex(code.trim().toUpperCase());
    const storedHashes = user.twoFactorBackupCodesHash as string[];
    const idx = storedHashes.indexOf(candidateHash);
    if (idx !== -1) {
      verified = true;
      const remaining = storedHashes.filter((_, i) => i !== idx);
      await prisma.user.update({
        where: { id: user.id },
        data: { twoFactorBackupCodesHash: remaining },
      });
    }
  }

  if (!verified) {
    await recordAuditLog({
      companyId: ctx.companyId,
      actorUserId: ctx.userId,
      action: "auth.2fa_failed",
      entityType: "User",
      entityId: ctx.userId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      requestId,
    });
    recordRateLimitFailure(mfaKey, MFA_FAILURE_LIMIT, MFA_FAILURE_WINDOW_MS);
    throw new UnauthorizedError("Invalid two-factor authentication code");
  }

  resetRateLimit(mfaKey);

  await withTransaction(async (tx) => {
    await tx.session.update({
      where: { id: ctx.sessionId },
      data: { mfaVerified: true },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "auth.2fa_verified",
        entityType: "User",
        entityId: ctx.userId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
  });

  return { mfaVerified: true };
}

export async function createPasswordResetRequest(email: string) {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  if (!user || user.deletedAt) {
    // Do not leak user existence
    return { queued: true };
  }

  const rawToken = generateRandomToken(32);
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: sha256Hex(rawToken),
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    },
  });

  await recordAuditLog({
    companyId: user.companyId,
    actorUserId: user.id,
    action: "auth.password_reset_requested",
    entityType: "User",
    entityId: user.id,
  });

  return { queued: true, devResetToken: process.env.NODE_ENV !== "production" ? rawToken : undefined };
}

export async function resetPasswordWithToken(token: string, newPassword: string) {
  const tokenHash = sha256Hex(token);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!record || record.usedAt || record.expiresAt <= new Date()) {
    throw new ValidationError("Reset token is invalid or has expired");
  }

  const newHash = hashPassword(newPassword);
  await withTransaction(async (tx) => {
    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash: newHash },
    });
    await tx.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });
    await tx.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog(
      {
        companyId: record.user.companyId,
        actorUserId: record.userId,
        action: "auth.password_reset_completed",
        entityType: "User",
        entityId: record.userId,
      },
      tx
    );
  });

  return { reset: true };
}
