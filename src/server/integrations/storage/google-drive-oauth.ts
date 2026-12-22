import crypto from "node:crypto";
import { IntegrationProvider, IntegrationStatus } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import { assertDirector } from "@/server/authorization/policy";
import { BusinessRuleError } from "@/server/http/errors";
import { decryptSensitive, encryptSensitive } from "@/server/utils/crypto";
import { buildGoogleOAuthUrl, GoogleDriveStorageProvider } from "@/server/integrations/storage/google-drive.provider";

export const DRIVE_OAUTH_STATE_COOKIE = "pp_drive_oauth_state";

export interface GoogleDriveTokenPayload {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scope?: string;
}

const oauthStates = new Map<string, { companyId: string; userId: string; expiresAt: number }>();

export function isGoogleDriveConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REDIRECT_URI
  );
}

export function rememberDriveOAuthState(state: string, companyId: string, userId: string) {
  oauthStates.set(state, {
    companyId,
    userId,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });
}

function consumeDriveOAuthState(state: string) {
  const remembered = oauthStates.get(state);
  oauthStates.delete(state);
  if (!remembered || remembered.expiresAt < Date.now()) return null;
  return remembered;
}

export async function startGoogleDriveOAuth(ctx: AuthContext) {
  assertDirector(ctx);
  const state = crypto.randomBytes(16).toString("hex");
  rememberDriveOAuthState(state, ctx.companyId, ctx.userId);
  return {
    configured: isGoogleDriveConfigured(),
    authUrl: isGoogleDriveConfigured() ? buildGoogleOAuthUrl(state) : null,
    state,
  };
}

async function persistDriveTokens(
  companyId: string,
  userId: string | null,
  accountEmail: string,
  tokens: GoogleDriveTokenPayload
) {
  await prisma.integrationConnection.upsert({
    where: {
      companyId_provider: { companyId, provider: IntegrationProvider.GOOGLE_DRIVE },
    },
    update: {
      accountEmail,
      status: IntegrationStatus.CONNECTED,
      connectedByUserId: userId,
      connectedAt: new Date(),
      tokenSecretRef: encryptSensitive(JSON.stringify(tokens)),
    },
    create: {
      companyId,
      provider: IntegrationProvider.GOOGLE_DRIVE,
      accountEmail,
      status: IntegrationStatus.CONNECTED,
      connectedByUserId: userId,
      connectedAt: new Date(),
      tokenSecretRef: encryptSensitive(JSON.stringify(tokens)),
    },
  });
}

export async function readDriveTokens(
  companyId: string
): Promise<GoogleDriveTokenPayload | null> {
  const conn = await prisma.integrationConnection.findUnique({
    where: {
      companyId_provider: { companyId, provider: IntegrationProvider.GOOGLE_DRIVE },
    },
  });
  if (!conn || conn.status !== "CONNECTED" || !conn.tokenSecretRef) return null;
  try {
    return JSON.parse(decryptSensitive(conn.tokenSecretRef)) as GoogleDriveTokenPayload;
  } catch {
    return null;
  }
}

async function refreshDriveAccessToken(
  companyId: string,
  tokens: GoogleDriveTokenPayload
): Promise<string> {
  if (!tokens.refreshToken || !isGoogleDriveConfigured()) return tokens.accessToken;
  const body = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    refresh_token: tokens.refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) return tokens.accessToken;
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return tokens.accessToken;
  const next: GoogleDriveTokenPayload = {
    ...tokens,
    accessToken: data.access_token,
    expiresAt: data.expires_in
      ? new Date(Date.now() + data.expires_in * 1000).toISOString()
      : tokens.expiresAt,
  };
  const conn = await prisma.integrationConnection.findUnique({
    where: {
      companyId_provider: { companyId, provider: IntegrationProvider.GOOGLE_DRIVE },
    },
  });
  await persistDriveTokens(
    companyId,
    conn?.connectedByUserId ?? null,
    conn?.accountEmail ?? "drive-user",
    next
  );
  return next.accessToken;
}

export async function getLiveDriveAccessToken(companyId: string): Promise<string | null> {
  const tokens = await readDriveTokens(companyId);
  if (!tokens?.accessToken) return null;
  const expiresAt = tokens.expiresAt ? Date.parse(tokens.expiresAt) : NaN;
  if (Number.isFinite(expiresAt) && expiresAt - Date.now() < 60_000) {
    return refreshDriveAccessToken(companyId, tokens);
  }
  return tokens.accessToken;
}

export async function completeGoogleDriveOAuth(input: {
  code: string;
  state: string;
  companyId?: string;
  userId?: string;
}) {
  const remembered = consumeDriveOAuthState(input.state);
  const companyId = remembered?.companyId ?? input.companyId;
  const userId = remembered?.userId ?? input.userId ?? null;
  if (!companyId) {
    throw new BusinessRuleError("Google Drive OAuth state is invalid or expired");
  }
  if (!isGoogleDriveConfigured()) {
    throw new BusinessRuleError("Google Drive OAuth is not configured");
  }

  const body = new URLSearchParams({
    code: input.code,
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    redirect_uri: process.env.GOOGLE_REDIRECT_URI ?? "",
    grant_type: "authorization_code",
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new BusinessRuleError(`Google Drive token exchange failed (${res.status})`);
  }
  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!data.access_token) {
    throw new BusinessRuleError("Google Drive token exchange returned no access token");
  }

  const profileRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${data.access_token}` },
  });
  const profile = profileRes.ok
    ? ((await profileRes.json()) as { email?: string })
    : { email: "drive-user" };

  await persistDriveTokens(companyId, userId, profile.email ?? "drive-user", {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_in
      ? new Date(Date.now() + data.expires_in * 1000).toISOString()
      : undefined,
    scope: data.scope,
  });

  return { connected: true };
}

export async function getGoogleDriveConnectionStatus(companyId: string) {
  const conn = await prisma.integrationConnection.findUnique({
    where: {
      companyId_provider: { companyId, provider: IntegrationProvider.GOOGLE_DRIVE },
    },
  });
  const tokens = conn?.status === "CONNECTED" ? await readDriveTokens(companyId) : null;
  return {
    configured: isGoogleDriveConfigured(),
    connected: Boolean(tokens?.accessToken),
    accountEmail: conn?.accountEmail ?? null,
  };
}

export async function runGoogleDrivePoc(companyId: string) {
  const accessToken = await getLiveDriveAccessToken(companyId);
  if (!accessToken) {
    throw new BusinessRuleError(
      "Google Drive is not connected. Connect the client Drive account before running the proof of concept."
    );
  }
  const provider = new GoogleDriveStorageProvider({
    accessToken,
    sharedDriveId: process.env.GOOGLE_DRIVE_SHARED_DRIVE_ID || undefined,
    rootFolderId: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || undefined,
  });
  const folder = await provider.createFolder({ name: "Premier Properties POC" });
  const buffer = Buffer.from(
    `Premier Properties Drive POC\nCreated ${new Date().toISOString()}\n`,
    "utf8"
  );
  const stored = await provider.upload({
    fileName: "drive-poc.txt",
    mimeType: "text/plain",
    buffer,
    folderId: folder.providerFolderId,
  });
  const openUrl = stored.webViewUrl || (await provider.createAccessLink(stored.providerFileId));
  return {
    folderId: folder.providerFolderId,
    folderUrl: folder.webViewUrl ?? null,
    fileId: stored.providerFileId,
    openUrl,
  };
}
