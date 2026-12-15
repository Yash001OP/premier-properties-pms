import crypto from "node:crypto";
import {
  DocumentCategory,
  DocumentOwnerType,
  DocumentVisibility,
  JobStatus,
  JobType,
  StorageProvider,
} from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";
import { toNumber } from "@/server/modules/common/mappers";

function buildReceiptPdf(input: {
  paymentReference: string;
  payerName: string;
  amount: number;
  paidAt: Date;
  method: string;
  invoiceNumbers: string[];
}): Buffer {
  const lines = [
    "Premier Properties — Payment Receipt",
    `Reference: ${input.paymentReference}`,
    `Payer: ${input.payerName}`,
    `Amount: GBP ${input.amount.toFixed(2)}`,
    `Paid at: ${input.paidAt.toISOString()}`,
    `Method: ${input.method}`,
    `Invoices: ${input.invoiceNumbers.join(", ") || "n/a"}`,
    "Stored under Finance/Receipts",
  ];

  const contentLines = [
    "BT",
    "/F1 14 Tf",
    "50 780 Td",
    `(${escapePdf(lines[0])}) Tj`,
    "0 -24 Td",
    "/F1 11 Tf",
  ];
  for (let i = 1; i < lines.length; i += 1) {
    contentLines.push(`(${escapePdf(lines[i])}) Tj`);
    contentLines.push("0 -16 Td");
  }
  contentLines.push("ET");
  const stream = contentLines.join("\n");

  const objects: string[] = [];
  objects.push("1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj");
  objects.push("2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj");
  objects.push(
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj"
  );
  objects.push(
    `4 0 obj<< /Length ${Buffer.byteLength(stream, "utf8")} >>stream\n${stream}\nendstream endobj`
  );
  objects.push("5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj");

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${obj}\n`;
  }
  const xrefStart = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, "utf8");
}

function escapePdf(raw: string): string {
  return raw.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

async function ensureFinanceReceiptsFolder(
  companyId: string
): Promise<string | undefined> {
  const provider = await getStorageProvider(companyId);
  if (provider.providerName === "LOCAL_DEV") {
    return "Finance/Receipts";
  }
  const finance = await provider.createFolder({ name: "Finance" });
  const receipts = await provider.createFolder({
    name: "Receipts",
    parentFolderId: finance.providerFolderId,
  });
  return receipts.providerFolderId;
}

export async function processReceiptPdfJob(jobId: string) {
  const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job || job.jobType !== JobType.RECEIPT_PDF) {
    throw new Error("RECEIPT_PDF job not found");
  }

  const payload = job.payloadJson as { paymentId?: string; paymentReference?: string };
  if (!payload.paymentId) {
    throw new Error("RECEIPT_PDF job missing paymentId");
  }

  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: { status: JobStatus.RUNNING, attempts: { increment: 1 } },
  });

  try {
    const payment = await prisma.payment.findUnique({
      where: { id: payload.paymentId },
      include: {
        allocations: { include: { invoice: true } },
      },
    });
    if (!payment) throw new Error("Payment not found for receipt job");

    const pdf = buildReceiptPdf({
      paymentReference: payment.paymentReference,
      payerName: payment.payerName,
      amount: toNumber(payment.amount),
      paidAt: payment.paidAt,
      method: payment.method,
      invoiceNumbers: payment.allocations.map((a) => a.invoice.invoiceNumber),
    });

    const provider = await getStorageProvider(payment.companyId);
    const folderId = await ensureFinanceReceiptsFolder(payment.companyId);
    const fileName = `${payment.paymentReference}-receipt.pdf`;
    const stored = await provider.upload({
      fileName,
      mimeType: "application/pdf",
      buffer: pdf,
      folderId,
    });

    const document = await prisma.document.create({
      data: {
        companyId: payment.companyId,
        branchId: payment.branchId,
        provider: provider.providerName as StorageProvider,
        providerFileId: stored.providerFileId,
        providerFolderId: stored.providerFolderId ?? folderId ?? null,
        name: fileName,
        mimeType: "application/pdf",
        fileType: "pdf",
        sizeBytes: stored.sizeBytes,
        fileSizeLabel: `${Math.max(1, Math.round(stored.sizeBytes / 1024))} KB`,
        checksum: stored.checksum || crypto.createHash("sha256").update(pdf).digest("hex"),
        webViewUrl: stored.webViewUrl ?? null,
        ownerType: DocumentOwnerType.INVOICE,
        ownerId: payment.id,
        category: DocumentCategory.INVOICE,
        isConfidential: false,
        visibility: DocumentVisibility.STANDARD,
        uploadedByUserId: payment.recordedByUserId,
        uploadedByName: "Receipt PDF Job",
        entityReference: payment.paymentReference,
      },
    });

    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.COMPLETED,
        completedAt: new Date(),
        resultJson: {
          documentId: document.id,
          providerFileId: stored.providerFileId,
          folderPath: "Finance/Receipts",
          provider: provider.providerName,
        },
      },
    });

    return {
      jobId: job.id,
      documentId: document.id,
      providerFileId: stored.providerFileId,
      provider: provider.providerName,
    };
  } catch (error) {
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.FAILED,
        completedAt: new Date(),
        lastError: error instanceof Error ? error.message : "Unknown error",
      },
    });
    throw error;
  }
}

export async function processQueuedReceiptJobs(limit = 10) {
  const jobs = await prisma.backgroundJob.findMany({
    where: { jobType: JobType.RECEIPT_PDF, status: JobStatus.QUEUED },
    orderBy: { runAt: "asc" },
    take: limit,
  });

  const results = [];
  for (const job of jobs) {
    results.push(await processReceiptPdfJob(job.id));
  }
  return { processed: results.length, results };
}
