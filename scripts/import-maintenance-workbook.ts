
import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import {
  LandlordSignoffStatus,
  MaintenanceCategory,
  MaintenancePriority,
  MaintenanceStatus,
  OrganisedBy,
  PaymentResponsibility,
  Prisma,
  PrismaClient,
  QuoteStatus,
  ApprovalDecision,
  MaintenanceApprovalType,
  WorkbookImportStatus,
} from "@prisma/client";
import {
  analyseMaintenanceWorkbook,
  hashWorkbookFile,
  isBoardHeaderOrSection,
  isUpdateHeaderRow,
  normalizeEmailList,
  normalizeWhitespace,
  parseDateSafe,
  rowToJson,
  writeDryRunReports,
  writeReconciliationReport,
  type ReconciliationReport,
} from "../src/server/modules/migration/maintenance-workbook";

const prisma = new PrismaClient();
const EXTERNAL_SOURCE = "monday_workbook";

function parseScheduledRange(raw: unknown): { start: Date | null; end: Date | null } {
  const s = normalizeWhitespace(raw);
  if (!s) return { start: null, end: null };
  const parts = s.split(/\s+-\s+/);
  const start = parseDateSafe(parts[0]);
  const end = parts[1] ? parseDateSafe(parts[1]) : start;
  return { start, end };
}

function mapCategory(raw: string): MaintenanceCategory {
  const lower = raw.toLowerCase();
  if (lower.includes("plumb")) return MaintenanceCategory.PLUMBING;
  if (lower.includes("electr")) return MaintenanceCategory.ELECTRICAL;
  if (lower.includes("boiler")) return MaintenanceCategory.BOILER_REPAIRS;
  if (lower.includes("heat")) return MaintenanceCategory.HEATING_GAS;
  if (lower.includes("pest")) return MaintenanceCategory.PEST_CONTROL;
  if (lower.includes("roof")) return MaintenanceCategory.ROOFING;
  if (lower.includes("window")) return MaintenanceCategory.WINDOW_REPAIRS;
  if (lower.includes("block")) return MaintenanceCategory.BLOCKAGE;
  return MaintenanceCategory.GENERAL_REPAIRS;
}

function mapPriority(raw: string): MaintenancePriority {
  const lower = raw.toLowerCase();
  if (lower.includes("critical")) return MaintenancePriority.CRITICAL;
  if (lower.includes("high")) return MaintenancePriority.HIGH;
  if (lower.includes("medium")) return MaintenancePriority.MEDIUM;
  if (lower.includes("low")) return MaintenancePriority.LOW;
  return MaintenancePriority.ROUTINE;
}

function mapSignoff(raw: string): LandlordSignoffStatus {
  const lower = raw.toLowerCase();
  if (lower.includes("approved")) return LandlordSignoffStatus.APPROVED;
  if (lower.includes("awaiting")) return LandlordSignoffStatus.AWAITING_LL;
  if (lower.includes("reject")) return LandlordSignoffStatus.REJECTED;
  return LandlordSignoffStatus.NOT_REQUIRED;
}

function mapOrganisedBy(raw: string): OrganisedBy {
  const lower = raw.toLowerCase();
  if (lower.includes("pp")) return OrganisedBy.PP;
  if (lower.includes("ll")) return OrganisedBy.LL;
  return OrganisedBy.UNASSIGNED;
}

function mapPaymentResponsibility(raw: string): PaymentResponsibility {
  const lower = raw.toLowerCase();
  if (lower.includes("deduct")) return PaymentResponsibility.DEDUCT_FROM_LL;
  if (lower.includes("pp pays")) return PaymentResponsibility.PP_PAYS;
  if (lower.includes("ll pays")) return PaymentResponsibility.LL_PAYS;
  if (lower.includes("team")) return PaymentResponsibility.TEAM_SORTED;
  return PaymentResponsibility.TBC;
}

function mapCompletionStatus(raw: string): MaintenanceStatus {
  const lower = raw.toLowerCase();
  if (lower.includes("completed")) return MaintenanceStatus.COMPLETED;
  if (lower.includes("working")) return MaintenanceStatus.IN_PROGRESS;
  return MaintenanceStatus.OPEN;
}

function bump(map: Record<string, number>, key: string) {
  map[key] = (map[key] ?? 0) + 1;
}

function addressMatches(propertyAddr: string, candidate: string): boolean {
  const needle = propertyAddr.toLowerCase();
  const hay = candidate.toLowerCase();
  if (!needle || !hay) return false;
  return hay.includes(needle) || needle.includes(hay);
}

