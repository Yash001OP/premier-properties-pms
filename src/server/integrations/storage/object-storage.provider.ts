import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  CreateFolderInput,
  DocumentStorageProvider,
  LinkOptions,
  StoredDocument,
  StoredFolder,
  UploadInput,
} from "./types";


export class LocalDevStorageProvider implements DocumentStorageProvider {
  public readonly providerName = "LOCAL_DEV" as const;
  private readonly baseDir = path.join(process.cwd(), ".local-storage");

  async createFolder(input: CreateFolderInput): Promise<StoredFolder> {
    const folderId = `local-folder-${crypto.randomUUID()}`;
    await fs.mkdir(path.join(this.baseDir, folderId), { recursive: true });
    return { providerFolderId: folderId, name: input.name };
  }

  async upload(input: UploadInput): Promise<StoredDocument> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const fileId = `local-${crypto.randomUUID()}-${input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    await fs.writeFile(path.join(this.baseDir, fileId), input.buffer);
    const checksum = crypto.createHash("sha256").update(input.buffer).digest("hex");
    return {
      providerFileId: fileId,
      providerFolderId: input.folderId,
      name: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.buffer.length,
      checksum,
      webViewUrl: `/api/v1/files/${encodeURIComponent(fileId)}/download`,
    };
  }

  async getMetadata(providerFileId: string): Promise<StoredDocument> {
    const stat = await fs.stat(path.join(this.baseDir, providerFileId));
    return {
      providerFileId,
      name: providerFileId,
      mimeType: "application/octet-stream",
      sizeBytes: stat.size,
      checksum: "",
      webViewUrl: `/api/v1/files/${encodeURIComponent(providerFileId)}/download`,
    };
  }

  async createAccessLink(providerFileId: string, _options?: LinkOptions): Promise<string> {
    return `/api/v1/documents/${encodeURIComponent(providerFileId)}/open`;
  }

  async download(providerFileId: string): Promise<Buffer> {
    return fs.readFile(path.join(this.baseDir, providerFileId));
  }

  async delete(providerFileId: string): Promise<void> {
    await fs.rm(path.join(this.baseDir, providerFileId), { force: true });
  }
}


export class GoogleCloudStorageProvider implements DocumentStorageProvider {
  public readonly providerName = "GCS" as const;

  constructor(private readonly bucket: string) {}

  async createFolder(input: CreateFolderInput): Promise<StoredFolder> {
    return { providerFolderId: `${this.bucket}/${input.name}/`, name: input.name };
  }

  async upload(input: UploadInput): Promise<StoredDocument> {
    const objectKey = `${input.folderId ?? "uploads"}/${Date.now()}-${input.fileName}`;
    const checksum = crypto.createHash("sha256").update(input.buffer).digest("hex");
    return {
      providerFileId: objectKey,
      providerFolderId: input.folderId,
      name: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.buffer.length,
      checksum,
      webViewUrl: `https://storage.googleapis.com/${this.bucket}/${objectKey}`,
    };
  }

  async getMetadata(providerFileId: string): Promise<StoredDocument> {
    return {
      providerFileId,
      name: path.basename(providerFileId),
      mimeType: "application/octet-stream",
      sizeBytes: 0,
      checksum: "",
      webViewUrl: `https://storage.googleapis.com/${this.bucket}/${providerFileId}`,
    };
  }

  async createAccessLink(providerFileId: string): Promise<string> {
    return `https://storage.googleapis.com/${this.bucket}/${providerFileId}`;
  }

  async download(_providerFileId: string): Promise<Buffer> {
    throw new Error("Configure GCS IAM service-account credentials for direct streaming.");
  }

  async delete(_providerFileId: string): Promise<void> {
    return;
  }
}


export class DigitalOceanSpacesProvider implements DocumentStorageProvider {
  public readonly providerName = "DO_SPACES" as const;

  constructor(
    private readonly endpoint: string,
    private readonly bucket: string
  ) {}

  async createFolder(input: CreateFolderInput): Promise<StoredFolder> {
    return { providerFolderId: `${input.name}/`, name: input.name };
  }

  async upload(input: UploadInput): Promise<StoredDocument> {
    const objectKey = `${input.folderId ?? "uploads"}/${Date.now()}-${input.fileName}`;
    const checksum = crypto.createHash("sha256").update(input.buffer).digest("hex");
    return {
      providerFileId: objectKey,
      providerFolderId: input.folderId,
      name: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.buffer.length,
      checksum,
      webViewUrl: `${this.endpoint}/${this.bucket}/${objectKey}`,
    };
  }

  async getMetadata(providerFileId: string): Promise<StoredDocument> {
    return {
      providerFileId,
      name: path.basename(providerFileId),
      mimeType: "application/octet-stream",
      sizeBytes: 0,
      checksum: "",
      webViewUrl: `${this.endpoint}/${this.bucket}/${providerFileId}`,
    };
  }

  async createAccessLink(providerFileId: string): Promise<string> {
    return `${this.endpoint}/${this.bucket}/${providerFileId}`;
  }

  async download(_providerFileId: string): Promise<Buffer> {
    throw new Error("Configure SPACES_KEY / SPACES_SECRET for S3-compatible downloads.");
  }

  async delete(_providerFileId: string): Promise<void> {
    return;
  }
}
