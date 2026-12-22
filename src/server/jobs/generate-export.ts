import crypto from "node:crypto";
import * as XLSX from "xlsx";
import {
  DocumentCategory,
  DocumentOwnerType,
  DocumentVisibility,
  InvoiceStatus,
  JobStatus,
  JobType,
  NotificationCategory,
  NotificationSeverity,
  StorageProvider,
} from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { getStorageProvider } from "@/server/integrations/storage/provider-factory";
import { toNumber } from "@/server/modules/common/mappers";

type ExportPayload = {
  reportType: string;
  format: "CSV" | "XLSX" | "PDF";
  branchId?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
};

type ReportRow = Record<string, string | number>;

function escapePdf(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function toCsv(rows: ReportRow[]): string {
  if (rows.length === 0) return "message\nNo rows matched this export";
  const headers = Object.keys(rows[0]);
  const escape = (value: string | number) => {
    const text = String(value ?? "");
    if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
  };
  return [headers.join(","), ...rows.map((row) => headers.map((h) => escape(row[h] ?? "")).join(","))].join(
    "\n"
  );
}

function toXlsx(rows: ReportRow[]): Buffer {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ message: "No rows matched this export" }]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Export");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function toPdf(title: string, rows: ReportRow[]): Buffer {
  const lines = [title, `Generated: ${new Date().toISOString()}`, `Rows: ${rows.length}`];
  for (const row of rows.slice(0, 40)) {
    lines.push(
      Object.entries(row)
        .map(([key, value]) => `${key}: ${value}`)
        .join(" | ")
    );
  }
  const contentLines = ["BT", "/F1 12 Tf", "40 800 Td", `(${escapePdf(lines[0])}) Tj`];
  for (const line of lines.slice(1)) {
    contentLines.push("0 -16 Td", "/F1 9 Tf", `(${escapePdf(line.slice(0, 110))}) Tj`);
  }
  contentLines.push("ET");
  const stream = contentLines.join("\n");
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
  ];
  let offset = 9;
  const offsets = [0];
  const body = objects
    .map((obj) => {
      offsets.push(offset);
      const chunk = `${obj}\n`;
      offset += Buffer.byteLength(chunk);
      return chunk;
    })
    .join("");
  const xrefStart = offset;
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.slice(1).map((n) => `${String(n).padStart(10, "0")} 00000 n `),
    "trailer << /Size 6 /Root 1 0 R >>",
    "startxref",
    String(xrefStart),
    "%%EOF",
  ].join("\n");
  return Buffer.from(`%PDF-1.4\n${body}${xref}`);
}

async function loadReportRows(
  companyId: string,
  payload: ExportPayload
): Promise<ReportRow[]> {
  const branchFilter =
    payload.branchId && payload.branchId !== "all" ? { branchId: payload.branchId } : {};

  if (payload.reportType === "portfolio_occupancy") {
    const properties = await prisma.property.findMany({
      where: { companyId, deletedAt: null, ...branchFilter },
      include: { branch: true },
      orderBy: { title: "asc" },
    });
    return properties.map((row) => ({
      code: row.code,
      title: row.title,
      branch: row.branch.name,
      occupancy: row.occupancyStatus,
      classification: row.classification,
      postcode: row.postcode,
    }));
  }

  if (payload.reportType === "rent_arrears") {
    const invoices = await prisma.invoice.findMany({
      where: {
        companyId,
        ...branchFilter,
        status: { in: [InvoiceStatus.OVERDUE, InvoiceStatus.PENDING, InvoiceStatus.PARTIAL] },
      },
      orderBy: { dueDate: "asc" },
    });
    return invoices.map((row) => ({
      invoiceNumber: row.invoiceNumber,
      payerName: row.payerName,
      dueDate: row.dueDate.toISOString().slice(0, 10),
      total: toNumber(row.total),
      amountPaid: toNumber(row.amountPaid),
      outstanding: Math.max(0, toNumber(row.total) - toNumber(row.amountPaid)),
      status: row.status,
    }));
  }

  if (payload.reportType === "landlord_pnl") {
    const payouts = await prisma.landlordPayout.findMany({
      where: { companyId, ...branchFilter },
      include: { landlord: true },
      orderBy: { createdAt: "desc" },
    });
    return payouts.map((row) => ({
      landlord: row.landlord.name,
      period: row.period,
      grossAmount: toNumber(row.grossAmount),
      fees: toNumber(row.managementFee),
      netAmount: toNumber(row.netAmount),
      status: row.status,
    }));
  }

  if (payload.reportType === "compliance_audit") {
    const records = await prisma.complianceRecord.findMany({
      where: { companyId, ...branchFilter },
      include: { property: true },
      orderBy: { expiresAt: "asc" },
    });
    return records.map((row) => ({
      property: row.property.title,
      certificateType: row.certificateType,
      certificateNumber: row.certificateNumber,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString().slice(0, 10) : "",
      status: row.status,
    }));
  }

  if (payload.reportType === "maintenance_spend") {
    const jobs = await prisma.maintenanceJob.findMany({
      where: { companyId, deletedAt: null, ...branchFilter },
      include: { property: true },
      orderBy: { createdAt: "desc" },
    });
    return jobs.map((row) => ({
      jobNumber: row.jobNumber,
      title: row.title,
      property: row.property?.title ?? "",
      status: row.status,
      estimatedCost: toNumber(row.estimatedCost),
      finalInvoiceAmount: row.finalInvoiceAmount ? toNumber(row.finalInvoiceAmount) : 0,
    }));
  }

  const inspections = await prisma.inspection.findMany({
    where: { companyId, ...branchFilter },
    include: { property: true },
    orderBy: { scheduledAt: "desc" },
  });
  return inspections.map((row) => ({
    reference: row.reference,
    property: row.property.title,
    inspector: row.inspectorName,
    scheduledAt: row.scheduledAt.toISOString().slice(0, 10),
    status: row.status,
    findingsCount: row.findingsCount,
  }));
}

