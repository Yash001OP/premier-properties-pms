import crypto from "node:crypto";
import { IntegrationProvider, IntegrationStatus } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import { assertDirector } from "@/server/authorization/policy";
import { BusinessRuleError } from "@/server/http/errors";
import { decryptSensitive, encryptSensitive } from "@/server/utils/crypto";

export interface AdobeTokenPayload {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  apiAccessPoint?: string;
  webAccessPoint?: string;
  sandbox?: boolean;
}

const oauthStates = new Map<string, { companyId: string; userId: string; expiresAt: number }>();

export const ADOBE_OAUTH_STATE_COOKIE = "pp_adobe_oauth_state";

export function isAdobeSandboxAllowed(): boolean {
  return (process.env.NEXT_PUBLIC_USE_MOCK_DATA ?? "true") !== "false";
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function readAdobeEnv(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? trimTrailingSlash(value) : null;
}

function requireAdobeEnv(name: string): string {
  const value = readAdobeEnv(name);
  if (!value) {
    throw new BusinessRuleError(`${name} is not configured`);
  }
  return value;
}

export function getAdobeWebAccessPoint(stored?: string | null): string {
  if (stored?.trim()) return trimTrailingSlash(stored.trim());
  return requireAdobeEnv("ADOBE_WEB_ACCESS_POINT");
}

export function getAdobeApiAccessPoint(stored?: string | null): string {
  if (stored?.trim()) return trimTrailingSlash(stored.trim());
  const accessPoint = readAdobeEnv("ADOBE_API_ACCESS_POINT");
  if (accessPoint) return accessPoint;
  const apiBase = readAdobeEnv("ADOBE_API_BASE_URL");
  if (apiBase) return apiBase.replace(/\/api\/rest\/v6$/i, "");
  throw new BusinessRuleError(
    "ADOBE_API_ACCESS_POINT or ADOBE_API_BASE_URL is not configured"
  );
}

export function getAdobeRestApiBase(storedApiAccessPoint?: string | null): string {
  const apiBase = readAdobeEnv("ADOBE_API_BASE_URL");
  if (apiBase && !storedApiAccessPoint) return apiBase;
  return `${getAdobeApiAccessPoint(storedApiAccessPoint)}/api/rest/v6`;
}

export function isAdobeConfigured(): boolean {
  return Boolean(
    process.env.ADOBE_CLIENT_ID &&
      process.env.ADOBE_CLIENT_SECRET &&
      process.env.ADOBE_REDIRECT_URI &&
      process.env.ADOBE_WEB_ACCESS_POINT &&
      (process.env.ADOBE_API_BASE_URL || process.env.ADOBE_API_ACCESS_POINT)
  );
}

export function buildAdobeOAuthUrl(state: string): string {
  const clientId = process.env.ADOBE_CLIENT_ID ?? "";
  const redirectUri = process.env.ADOBE_REDIRECT_URI ?? "";
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "user_login:self agreement_write:account agreement_read:account",
    state,
  });
  return `${getAdobeWebAccessPoint()}/public/oauth/v2?${params.toString()}`;
}

export function rememberAdobeOAuthState(
  state: string,
  companyId: string,
  userId: string
): void {
  oauthStates.set(state, {
    companyId,
    userId,
    expiresAt: Date.now() + 10 * 60_000,
  });
}

export function consumeAdobeOAuthState(state: string): {
  companyId: string;
  userId: string;
} | null {
  const entry = oauthStates.get(state);
  oauthStates.delete(state);
  if (!entry || entry.expiresAt < Date.now()) return null;
  return { companyId: entry.companyId, userId: entry.userId };
}

async function persistAdobeTokens(
  companyId: string,
  userId: string | null,
  accountEmail: string,
  tokens: AdobeTokenPayload
): Promise<void> {
  await prisma.integrationConnection.upsert({
    where: {
      companyId_provider: {
        companyId,
        provider: IntegrationProvider.ADOBE_SIGN,
      },
    },
    create: {
      companyId,
      provider: IntegrationProvider.ADOBE_SIGN,
      accountEmail,
      status: IntegrationStatus.CONNECTED,
      connectedByUserId: userId,
      connectedAt: new Date(),
      tokenSecretRef: encryptSensitive(JSON.stringify(tokens)),
      metadataJson: { sandbox: Boolean(tokens.sandbox) },
    },
    update: {
      accountEmail,
      status: IntegrationStatus.CONNECTED,
      connectedByUserId: userId,
      connectedAt: new Date(),
      tokenSecretRef: encryptSensitive(JSON.stringify(tokens)),
      metadataJson: { sandbox: Boolean(tokens.sandbox) },
    },
  });
}

export async function startAdobeOAuth(ctx: AuthContext): Promise<{
  configured: boolean;
  authUrl: string | null;
  state: string;
  sandbox: boolean;
}> {
  assertDirector(ctx);
  const state = crypto.randomBytes(16).toString("hex");
  rememberAdobeOAuthState(state, ctx.companyId, ctx.userId);
  if (!isAdobeConfigured()) {
    return {
      configured: false,
      authUrl: null,
      state,
      sandbox: isAdobeSandboxAllowed(),
    };
  }
  return {
    configured: true,
    authUrl: buildAdobeOAuthUrl(state),
    state,
    sandbox: false,
  };
}

