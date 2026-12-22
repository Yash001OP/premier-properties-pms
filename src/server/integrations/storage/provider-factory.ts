import { IntegrationProvider } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { decryptSensitive } from "@/server/utils/crypto";
import { GoogleDriveStorageProvider } from "./google-drive.provider";
import {
  DigitalOceanSpacesProvider,
  GoogleCloudStorageProvider,
  LocalDevStorageProvider,
} from "./object-storage.provider";
import type { DocumentStorageProvider } from "./types";

export async function getStorageProvider(
  companyId: string
): Promise<DocumentStorageProvider> {
  const driveConn = await prisma.integrationConnection.findUnique({
    where: {
      companyId_provider: {
        companyId,
        provider: IntegrationProvider.GOOGLE_DRIVE,
      },
    },
  });

  if (driveConn?.status === "CONNECTED" && driveConn.tokenSecretRef) {
    try {
      const { getLiveDriveAccessToken } = await import(
        "@/server/integrations/storage/google-drive-oauth"
      );
      const accessToken = await getLiveDriveAccessToken(companyId);
      if (accessToken) {
        return new GoogleDriveStorageProvider({
          accessToken,
          sharedDriveId: process.env.GOOGLE_DRIVE_SHARED_DRIVE_ID || undefined,
          rootFolderId: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || undefined,
        });
      }
    } catch {
      // Fall through if secret decryption fails in local mode
    }
  }

  if (process.env.GCS_BUCKET) {
    return new GoogleCloudStorageProvider(process.env.GCS_BUCKET);
  }

  if (process.env.SPACES_ENDPOINT && process.env.SPACES_BUCKET) {
    return new DigitalOceanSpacesProvider(
      process.env.SPACES_ENDPOINT,
      process.env.SPACES_BUCKET
    );
  }

  return new LocalDevStorageProvider();
}