async function stageWorkbook(filePath: string, companyId: string) {
  const { fileHash, fileSizeBytes } = hashWorkbookFile(filePath);
  const wb = XLSX.readFile(filePath);
  const boardSheet = wb.Sheets["maintenance board"];
  const updatesSheet = wb.Sheets["updates"];
  if (!boardSheet) {
    throw new Error("Worksheet 'maintenance board' not found in workbook");
  }
  if (!updatesSheet) {
    throw new Error("Worksheet 'updates' not found in workbook");
  }

  const boardRows = XLSX.utils.sheet_to_json<unknown[]>(boardSheet, { header: 1, defval: "" });
  const updateRows = XLSX.utils.sheet_to_json<unknown[]>(updatesSheet, { header: 1, defval: "" });

  const run = await prisma.workbookImportRun.upsert({
    where: { fileHash },
    update: {
      companyId,
      sourceFilename: path.basename(filePath),
      fileSizeBytes,
      importedAt: new Date(),
      boardRowCount: boardRows.length,
      updateRowCount: updateRows.length,
      status: WorkbookImportStatus.STAGED,
    },
    create: {
      companyId,
      sourceFilename: path.basename(filePath),
      fileHash,
      fileSizeBytes,
      boardRowCount: boardRows.length,
      updateRowCount: updateRows.length,
      status: WorkbookImportStatus.STAGED,
    },
  });

  const boardRowNumbers: number[] = [];
  for (let idx = 0; idx < boardRows.length; idx += 1) {
    const row = (boardRows[idx] as unknown[]) ?? [];
    if (!row.length || row.every((cell) => normalizeWhitespace(cell) === "")) continue;
    const rowNumber = idx + 1;
    boardRowNumbers.push(rowNumber);
    const name = normalizeWhitespace(row[0]);
    const itemId = normalizeWhitespace(row[19]);
    const contactEmail = normalizeWhitespace(row[5]);
    await prisma.stagingMaintenanceBoardRow.upsert({
      where: { importRunId_rowNumber: { importRunId: run.id, rowNumber } },
      update: {
        isHeader: isBoardHeaderOrSection(name, itemId),
        itemId,
        name,
        reportedRaw: normalizeWhitespace(row[2]),
        propertyAddr: normalizeWhitespace(row[3]),
        landlordName: normalizeWhitespace(row[4]),
        contactEmail,
        contactEmailNorm: normalizeEmailList(contactEmail),
        priorityRaw: normalizeWhitespace(row[7]),
        reportedToLlRaw: normalizeWhitespace(row[8]),
        quoteRaw: normalizeWhitespace(row[9]),
        signoffRaw: normalizeWhitespace(row[10]),
        repairRaw: normalizeWhitespace(row[11]),
        scheduledRaw: normalizeWhitespace(row[13]),
        organisedRaw: normalizeWhitespace(row[14]),
        completionDateRaw: normalizeWhitespace(row[15]),
        paymentRespRaw: normalizeWhitespace(row[16]),
        completionStatusRaw: normalizeWhitespace(row[17]),
        rawJson: rowToJson(row) as Prisma.InputJsonValue,
      },
      create: {
        importRunId: run.id,
        rowNumber,
        isHeader: isBoardHeaderOrSection(name, itemId),
        itemId,
        name,
        reportedRaw: normalizeWhitespace(row[2]),
        propertyAddr: normalizeWhitespace(row[3]),
        landlordName: normalizeWhitespace(row[4]),
        contactEmail,
        contactEmailNorm: normalizeEmailList(contactEmail),
        priorityRaw: normalizeWhitespace(row[7]),
        reportedToLlRaw: normalizeWhitespace(row[8]),
        quoteRaw: normalizeWhitespace(row[9]),
        signoffRaw: normalizeWhitespace(row[10]),
        repairRaw: normalizeWhitespace(row[11]),
        scheduledRaw: normalizeWhitespace(row[13]),
        organisedRaw: normalizeWhitespace(row[14]),
        completionDateRaw: normalizeWhitespace(row[15]),
        paymentRespRaw: normalizeWhitespace(row[16]),
        completionStatusRaw: normalizeWhitespace(row[17]),
        rawJson: rowToJson(row) as Prisma.InputJsonValue,
      },
    });
  }

  const updateRowNumbers: number[] = [];
  for (let idx = 0; idx < updateRows.length; idx += 1) {
    const row = (updateRows[idx] as unknown[]) ?? [];
    if (!row.length || row.every((cell) => normalizeWhitespace(cell) === "")) continue;
    const rowNumber = idx + 1;
    updateRowNumbers.push(rowNumber);
    await prisma.stagingMaintenanceUpdateRow.upsert({
      where: { importRunId_rowNumber: { importRunId: run.id, rowNumber } },
      update: {
        isHeader: isUpdateHeaderRow(row, idx),
        itemId: normalizeWhitespace(row[0]),
        postId: normalizeWhitespace(row[9]),
        parentPostId: normalizeWhitespace(row[10]),
        contentType: normalizeWhitespace(row[3]),
        authorName: normalizeWhitespace(row[4]),
        content: String(row[6] ?? "").trim(),
        likesCount: Number(row[7] ?? 0) || 0,
        rawJson: rowToJson(row) as Prisma.InputJsonValue,
      },
      create: {
        importRunId: run.id,
        rowNumber,
        isHeader: isUpdateHeaderRow(row, idx),
        itemId: normalizeWhitespace(row[0]),
        postId: normalizeWhitespace(row[9]),
        parentPostId: normalizeWhitespace(row[10]),
        contentType: normalizeWhitespace(row[3]),
        authorName: normalizeWhitespace(row[4]),
        content: String(row[6] ?? "").trim(),
        likesCount: Number(row[7] ?? 0) || 0,
        rawJson: rowToJson(row) as Prisma.InputJsonValue,
      },
    });
  }

  if (boardRowNumbers.length > 0) {
    await prisma.stagingMaintenanceBoardRow.deleteMany({
      where: { importRunId: run.id, rowNumber: { notIn: boardRowNumbers } },
    });
  }
  if (updateRowNumbers.length > 0) {
    await prisma.stagingMaintenanceUpdateRow.deleteMany({
      where: { importRunId: run.id, rowNumber: { notIn: updateRowNumbers } },
    });
  }

  return { run, fileHash, boardRows, updateRows };
}

