import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";

export interface CleaningException {
  sheet: string;
  rowNumber: number;
  itemId: string;
  field: string;
  rawValue: string;
  reason: string;
}

export interface RejectedRow {
  sheet: string;
  rowNumber: number;
  itemId: string;
  name: string;
  reason: string;
}

export interface CleanedJobRow {
  itemId: string;
  name: string;
  propertyAddr: string;
  landlordName: string;
  contactEmail: string;
  reportedDate: string | null;
  quoteNumeric: number | null;
  quoteRaw: string;
}

export interface WorkbookDryRunReport {
  mode: "DRY_RUN" | "LIVE_IMPORT";
  counts: {
    boardRows: number;
    skippedHeaders: number;
    validJobs: number;
    rejectedJobs: number;
    validUpdates: number;
    orphanUpdates: number;
    fieldExceptions: number;
  };
  rejectedRows: RejectedRow[];
  fieldExceptions: CleaningException[];
  validJobs: CleanedJobRow[];
}

export function normalizeWhitespace(val: unknown): string {
  return String(val ?? "").replace(/\s+/g, " ").trim();
}

export function hashWorkbookFile(filePath: string): { fileHash: string; fileSizeBytes: number } {
  const buffer = fs.readFileSync(filePath);
  return {
    fileHash: crypto.createHash("sha256").update(buffer).digest("hex"),
    fileSizeBytes: buffer.length,
  };
}

export function normalizeEmailList(raw: unknown): string {
  const parts = normalizeWhitespace(raw)
    .split(/[;,]/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(parts)].join(", ");
}

export function rowToJson(row: unknown[]): Array<string | number | boolean | null> {
  return row.map((cell) => {
    if (cell == null || cell === "") return null;
    if (typeof cell === "number" || typeof cell === "boolean") return cell;
    return String(cell);
  });
}

export function isBoardHeaderOrSection(name: string, itemId: string): boolean {
  return isHeaderOrSection(name, itemId);
}

export function isUpdateHeaderRow(row: unknown[], rowIndex: number): boolean {
  if (rowIndex < 2) return true;
  const itemId = normalizeWhitespace(row[0]);
  const postId = normalizeWhitespace(row[9]);
  if (!itemId && !postId) return true;
  if (itemId === "Item ID" || itemId === "Updates") return true;
  return !/^\d+$/.test(itemId);
}