export async function connectAdobeSandbox(ctx: AuthContext): Promise<{
  connected: true;
  sandbox: true;
}> {
  assertDirector(ctx);
  if (!isAdobeSandboxAllowed()) {
    throw new BusinessRuleError(
      "Adobe Sign sandbox is disabled. Add ADOBE_CLIENT_ID and ADOBE_CLIENT_SECRET, then connect the live Adobe account."
    );
  }
  await persistAdobeTokens(ctx.companyId, ctx.userId, ctx.email ?? "sandbox@local", {
    accessToken: `sandbox-${crypto.randomUUID()}`,
    sandbox: true,
  });
  return { connected: true, sandbox: true };
}

export async function completeAdobeOAuth(input: {
  code: string;
  state: string;
  companyId?: string;
  userId?: string;
}): Promise<{ connected: true; sandbox: false }> {
  const remembered = consumeAdobeOAuthState(input.state);
  const companyId = remembered?.companyId ?? input.companyId;
  const userId = remembered?.userId ?? input.userId ?? null;
  if (!companyId) {
    throw new BusinessRuleError("Adobe Sign OAuth state is invalid or expired");
  }
  if (remembered && input.companyId && remembered.companyId !== input.companyId) {
    throw new BusinessRuleError("Adobe Sign OAuth state does not match the signed-in company");
  }
  if (!isAdobeConfigured()) {
    throw new BusinessRuleError("Adobe Sign OAuth is not configured");
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: process.env.ADOBE_CLIENT_ID ?? "",
    client_secret: process.env.ADOBE_CLIENT_SECRET ?? "",
    redirect_uri: process.env.ADOBE_REDIRECT_URI ?? "",
    code: input.code,
  });

  const res = await fetch(`${getAdobeApiAccessPoint()}/oauth/v2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new BusinessRuleError(`Adobe Sign token exchange failed (${res.status})`);
  }
  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    api_access_point?: string;
    web_access_point?: string;
  };
  if (!data.access_token) {
    throw new BusinessRuleError("Adobe Sign token exchange returned no access token");
  }

  const apiAccessPoint = data.api_access_point
    ? trimTrailingSlash(data.api_access_point)
    : getAdobeApiAccessPoint();
  const webAccessPoint = data.web_access_point
    ? trimTrailingSlash(data.web_access_point)
    : getAdobeWebAccessPoint();
  const accountEmail = await fetchAdobeAccountEmail(data.access_token, apiAccessPoint);

  await persistAdobeTokens(companyId, userId, accountEmail, {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_in
      ? new Date(Date.now() + data.expires_in * 1000).toISOString()
      : undefined,
    apiAccessPoint,
    webAccessPoint,
  });

  return { connected: true, sandbox: false };
}

export async function readAdobeTokens(
  companyId: string
): Promise<AdobeTokenPayload | null> {
  const conn = await prisma.integrationConnection.findUnique({
    where: {
      companyId_provider: {
        companyId,
        provider: IntegrationProvider.ADOBE_SIGN,
      },
    },
  });
  if (!conn || conn.status !== "CONNECTED" || !conn.tokenSecretRef) return null;
  try {
    return JSON.parse(decryptSensitive(conn.tokenSecretRef)) as AdobeTokenPayload;
  } catch {
    return null;
  }
}

export async function getLiveAdobeAccessToken(
  companyId: string
): Promise<string | null> {
  const tokens = await readAdobeTokens(companyId);
  if (!tokens?.accessToken || tokens.sandbox) return null;

  const expiresAt = tokens.expiresAt ? Date.parse(tokens.expiresAt) : NaN;
  const needsRefresh =
    Boolean(tokens.refreshToken) &&
    Number.isFinite(expiresAt) &&
    expiresAt - Date.now() < 60_000;

  if (!needsRefresh) return tokens.accessToken;
  if (!isAdobeConfigured() || !tokens.refreshToken) return tokens.accessToken;

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: process.env.ADOBE_CLIENT_ID ?? "",
    client_secret: process.env.ADOBE_CLIENT_SECRET ?? "",
    refresh_token: tokens.refreshToken,
  });
  const res = await fetch(
    `${getAdobeApiAccessPoint(tokens.apiAccessPoint)}/oauth/v2/refresh`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    }
  );
  if (!res.ok) return tokens.accessToken;
  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) return tokens.accessToken;

  const conn = await prisma.integrationConnection.findUnique({
    where: {
      companyId_provider: {
        companyId,
        provider: IntegrationProvider.ADOBE_SIGN,
      },
    },
  });
  if (conn) {
    await persistAdobeTokens(
      companyId,
      conn.connectedByUserId,
      conn.accountEmail,
      {
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? tokens.refreshToken,
        expiresAt: data.expires_in
          ? new Date(Date.now() + data.expires_in * 1000).toISOString()
          : tokens.expiresAt,
        apiAccessPoint: tokens.apiAccessPoint,
        webAccessPoint: tokens.webAccessPoint,
      }
    );
  }
  return data.access_token;
}

async function fetchAdobeAccountEmail(
  accessToken: string,
  apiAccessPoint: string
): Promise<string> {
  try {
    const res = await fetch(`${getAdobeRestApiBase(apiAccessPoint)}/users/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return "adobe-connected";
    const data = (await res.json()) as { email?: string };
    return data.email?.trim() || "adobe-connected";
  } catch {
    return "adobe-connected";
  }
}