async function promoteStagedRun(runId: string, companyId: string, defaultBranchId: string) {
  const boardRows = await prisma.stagingMaintenanceBoardRow.findMany({
    where: { importRunId: runId },
    orderBy: { rowNumber: "asc" },
  });
  const updateRows = await prisma.stagingMaintenanceUpdateRow.findMany({
    where: { importRunId: runId },
    orderBy: { rowNumber: "asc" },
  });
  const properties = await prisma.property.findMany({
    where: { companyId, deletedAt: null },
    include: { landlord: true, units: { where: { deletedAt: null }, take: 1 } },
  });
  const landlords = await prisma.landlord.findMany({
    where: { companyId, deletedAt: null },
  });

  let skippedHeaders = 0;
  let rejectedJobs = 0;
  let validJobs = 0;
  const importedItemIds = new Set<string>();
  const stagingPriority: Record<string, number> = {};
  const stagingStatus: Record<string, number> = {};
  const stagingSignoff: Record<string, number> = {};
  const stagingPayment: Record<string, number> = {};

  for (const row of boardRows) {
    if (row.isHeader) {
      skippedHeaders += 1;
      continue;
    }
    if (!row.name || !/^\d+$/.test(row.itemId)) {
      rejectedJobs += 1;
      continue;
    }

    const property = properties.find(
      (item) =>
        addressMatches(row.propertyAddr, item.addressLine1) ||
        addressMatches(row.propertyAddr, item.title)
    );
    const landlord =
      property?.landlord ??
      landlords.find((item) => item.name.toLowerCase() === row.landlordName.toLowerCase()) ??
      null;
    const reportedDate = parseDateSafe(row.reportedRaw);
    const completionDate = parseDateSafe(row.completionDateRaw);
    const scheduled = parseScheduledRange(row.scheduledRaw);
    const quoteNumeric = row.quoteRaw && /^\d+(\.\d+)?$/.test(row.quoteRaw) ? Number(row.quoteRaw) : null;
    const signoff = mapSignoff(row.signoffRaw);
    const payment = mapPaymentResponsibility(row.paymentRespRaw);
    const status = mapCompletionStatus(row.completionStatusRaw);
    const priority = mapPriority(row.priorityRaw);

    bump(stagingPriority, priority);
    bump(stagingStatus, status);
    bump(stagingSignoff, signoff);
    bump(stagingPayment, payment);

    const job = await prisma.maintenanceJob.upsert({
      where: {
        externalSource_externalItemId: {
          externalSource: EXTERNAL_SOURCE,
          externalItemId: row.itemId,
        },
      },
      update: {
        title: row.name,
        description: `Property: ${row.propertyAddr}${row.landlordName ? ` | Landlord: ${row.landlordName}` : ""}`,
        propertyId: property?.id ?? null,
        unitId: property?.units[0]?.id ?? null,
        landlordId: landlord?.id ?? property?.landlordId ?? null,
        branchId: property?.branchId ?? defaultBranchId,
        reportedBy: row.landlordName || "Workbook Import",
        reportedContactEmail: row.contactEmailNorm || row.contactEmail || null,
        reportedAt: reportedDate,
        reportedToLandlordRaw: row.reportedToLlRaw || null,
        reportedToLandlord: row.reportedToLlRaw.toLowerCase() === "v",
        quoteAmountRaw: row.quoteRaw || null,
        quoteAmount: quoteNumeric,
        landlordSignoffStatus: signoff,
        category: mapCategory(row.repairRaw),
        priority,
        status,
        completionStatusRaw: row.completionStatusRaw || null,
        scheduledStart: scheduled.start,
        scheduledEnd: scheduled.end,
        organisedBy: mapOrganisedBy(row.organisedRaw),
        completedAt: completionDate,
        paymentResponsibility: payment,
        paymentResponsibilityRaw: row.paymentRespRaw || null,
        estimatedCost: quoteNumeric ?? 0,
      },
      create: {
        companyId,
        branchId: property?.branchId ?? defaultBranchId,
        propertyId: property?.id ?? null,
        unitId: property?.units[0]?.id ?? null,
        landlordId: landlord?.id ?? property?.landlordId ?? null,
        jobNumber: `MON-${row.itemId}`,
        externalSource: EXTERNAL_SOURCE,
        externalItemId: row.itemId,
        title: row.name,
        description: `Property: ${row.propertyAddr}${row.landlordName ? ` | Landlord: ${row.landlordName}` : ""}`,
        reportedBy: row.landlordName || "Workbook Import",
        reportedContactEmail: row.contactEmailNorm || row.contactEmail || null,
        reportedAt: reportedDate,
        reportedToLandlordRaw: row.reportedToLlRaw || null,
        reportedToLandlord: row.reportedToLlRaw.toLowerCase() === "v",
        quoteAmountRaw: row.quoteRaw || null,
        quoteAmount: quoteNumeric,
        landlordSignoffStatus: signoff,
        category: mapCategory(row.repairRaw),
        priority,
        status,
        completionStatusRaw: row.completionStatusRaw || null,
        scheduledStart: scheduled.start,
        scheduledEnd: scheduled.end,
        organisedBy: mapOrganisedBy(row.organisedRaw),
        completedAt: completionDate,
        paymentResponsibility: payment,
        paymentResponsibilityRaw: row.paymentRespRaw || null,
        estimatedCost: quoteNumeric ?? 0,
      },
    });

    if (quoteNumeric != null) {
      const quoteRef = `WB-${row.itemId}`;
      const existingQuote = await prisma.maintenanceQuote.findFirst({
        where: { maintenanceJobId: job.id, quoteReference: quoteRef },
      });
      if (existingQuote) {
        await prisma.maintenanceQuote.update({
          where: { id: existingQuote.id },
          data: {
            amount: quoteNumeric,
            status: signoff === LandlordSignoffStatus.APPROVED ? QuoteStatus.APPROVED : QuoteStatus.PENDING,
          },
        });
      } else {
        await prisma.maintenanceQuote.create({
          data: {
            maintenanceJobId: job.id,
            quoteReference: quoteRef,
            amount: quoteNumeric,
            status: signoff === LandlordSignoffStatus.APPROVED ? QuoteStatus.APPROVED : QuoteStatus.PENDING,
          },
        });
      }
    }

    if (signoff !== LandlordSignoffStatus.NOT_REQUIRED) {
      const decision =
        signoff === LandlordSignoffStatus.APPROVED
          ? ApprovalDecision.APPROVED
          : signoff === LandlordSignoffStatus.REJECTED
            ? ApprovalDecision.REJECTED
            : ApprovalDecision.PENDING;
      const existingApproval = await prisma.maintenanceApproval.findFirst({
        where: { maintenanceJobId: job.id, approvalType: MaintenanceApprovalType.LANDLORD_SIGNOFF },
      });
      if (existingApproval) {
        await prisma.maintenanceApproval.update({
          where: { id: existingApproval.id },
          data: {
            decision,
            decidedAt: decision === ApprovalDecision.PENDING ? null : new Date(),
            decisionBy: row.landlordName || null,
            notes: row.signoffRaw || null,
          },
        });
      } else {
        await prisma.maintenanceApproval.create({
          data: {
            maintenanceJobId: job.id,
            approvalType: MaintenanceApprovalType.LANDLORD_SIGNOFF,
            decision,
            decidedAt: decision === ApprovalDecision.PENDING ? null : new Date(),
            decisionBy: row.landlordName || null,
            notes: row.signoffRaw || null,
          },
        });
      }
    }

    importedItemIds.add(row.itemId);
    validJobs += 1;
  }

  let validUpdates = 0;
  let orphanUpdates = 0;
  let importedUpdates = 0;
  for (const row of updateRows) {
    if (row.isHeader) continue;
    if (!row.itemId || !row.postId) continue;
    if (!importedItemIds.has(row.itemId)) {
      orphanUpdates += 1;
      continue;
    }
    const job = await prisma.maintenanceJob.findUnique({
      where: {
        externalSource_externalItemId: {
          externalSource: EXTERNAL_SOURCE,
          externalItemId: row.itemId,
        },
      },
    });
    if (!job) {
      orphanUpdates += 1;
      continue;
    }
    await prisma.maintenanceUpdate.upsert({
      where: { sourcePostId: row.postId },
      update: {
        maintenanceJobId: job.id,
        authorNameSnapshot: row.authorName || "Imported User",
        contentType: row.contentType === "Reply" ? "Reply" : "Update",
        content: row.content || "[Attachment / Media Update]",
        likesCount: row.likesCount,
        parentPostId: row.parentPostId || null,
      },
      create: {
        maintenanceJobId: job.id,
        authorNameSnapshot: row.authorName || "Imported User",
        contentType: row.contentType === "Reply" ? "Reply" : "Update",
        content: row.content || "[Attachment / Media Update]",
        likesCount: row.likesCount,
        sourcePostId: row.postId,
        parentPostId: row.parentPostId || null,
      },
    });
    validUpdates += 1;
    importedUpdates += 1;
  }

  return {
    skippedHeaders,
    rejectedJobs,
    validJobs,
    importedItemIds,
    validUpdates,
    importedUpdates,
    orphanUpdates,
    stagingPriority,
    stagingStatus,
    stagingSignoff,
    stagingPayment,
  };
}