export async function processExportJob(jobId: string) {
  const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job) throw new Error("Export job not found");
  if (job.status === JobStatus.COMPLETED) return job.resultJson;

  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: { status: JobStatus.RUNNING, attempts: { increment: 1 } },
  });

  try {
    const payload = job.payloadJson as ExportPayload;
    if (!job.companyId) throw new Error("Export job is missing companyId");
    const rows = await loadReportRows(job.companyId, payload);
    const format = payload.format ?? "CSV";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const baseName = `${payload.reportType}-${stamp}`;

    let buffer: Buffer;
    let mimeType: string;
    let fileName: string;
    let fileType: string;
    if (format === "XLSX") {
      buffer = toXlsx(rows);
      mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      fileName = `${baseName}.xlsx`;
      fileType = "xlsx";
    } else if (format === "PDF") {
      buffer = toPdf(`Premier Properties ${payload.reportType} export`, rows);
      mimeType = "application/pdf";
      fileName = `${baseName}.pdf`;
      fileType = "pdf";
    } else {
      buffer = Buffer.from(toCsv(rows), "utf8");
      mimeType = "text/csv";
      fileName = `${baseName}.csv`;
      fileType = "csv";
    }

    const provider = await getStorageProvider(job.companyId);
    const folder = await provider.createFolder({ name: "Reports/Exports" });
    const stored = await provider.upload({
      fileName,
      mimeType,
      buffer,
      folderId: folder.providerFolderId,
    });

    const branchId =
      payload.branchId && payload.branchId !== "all"
        ? payload.branchId
        : (
            await prisma.branch.findFirst({
              where: { companyId: job.companyId },
              select: { id: true },
            })
          )?.id;
    if (!branchId) throw new Error("No branch available to store export document");

    const document = await prisma.document.create({
      data: {
        companyId: job.companyId,
        branchId,
        provider: provider.providerName as StorageProvider,
        providerFileId: stored.providerFileId,
        providerFolderId: stored.providerFolderId ?? folder.providerFolderId,
        name: fileName,
        mimeType,
        fileType,
        sizeBytes: stored.sizeBytes,
        fileSizeLabel: `${Math.max(1, Math.round(stored.sizeBytes / 1024))} KB`,
        checksum: stored.checksum || crypto.createHash("sha256").update(buffer).digest("hex"),
        webViewUrl: stored.webViewUrl ?? null,
        ownerType: DocumentOwnerType.SYSTEM_TEMPLATE,
        ownerId: job.createdByUserId,
        category: DocumentCategory.TEMPLATE,
        isConfidential: false,
        visibility: DocumentVisibility.STANDARD,
        uploadedByUserId: job.createdByUserId,
        uploadedByName: "Export Job",
        entityReference: `Reports/Exports/${fileName}`,
      },
    });

    if (job.createdByUserId) {
      await prisma.notification.create({
        data: {
          companyId: job.companyId,
          userId: job.createdByUserId,
          title: "Report export ready",
          message: `${fileName} is ready in Reports/Exports.`,
          category: NotificationCategory.SYSTEM,
          severity: NotificationSeverity.SUCCESS,
          href: `/api/v1/exports/${job.id}/download`,
          relatedEntityType: "BackgroundJob",
          relatedEntityId: job.id,
        },
      });
    }

    const result = {
      documentId: document.id,
      providerFileId: stored.providerFileId,
      folderPath: "Reports/Exports",
      provider: provider.providerName,
      fileName,
      rowCount: rows.length,
      downloadUrl: `/api/v1/exports/${job.id}/download`,
    };

    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.COMPLETED,
        completedAt: new Date(),
        resultJson: result,
      },
    });
    return result;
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

export async function processQueuedExportJobs(limit = 10) {
  const jobs = await prisma.backgroundJob.findMany({
    where: {
      jobType: { in: [JobType.EXPORT_CSV, JobType.EXPORT_XLSX, JobType.EXPORT_PDF] },
      status: JobStatus.QUEUED,
    },
    orderBy: { runAt: "asc" },
    take: limit,
  });
  const results = [];
  for (const job of jobs) {
    results.push(await processExportJob(job.id));
  }
  return { processed: results.length, results };
}