export async function getAdobeConnectionStatus(companyId: string): Promise<{
  configured: boolean;
  connected: boolean;
  sandbox: boolean;
  accountEmail: string | null;
}> {
  const conn = await prisma.integrationConnection.findUnique({
    where: {
      companyId_provider: {
        companyId,
        provider: IntegrationProvider.ADOBE_SIGN,
      },
    },
  });
  const tokens = conn?.status === "CONNECTED" ? await readAdobeTokens(companyId) : null;
  const sandbox = Boolean(tokens?.sandbox);
  return {
    configured: isAdobeConfigured(),
    connected: Boolean(tokens?.accessToken) && !sandbox,
    sandbox,
    accountEmail: conn?.accountEmail ?? null,
  };
}

export async function getAdobeAgreementDetails(
  accessToken: string,
  agreementId: string,
  apiAccessPoint?: string | null
): Promise<{ id: string; status: string; name?: string }> {
  const res = await fetch(
    `${getAdobeRestApiBase(apiAccessPoint)}/agreements/${encodeURIComponent(agreementId)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw new BusinessRuleError(`Adobe Sign agreement lookup failed (${res.status})`);
  }
  const data = (await res.json()) as { id?: string; status?: string; name?: string };
  if (!data.id || !data.status) {
    throw new BusinessRuleError("Adobe Sign agreement lookup returned an incomplete payload");
  }
  return { id: data.id, status: data.status, name: data.name };
}

export async function getAdobeCombinedDocument(
  accessToken: string,
  agreementId: string,
  apiAccessPoint?: string | null
): Promise<Buffer> {
  const res = await fetch(
    `${getAdobeRestApiBase(apiAccessPoint)}/agreements/${encodeURIComponent(
      agreementId
    )}/combinedDocument`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw new BusinessRuleError(`Adobe Sign combined document download failed (${res.status})`);
  }
  return Buffer.from(await res.arrayBuffer());
}

export async function getAdobeSigningUrl(
  accessToken: string,
  agreementId: string,
  apiAccessPoint?: string | null
): Promise<string | null> {
  const apiBase = getAdobeRestApiBase(apiAccessPoint);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = await fetch(
      `${apiBase}/agreements/${encodeURIComponent(agreementId)}/signingUrls`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (res.ok) {
      const data = (await res.json()) as {
        signingUrlSetInfos?: Array<{
          signingUrls?: Array<{ esignUrl?: string }>;
        }>;
      };
      const url = data.signingUrlSetInfos
        ?.flatMap((set) => set.signingUrls ?? [])
        .map((row) => row.esignUrl)
        .find((value): value is string => Boolean(value));
      if (url) return url;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return null;
}

export function buildLeaseAgreementPdf(lines: string[]): Buffer {
  const safeLines = lines.map((line) => line.replace(/[()\\]/g, " ").slice(0, 90));
  const commands = ["BT /F1 12 Tf 50 780 Td"];
  safeLines.forEach((line, index) => {
    if (index === 0) commands.push(`(${line}) Tj`);
    else commands.push(`0 -18 Td (${line}) Tj`);
  });
  commands.push("ET");
  const stream = commands.join("\n");
  const objects = [
    "1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj",
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj",
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj",
    `4 0 obj<< /Length ${Buffer.byteLength(stream, "utf8")} >>stream\n${stream}\nendstream endobj`,
    "5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${obj}\n`;
  }
  const xrefStart = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, "utf8");
}

export function buildMinimalLeasePdf(title: string): Buffer {
  return buildLeaseAgreementPdf([title]);
}

export async function uploadAdobeTransientDocument(
  accessToken: string,
  fileName: string,
  buffer: Buffer,
  apiAccessPoint?: string | null
): Promise<string> {
  const apiBase = getAdobeRestApiBase(apiAccessPoint);
  const form = new FormData();
  form.append("File", new Blob([new Uint8Array(buffer)], { type: "application/pdf" }), fileName);
  const res = await fetch(`${apiBase}/transientDocuments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "File-Name": fileName,
    },
    body: form,
  });
  if (!res.ok) {
    throw new BusinessRuleError(`Adobe Sign transient upload failed (${res.status})`);
  }
  const data = (await res.json()) as { transientDocumentId?: string };
  if (!data.transientDocumentId) {
    throw new BusinessRuleError("Adobe Sign transient upload returned no document id");
  }
  return data.transientDocumentId;
}