async function reconcile(
  runId: string,
  fileHash: string,
  sourceFilename: string,
  importedAt: Date,
  sourceBoardRows: number,
  sourceUpdateRows: number,
  promoted: Awaited<ReturnType<typeof promoteStagedRun>>
): Promise<ReconciliationReport> {
  const stagedBoardRows = await prisma.stagingMaintenanceBoardRow.count({ where: { importRunId: runId } });
  const stagedUpdateRows = await prisma.stagingMaintenanceUpdateRow.count({ where: { importRunId: runId } });
  const importedJobs = await prisma.maintenanceJob.findMany({
    where: {
      externalSource: EXTERNAL_SOURCE,
      externalItemId: { in: [...promoted.importedItemIds] },
    },
    include: { updates: { select: { id: true } } },
  });

  const importedPriority: Record<string, number> = {};
  const importedStatus: Record<string, number> = {};
  const importedSignoff: Record<string, number> = {};
  const importedPayment: Record<string, number> = {};
  for (const job of importedJobs) {
    bump(importedPriority, job.priority);
    bump(importedStatus, job.status);
    bump(importedSignoff, job.landlordSignoffStatus);
    bump(importedPayment, job.paymentResponsibility);
  }

  const mismatches: string[] = [];
  if (importedJobs.length !== promoted.validJobs) {
    mismatches.push(`Imported job count ${importedJobs.length} does not match valid jobs ${promoted.validJobs}`);
  }
  const itemCounts = new Map<string, number>();
  for (const job of importedJobs) {
    if (!job.externalItemId) continue;
    itemCounts.set(job.externalItemId, (itemCounts.get(job.externalItemId) ?? 0) + 1);
  }
  for (const [itemId, count] of itemCounts) {
    if (count !== 1) mismatches.push(`Item ID ${itemId} maps to ${count} jobs`);
  }

  const boardByItem = new Map(
    (
      await prisma.stagingMaintenanceBoardRow.findMany({
        where: { importRunId: runId, isHeader: false },
      })
    ).map((row) => [row.itemId, row])
  );

  const samples = importedJobs.slice(0, Math.max(20, Math.min(importedJobs.length, 24))).map((job) => {
    const staged = job.externalItemId ? boardByItem.get(job.externalItemId) : undefined;
    const matched = Boolean(
      staged &&
        staged.name === job.title &&
        mapPriority(staged.priorityRaw) === job.priority &&
        mapCompletionStatus(staged.completionStatusRaw) === job.status &&
        mapSignoff(staged.signoffRaw) === job.landlordSignoffStatus &&
        mapPaymentResponsibility(staged.paymentRespRaw) === job.paymentResponsibility
    );
    if (!matched) mismatches.push(`Sample mismatch for item ${job.externalItemId}`);
    return {
      itemId: job.externalItemId ?? "",
      title: job.title,
      priority: job.priority,
      status: job.status,
      signoff: job.landlordSignoffStatus,
      payment: job.paymentResponsibility,
      hasUpdates: job.updates.length > 0,
      matched,
    };
  });

  if (samples.length < 20 && importedJobs.length >= 20) {
    mismatches.push("Fewer than 20 records were sampled");
  }

  return {
    fileHash,
    importedAt: importedAt.toISOString(),
    sourceFilename,
    counts: {
      sourceBoardRows,
      stagedBoardRows,
      skippedHeaders: promoted.skippedHeaders,
      rejectedJobs: promoted.rejectedJobs,
      validJobs: promoted.validJobs,
      importedJobs: importedJobs.length,
      sourceUpdateRows,
      stagedUpdateRows,
      validUpdates: promoted.validUpdates,
      importedUpdates: promoted.importedUpdates,
      orphanUpdates: promoted.orphanUpdates,
    },
    distributions: {
      staging: {
        priority: promoted.stagingPriority,
        status: promoted.stagingStatus,
        signoff: promoted.stagingSignoff,
        payment: promoted.stagingPayment,
      },
      imported: {
        priority: importedPriority,
        status: importedStatus,
        signoff: importedSignoff,
        payment: importedPayment,
      },
    },
    samples,
    mismatches,
    clientSignoffRequired: true,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const filePath = args.find((a) => !a.startsWith("--"));
  const isDryRun = args.includes("--dry-run");
  const shouldPromote = args.includes("--promote");

  if (!filePath || !fs.existsSync(filePath)) {
    console.error("Usage: npx tsx scripts/import-maintenance-workbook.ts <workbook.xlsx> [--dry-run] [--promote]");
    process.exit(1);
  }

  if (isDryRun) {
    const report = analyseMaintenanceWorkbook(filePath);
    const written = writeDryRunReports(report, `${process.cwd()}/.local-storage/migration-reports`);
    const { fileHash } = hashWorkbookFile(filePath);
    console.log(JSON.stringify({ mode: "DRY_RUN", fileHash, report: report.counts, written }, null, 2));
    return;
  }

  const company = await prisma.company.findFirst();
  const defaultBranch = await prisma.branch.findFirst();
  if (!company || !defaultBranch) {
    throw new Error("Run database seed first before importing workbook.");
  }

  const staged = await stageWorkbook(filePath, company.id);
  const stagedBoard = await prisma.stagingMaintenanceBoardRow.count({ where: { importRunId: staged.run.id } });
  const stagedUpdates = await prisma.stagingMaintenanceUpdateRow.count({ where: { importRunId: staged.run.id } });

  if (!shouldPromote) {
    console.log(
      JSON.stringify(
        {
          mode: "STAGING",
          fileHash: staged.fileHash,
          importedAt: staged.run.importedAt.toISOString(),
          sourceFilename: staged.run.sourceFilename,
          boardRows: staged.boardRows.length,
          updateRows: staged.updateRows.length,
          stagedBoardRows: stagedBoard,
          stagedUpdateRows: stagedUpdates,
        },
        null,
        2
      )
    );
    return;
  }

  const promoted = await promoteStagedRun(staged.run.id, company.id, defaultBranch.id);
  const run = await prisma.workbookImportRun.update({
    where: { id: staged.run.id },
    data: { status: WorkbookImportStatus.PROMOTED },
  });
  const report = await reconcile(
    run.id,
    staged.fileHash,
    run.sourceFilename,
    run.importedAt,
    staged.boardRows.length,
    staged.updateRows.length,
    promoted
  );
  const written = writeReconciliationReport(report, `${process.cwd()}/.local-storage/migration-reports`);
  console.log(JSON.stringify({ mode: "PROMOTE", report, written }, null, 2));
}

main()
  .catch((err) => {
    console.error("Import failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