export function parseDateSafe(raw: unknown): Date | null {
  const s = normalizeWhitespace(raw);
  if (!s || /^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function isHeaderOrSection(name: string, itemId: string): boolean {
  return (
    !itemId ||
    name === "Name" ||
    name === "Maintenance Board" ||
    name === "Maintenance Requests Log" ||
    name === "Organised" ||
    name === "Completed Maintenance" ||
    !/^\d+$/.test(itemId)
  );
}

export function analyseMaintenanceWorkbook(filePath: string): WorkbookDryRunReport {
  const wb = XLSX.readFile(filePath);
  const boardSheet = wb.Sheets["maintenance board"];
  const updatesSheet = wb.Sheets["updates"];
  if (!boardSheet) {
    throw new Error("Worksheet 'maintenance board' not found in workbook");
  }

  const boardRows = XLSX.utils.sheet_to_json<unknown[]>(boardSheet, { header: 1 });
  const updateRows = updatesSheet
    ? XLSX.utils.sheet_to_json<unknown[]>(updatesSheet, { header: 1 })
    : [];

  let skippedHeaders = 0;
  const rejectedRows: RejectedRow[] = [];
  const fieldExceptions: CleaningException[] = [];
  const validJobs: CleanedJobRow[] = [];
  const importedItemIds = new Set<string>();

  for (let idx = 0; idx < boardRows.length; idx += 1) {
    const row = boardRows[idx] as unknown[];
    if (!row || row.length === 0) continue;
    const name = normalizeWhitespace(row[0]);
    const itemId = normalizeWhitespace(row[19]);
    const rowNumber = idx + 1;

    if (isHeaderOrSection(name, itemId)) {
      skippedHeaders += 1;
      continue;
    }

    if (!name) {
      rejectedRows.push({
        sheet: "maintenance board",
        rowNumber,
        itemId,
        name,
        reason: "Missing job name",
      });
      continue;
    }

    const reportedRaw = normalizeWhitespace(row[2]);
    const reportedDate = parseDateSafe(row[2]);
    if (reportedRaw && !reportedDate) {
      fieldExceptions.push({
        sheet: "maintenance board",
        rowNumber,
        itemId,
        field: "reportedDate",
        rawValue: reportedRaw,
        reason: "Unparseable reported date",
      });
    }

    const quoteRaw = normalizeWhitespace(row[9]);
    let quoteNumeric: number | null = null;
    if (quoteRaw) {
      if (/^\d+(\.\d+)?$/.test(quoteRaw)) {
        quoteNumeric = Number(quoteRaw);
      } else {
        fieldExceptions.push({
          sheet: "maintenance board",
          rowNumber,
          itemId,
          field: "quoteAmount",
          rawValue: quoteRaw,
          reason: "Quote is not a plain number; stored as raw text",
        });
      }
    }

    const email = normalizeWhitespace(row[5]);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      fieldExceptions.push({
        sheet: "maintenance board",
        rowNumber,
        itemId,
        field: "contactEmail",
        rawValue: email,
        reason: "Contact email is not a valid address",
      });
    }

    validJobs.push({
      itemId,
      name,
      propertyAddr: normalizeWhitespace(row[3]),
      landlordName: normalizeWhitespace(row[4]),
      contactEmail: email,
      reportedDate: reportedDate ? reportedDate.toISOString().slice(0, 10) : null,
      quoteNumeric,
      quoteRaw,
    });
    importedItemIds.add(itemId);
  }

  let validUpdates = 0;
  let orphanUpdates = 0;
  for (let idx = 2; idx < updateRows.length; idx += 1) {
    const row = updateRows[idx] as unknown[];
    if (!row || row.length === 0) continue;
    const itemId = normalizeWhitespace(row[0]);
    const postId = normalizeWhitespace(row[9]);
    if (!itemId || !postId) {
      rejectedRows.push({
        sheet: "updates",
        rowNumber: idx + 1,
        itemId,
        name: "",
        reason: "Update row missing item id or post id",
      });
      continue;
    }
    if (!importedItemIds.has(itemId)) {
      orphanUpdates += 1;
      fieldExceptions.push({
        sheet: "updates",
        rowNumber: idx + 1,
        itemId,
        field: "itemId",
        rawValue: itemId,
        reason: "Update does not match a cleaned maintenance job",
      });
      continue;
    }
    validUpdates += 1;
  }

  return {
    mode: "DRY_RUN",
    counts: {
      boardRows: boardRows.length,
      skippedHeaders,
      validJobs: validJobs.length,
      rejectedJobs: rejectedRows.filter((row) => row.sheet === "maintenance board").length,
      validUpdates,
      orphanUpdates,
      fieldExceptions: fieldExceptions.length,
    },
    rejectedRows,
    fieldExceptions,
    validJobs,
  };
}

export function writeDryRunReports(report: WorkbookDryRunReport, outDir: string) {
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jsonPath = path.join(outDir, `maintenance-dry-run-${stamp}.json`);
  const csvPath = path.join(outDir, `maintenance-rejected-rows-${stamp}.csv`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  const csv = [
    "sheet,rowNumber,itemId,name,reason",
    ...report.rejectedRows.map((row) =>
      [row.sheet, row.rowNumber, row.itemId, `"${row.name.replace(/"/g, '""')}"`, `"${row.reason}"`].join(",")
    ),
    ...report.fieldExceptions.map((row) =>
      [
        row.sheet,
        row.rowNumber,
        row.itemId,
        `"${row.field}"`,
        `"${row.reason}: ${row.rawValue.replace(/"/g, '""')}"`,
      ].join(",")
    ),
  ].join("\n");
  fs.writeFileSync(csvPath, csv);
  return { jsonPath, csvPath };
}

export interface ReconciliationSample {
  itemId: string;
  title: string;
  priority: string;
  status: string;
  signoff: string;
  payment: string;
  hasUpdates: boolean;
  matched: boolean;
}

export interface ReconciliationReport {
  fileHash: string;
  importedAt: string;
  sourceFilename: string;
  counts: {
    sourceBoardRows: number;
    stagedBoardRows: number;
    skippedHeaders: number;
    rejectedJobs: number;
    validJobs: number;
    importedJobs: number;
    sourceUpdateRows: number;
    stagedUpdateRows: number;
    validUpdates: number;
    importedUpdates: number;
    orphanUpdates: number;
  };
  distributions: {
    staging: Record<string, Record<string, number>>;
    imported: Record<string, Record<string, number>>;
  };
  samples: ReconciliationSample[];
  mismatches: string[];
  clientSignoffRequired: true;
}

export function writeReconciliationReport(report: ReconciliationReport, outDir: string) {
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jsonPath = path.join(outDir, `maintenance-reconciliation-${stamp}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  return jsonPath;
}
