import { z } from "zod";
import {
  ComplianceStatus,
  InspectionStatus,
  InspectionType,
  KeyAction,
  KeyStatus,
  KeyType,
  NotificationCategory,
  NotificationSeverity,
  Prisma,
} from "@prisma/client";
import { prisma, withTransaction } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import {
  assertBranchAccess,
  assertPermission,
  buildBranchWhereFilter,
} from "@/server/authorization/policy";
import { recordAuditLog } from "@/server/audit/audit.service";
import { enqueueEmailNotification } from "@/server/jobs/send-email";
import { BusinessRuleError, NotFoundError } from "@/server/http/errors";
import { formatDateOnly, formatNullableDateOnly } from "@/server/modules/common/mappers";
import type {
  ComplianceItem,
  Inspection,
  KeyRecord,
} from "@/types/entities";

// ============================================================================
// DTOs
// ============================================================================

export const createComplianceSchema = z.object({
  certificateType: z.enum([
    "Gas Safety (CP12)",
    "EICR Electrical",
    "EPC Rating",
    "HMO Licence",
    "Fire Risk Assessment",
    "Legionella Check",
  ]),
  certificateNumber: z.string().trim().min(2).max(120),
  propertyId: z.string().uuid(),
  unitId: z.string().uuid().optional().nullable(),
  issuedDate: z.string().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
  provider: z.string().trim().default(""),
  epcRating: z.string().trim().optional().nullable(),
  documentId: z.string().uuid().optional().nullable(),
  documentName: z.string().trim().nullable().optional(),
});

export const updateComplianceSchema = z.object({
  certificateNumber: z.string().trim().min(2).max(120).optional(),
  issuedDate: z.string().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
  provider: z.string().trim().min(1).max(200).optional(),
  epcRating: z.string().trim().nullable().optional(),
  documentId: z.string().uuid().optional().nullable(),
  documentName: z.string().trim().nullable().optional(),
});

export type ComplianceTypeDto = {
  id: string;
  code: string;
  name: string;
  defaultValidityDays: number;
  reminderWindowsDays: number[];
};

export const createInspectionSchema = z.object({
  type: z
    .enum([
      "Routine Quarterly",
      "Move-In Inventory",
      "Move-Out Check",
      "HMO Safety",
      "Mid-Term",
      "Check-in",
      "Periodic",
      "Check-out",
    ])
    .default("Periodic"),
  propertyId: z.string().uuid(),
  unitId: z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.string().uuid().nullable().optional()
  ),
  unitCode: z.preprocess(
    (v) => (v === "" || v === undefined ? null : v),
    z.string().trim().max(40).nullable().optional()
  ),
  inspectorName: z.string().trim().min(2).max(120).optional(),
  scheduledDate: z.string(),
  completedDate: z.string().optional().nullable(),
  tenantPresent: z.boolean().default(false),
  overallCondition: z.string().trim().optional().nullable(),
  checklist: z
    .array(
      z.object({
        area: z.string().trim(),
        status: z.enum(["OK", "Issue"]),
        notes: z.string().optional(),
      })
    )
    .optional(),
  reportedIssues: z
    .array(
      z.object({
        id: z.string().optional(),
        description: z.string().trim().min(1),
      })
    )
    .optional(),
  findingsCount: z.coerce.number().int().min(0).default(0),
  summary: z.string().trim().default(""),
  nextDueDate: z.string().optional().nullable(),
  status: z
    .enum(["Scheduled", "Completed", "Action Required", "Overdue"])
    .default("Scheduled"),
});

export const updateInspectionStatusSchema = z.object({
  status: z.enum(["Scheduled", "Completed", "Action Required", "Overdue"]),
  overallCondition: z.string().optional(),
  findingsCount: z.coerce.number().int().min(0).optional(),
  summary: z.string().optional(),
});

export const createKeySchema = z.object({
  keyTag: z.string().trim().min(2).max(60),
  propertyId: z.string().uuid(),
  keyType: z
    .enum(["Master Set", "Front Door", "Communal Fob", "Meter Cupboard", "Spare Set"])
    .default("Master Set"),
});

export const signOutKeySchema = z.object({
  holderName: z.string().trim().min(2).max(120),
  holderRole: z.string().trim().min(2).max(80),
  dueBackAt: z.string(),
  linkedMaintenanceJobId: z.string().uuid().optional().nullable(),
  notes: z.string().trim().max(300).optional(),
});

// ============================================================================
// Helpers & Mappers
// ============================================================================

export function computeComplianceStatus(
  expiryDate: Date | null,
  now: Date = new Date()
): ComplianceStatus {
  if (!expiryDate) return ComplianceStatus.MISSING;
  const daysLeft = Math.ceil((expiryDate.getTime() - now.getTime()) / 86_400_000);
  if (daysLeft < 0) return ComplianceStatus.EXPIRED;
  if (daysLeft <= 30) return ComplianceStatus.EXPIRING_SOON;
  return ComplianceStatus.VALID;
}

function unmapComplianceStatus(val: ComplianceStatus): ComplianceItem["status"] {
  if (val === ComplianceStatus.EXPIRING_SOON) return "Expiring Soon";
  if (val === ComplianceStatus.EXPIRED) return "Expired";
  if (val === ComplianceStatus.MISSING) return "Missing";
  return "Valid";
}

function toComplianceDto(c: {
  id: string;
  certificateType: string;
  certificateNumber: string;
  propertyId: string;
  property: { title: string };
  branchId: string;
  branch: { name: string };
  issuedAt: Date | null;
  expiresAt: Date | null;
  provider: string;
  status: ComplianceStatus;
  documentName: string | null;
}): ComplianceItem {
  return {
    id: c.id,
    certificateType: c.certificateType as ComplianceItem["certificateType"],
    certificateNumber: c.certificateNumber,
    propertyId: c.propertyId,
    propertyTitle: c.property.title,
    branchId: c.branchId,
    branchName: c.branch.name,
    issuedDate: formatNullableDateOnly(c.issuedAt),
    expiryDate: formatNullableDateOnly(c.expiresAt),
    provider: c.provider,
    status: unmapComplianceStatus(computeComplianceStatus(c.expiresAt)),
    documentName: c.documentName,
  };
}

function mapInspectionType(val: string): InspectionType {
  const map: Record<string, InspectionType> = {
    "Check-in": InspectionType.CHECK_IN,
    Periodic: InspectionType.PERIODIC,
    "Check-out": InspectionType.CHECK_OUT,
    "Routine Quarterly": InspectionType.ROUTINE_QUARTERLY,
    "Move-In Inventory": InspectionType.MOVE_IN_INVENTORY,
    "Move-Out Check": InspectionType.MOVE_OUT_CHECK,
    "HMO Safety": InspectionType.HMO_SAFETY,
    "Mid-Term": InspectionType.MID_TERM,
  };
  return map[val] ?? InspectionType.PERIODIC;
}

function unmapInspectionType(val: InspectionType): Inspection["type"] {
  if (val === InspectionType.MOVE_IN_INVENTORY || val === InspectionType.CHECK_IN)
    return "Move-In Inventory";
  if (val === InspectionType.MOVE_OUT_CHECK || val === InspectionType.CHECK_OUT)
    return "Move-Out Check";
  if (val === InspectionType.HMO_SAFETY) return "HMO Safety";
  if (val === InspectionType.MID_TERM) return "Mid-Term";
  return "Routine Quarterly";
}

function mapInspectionStatus(val: Inspection["status"]): InspectionStatus {
  if (val === "Completed") return InspectionStatus.COMPLETED;
  if (val === "Action Required") return InspectionStatus.ACTION_REQUIRED;
  if (val === "Overdue") return InspectionStatus.OVERDUE;
  return InspectionStatus.SCHEDULED;
}

function unmapInspectionStatus(val: InspectionStatus): Inspection["status"] {
  if (val === InspectionStatus.COMPLETED) return "Completed";
  if (val === InspectionStatus.ACTION_REQUIRED) return "Action Required";
  if (val === InspectionStatus.OVERDUE) return "Overdue";
  return "Scheduled";
}

function mapKeyType(val: KeyRecord["keyType"]): KeyType {
  if (val === "Front Door") return KeyType.FRONT_DOOR;
  if (val === "Communal Fob") return KeyType.COMMUNAL_FOB;
  if (val === "Meter Cupboard") return KeyType.METER_CUPBOARD;
  if (val === "Spare Set") return KeyType.SPARE_SET;
  return KeyType.MASTER_SET;
}

function unmapKeyType(val: KeyType): KeyRecord["keyType"] {
  if (val === KeyType.FRONT_DOOR) return "Front Door";
  if (val === KeyType.COMMUNAL_FOB) return "Communal Fob";
  if (val === KeyType.METER_CUPBOARD) return "Meter Cupboard";
  if (val === KeyType.SPARE_SET) return "Spare Set";
  return "Master Set";
}

function unmapKeyStatus(val: KeyStatus, dueBackAt: Date | null): KeyRecord["status"] {
  if (val === KeyStatus.LOST) return "Lost";
  if (val === KeyStatus.SIGNED_OUT) {
    if (dueBackAt && dueBackAt.getTime() < Date.now()) return "Overdue";
    return "Signed Out";
  }
  if (val === KeyStatus.OVERDUE) return "Overdue";
  return "In Office";
}

// ============================================================================
// Service Functions — Compliance
// ============================================================================

export async function listCompliance(
  ctx: AuthContext,
  filters: { branchId?: string; propertyId?: string } = {}
): Promise<ComplianceItem[]> {
  assertPermission(ctx, "compliance:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);

  const rows = await prisma.complianceRecord.findMany({
    where: {
      companyId: ctx.companyId,
      ...branchWhere,
      ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
    },
    include: { property: true, branch: true },
    orderBy: { expiresAt: "asc" },
  });

  return rows.map(toComplianceDto);
}

export async function listComplianceTypes(
  ctx: AuthContext
): Promise<ComplianceTypeDto[]> {
  assertPermission(ctx, "compliance:view");
  const rows = await prisma.complianceType.findMany({
    orderBy: { name: "asc" },
  });
  return rows.map((t) => ({
    id: t.id,
    code: t.code,
    name: t.name,
    defaultValidityDays: t.defaultValidityDays,
    reminderWindowsDays: Array.isArray(t.reminderPolicyJson)
      ? (t.reminderPolicyJson as number[])
      : [90, 60, 30, 7],
  }));
}

export async function getComplianceById(
  ctx: AuthContext,
  id: string
): Promise<ComplianceItem> {
  assertPermission(ctx, "compliance:view");
  const row = await prisma.complianceRecord.findFirst({
    where: { id, companyId: ctx.companyId },
    include: { property: true, branch: true },
  });
  if (!row) throw new NotFoundError("Compliance record");
  assertBranchAccess(ctx, row.branchId);
  return toComplianceDto(row);
}

export async function updateCompliance(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updateComplianceSchema>,
  requestId: string
): Promise<ComplianceItem> {
  assertPermission(ctx, "compliance:write");
  const existing = await prisma.complianceRecord.findFirst({
    where: { id, companyId: ctx.companyId },
  });
  if (!existing) throw new NotFoundError("Compliance record");
  assertBranchAccess(ctx, existing.branchId);

  const expiresAt =
    input.expiryDate === undefined
      ? existing.expiresAt
      : input.expiryDate
        ? new Date(input.expiryDate)
        : null;
  const status = computeComplianceStatus(expiresAt);

  const updated = await withTransaction(async (tx) => {
    const rec = await tx.complianceRecord.update({
      where: { id: existing.id },
      data: {
        ...(input.certificateNumber !== undefined
          ? { certificateNumber: input.certificateNumber }
          : {}),
        ...(input.issuedDate !== undefined
          ? { issuedAt: input.issuedDate ? new Date(input.issuedDate) : null }
          : {}),
        ...(input.expiryDate !== undefined ? { expiresAt } : {}),
        ...(input.provider !== undefined ? { provider: input.provider } : {}),
        ...(input.epcRating !== undefined ? { epcRating: input.epcRating } : {}),
        ...(input.documentId !== undefined ? { documentId: input.documentId } : {}),
        ...(input.documentName !== undefined
          ? { documentName: input.documentName }
          : {}),
        status,
      },
      include: { property: true, branch: true },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: existing.branchId,
        actorUserId: ctx.userId,
        action: "compliance.update",
        entityType: "ComplianceRecord",
        entityId: rec.id,
        beforeJson: {
          certificateNumber: existing.certificateNumber,
          expiresAt: existing.expiresAt,
          provider: existing.provider,
          status: existing.status,
        },
        afterJson: {
          certificateNumber: rec.certificateNumber,
          expiresAt: rec.expiresAt,
          provider: rec.provider,
          status: rec.status,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return rec;
  });

  return toComplianceDto(updated);
}

export async function createCompliance(
  ctx: AuthContext,
  input: z.infer<typeof createComplianceSchema>,
  requestId: string
): Promise<ComplianceItem> {
  assertPermission(ctx, "compliance:write");
  const property = await prisma.property.findFirst({
    where: { id: input.propertyId, companyId: ctx.companyId, deletedAt: null },
    include: { branch: true },
  });
  if (!property) throw new NotFoundError("Property");
  assertBranchAccess(ctx, property.branchId);

  let compType = await prisma.complianceType.findFirst({
    where: { name: input.certificateType },
  });
  if (!compType) {
    compType = await prisma.complianceType.create({
      data: {
        code: input.certificateType.toUpperCase().replace(/[^A-Z0-9]+/g, "_"),
        name: input.certificateType,
        defaultValidityDays: 365,
        reminderPolicyJson: [90, 60, 30, 7],
      },
    });
  }

  const expiresAt = input.expiryDate ? new Date(input.expiryDate) : null;
  const status = computeComplianceStatus(expiresAt);

  const created = await withTransaction(async (tx) => {
    const rec = await tx.complianceRecord.create({
      data: {
        companyId: ctx.companyId,
        branchId: property.branchId,
        propertyId: property.id,
        unitId: input.unitId ?? null,
        complianceTypeId: compType.id,
        certificateType: input.certificateType,
        certificateNumber: input.certificateNumber,
        issuedAt: input.issuedDate ? new Date(input.issuedDate) : null,
        expiresAt,
        provider: input.provider,
        epcRating: input.epcRating ?? null,
        status,
        documentId: input.documentId ?? null,
        documentName: input.documentName ?? null,
      },
      include: { property: true, branch: true },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: property.branchId,
        actorUserId: ctx.userId,
        action: "compliance.create",
        entityType: "ComplianceRecord",
        entityId: rec.id,
        afterJson: {
          certificateType: rec.certificateType,
          certificateNumber: rec.certificateNumber,
          expiresAt: input.expiryDate,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return rec;
  });

  return toComplianceDto(created);
}

/** Calendar-day difference in Europe/London (handles GMT/BST). */
export function daysRemainingInLondon(
  expiryDate: Date,
  now: Date = new Date()
): number {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const todayParts = fmt.format(now);
  const expiryParts = fmt.format(expiryDate);
  const todayUtc = Date.UTC(
    Number(todayParts.slice(0, 4)),
    Number(todayParts.slice(5, 7)) - 1,
    Number(todayParts.slice(8, 10))
  );
  const expiryUtc = Date.UTC(
    Number(expiryParts.slice(0, 4)),
    Number(expiryParts.slice(5, 7)) - 1,
    Number(expiryParts.slice(8, 10))
  );
  return Math.round((expiryUtc - todayUtc) / 86_400_000);
}

export function isLondonComplianceReminderHour(now: Date = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "-1");
  return hour === 7;
}

/**
 * Daily Compliance Reminder Runner (Blueprint Section 11.4):
 * Scans active compliance records whose expiry dates fall within [90, 60, 30, 7] day
 * windows, prevents duplicates via unique (complianceRecordId, reminderWindowDays),
 * escalates overdue records (window 0), and emits in-app notifications.
 */
export async function runComplianceReminderSweep(
  companyId?: string,
  now: Date = new Date()
) {
  const records = await prisma.complianceRecord.findMany({
    where: {
      ...(companyId ? { companyId } : {}),
      expiresAt: { not: null },
    },
    include: {
      property: true,
      complianceType: true,
    },
  });

  let createdReminders = 0;
  let escalations = 0;

  for (const rec of records) {
    if (!rec.expiresAt) continue;
    const daysRemaining = daysRemainingInLondon(rec.expiresAt, now);
    const windows = Array.isArray(rec.complianceType.reminderPolicyJson)
      ? (rec.complianceType.reminderPolicyJson as number[])
      : [90, 60, 30, 7];

    const matchedWindow =
      daysRemaining < 0
        ? 0
        : windows
            .slice()
            .sort((a, b) => a - b)
            .find((w) => daysRemaining <= w && daysRemaining >= 0);

    const newStatus = computeComplianceStatus(rec.expiresAt, now);
    if (newStatus !== rec.status) {
      await prisma.complianceRecord.update({
        where: { id: rec.id },
        data: { status: newStatus },
      });
    }

    if (matchedWindow === undefined) continue;

    const isOverdueEscalation = matchedWindow === 0 && daysRemaining < 0;

    try {
      await prisma.$transaction(async (tx) => {
        await tx.complianceReminderLog.create({
          data: {
            complianceRecordId: rec.id,
            reminderWindowDays: matchedWindow,
            channel: "IN_APP",
          },
        });
        await tx.notification.create({
          data: {
            companyId: rec.companyId,
            branchId: rec.branchId,
            title: isOverdueEscalation
              ? `${rec.certificateType} OVERDUE — escalate to manager`
              : `${rec.certificateType} expiring in ${daysRemaining} days`,
            message: isOverdueEscalation
              ? `${rec.property.title} (${rec.certificateNumber}) expired on ${formatDateOnly(rec.expiresAt)}. Escalated to branch manager / director.`
              : `${rec.property.title} (${rec.certificateNumber}) expires on ${formatDateOnly(rec.expiresAt)}.`,
            category: NotificationCategory.COMPLIANCE,
            severity: isOverdueEscalation
              ? NotificationSeverity.CRITICAL
              : matchedWindow <= 7
                ? NotificationSeverity.CRITICAL
                : NotificationSeverity.WARNING,
            href: "/compliance",
            relatedEntityType: "ComplianceRecord",
            relatedEntityId: rec.id,
          },
        });
      });
      createdReminders += 1;
      if (isOverdueEscalation) escalations += 1;
      await enqueueEmailNotification({
        companyId: rec.companyId,
        branchId: rec.branchId,
        templateCode: "COMPLIANCE_REMINDER",
        title: isOverdueEscalation
          ? `${rec.certificateType} OVERDUE — escalate to manager`
          : `${rec.certificateType} expiring in ${daysRemaining} days`,
        message: isOverdueEscalation
          ? `${rec.property.title} (${rec.certificateNumber}) expired on ${formatDateOnly(rec.expiresAt)}.`
          : `${rec.property.title} (${rec.certificateNumber}) expires on ${formatDateOnly(rec.expiresAt)}.`,
        category: "COMPLIANCE",
        severity: isOverdueEscalation ? "CRITICAL" : "WARNING",
        href: "/compliance",
        relatedEntityType: "ComplianceRecord",
        relatedEntityId: rec.id,
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        continue;
      }
      throw err;
    }
  }

  return { scanned: records.length, createdReminders, escalations };
}

// ============================================================================
// Service Functions — Inspections
// ============================================================================

export async function listInspections(
  ctx: AuthContext,
  filters: { branchId?: string; propertyId?: string } = {}
): Promise<Inspection[]> {
  assertPermission(ctx, "inspections:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);
  const rows = await prisma.inspection.findMany({
    where: {
      companyId: ctx.companyId,
      ...branchWhere,
      ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
    },
    include: { property: true, unit: true, branch: true },
    orderBy: { scheduledAt: "desc" },
  });

  return rows.map((i) => ({
    id: i.id,
    reference: i.reference,
    type: unmapInspectionType(i.type),
    propertyId: i.propertyId,
    propertyTitle: i.property.title,
    unitCode: i.unit?.code ?? null,
    branchId: i.branchId,
    branchName: i.branch.name,
    inspectorName: i.inspectorName,
    scheduledDate: formatDateOnly(i.scheduledAt),
    completedDate: formatNullableDateOnly(i.completedAt),
    status: unmapInspectionStatus(i.status),
    findingsCount: i.findingsCount,
    summary: i.summary,
  }));
}

export async function createInspection(
  ctx: AuthContext,
  input: z.infer<typeof createInspectionSchema>,
  requestId: string
): Promise<Inspection> {
  assertPermission(ctx, "inspections:write");
  const property = await prisma.property.findFirst({
    where: { id: input.propertyId, companyId: ctx.companyId, deletedAt: null },
    include: { branch: true },
  });
  if (!property) throw new NotFoundError("Property");
  assertBranchAccess(ctx, property.branchId);

  let resolvedUnitId = input.unitId ?? null;
  if (!resolvedUnitId && input.unitCode) {
    const unit = await prisma.unit.findFirst({
      where: {
        propertyId: property.id,
        code: input.unitCode,
        deletedAt: null,
      },
    });
    resolvedUnitId = unit?.id ?? null;
  }

  const count = await prisma.inspection.count({ where: { companyId: ctx.companyId } });
  const reference = `INS-${901 + count}`;

  const checklistFromIssues = input.reportedIssues?.map((issue) => ({
    area: "Reported Issue",
    status: "Issue" as const,
    notes: issue.description,
  }));
  const checklist = input.checklist ?? checklistFromIssues;
  const issueFindings = checklist
    ? checklist.filter((item) => item.status === "Issue").length
    : input.findingsCount;

  const created = await withTransaction(async (tx) => {
    const ins = await tx.inspection.create({
      data: {
        companyId: ctx.companyId,
        branchId: property.branchId,
        propertyId: property.id,
        unitId: resolvedUnitId,
        reference,
        type: mapInspectionType(input.type),
        inspectorUserId: ctx.userId,
        inspectorName: input.inspectorName ?? ctx.fullName,
        scheduledAt: new Date(input.scheduledDate),
        completedAt: input.completedDate ? new Date(input.completedDate) : null,
        tenantPresent: input.tenantPresent,
        overallCondition: input.overallCondition ?? null,
        checklistJson: checklist ?? undefined,
        findingsCount: issueFindings,
        summary: input.summary,
        nextDueDate: input.nextDueDate ? new Date(input.nextDueDate) : null,
        status: mapInspectionStatus(input.status),
      },
      include: { property: true, unit: true, branch: true },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: property.branchId,
        actorUserId: ctx.userId,
        action: "inspection.create",
        entityType: "Inspection",
        entityId: ins.id,
        afterJson: { reference, propertyId: property.id, findingsCount: issueFindings },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return ins;
  });

  return {
    id: created.id,
    reference: created.reference,
    type: unmapInspectionType(created.type),
    propertyId: created.propertyId,
    propertyTitle: created.property.title,
    unitCode: created.unit?.code ?? null,
    branchId: created.branchId,
    branchName: created.branch.name,
    inspectorName: created.inspectorName,
    scheduledDate: formatDateOnly(created.scheduledAt),
    completedDate: formatNullableDateOnly(created.completedAt),
    status: unmapInspectionStatus(created.status),
    findingsCount: created.findingsCount,
    summary: created.summary,
  };
}

export async function updateInspectionStatus(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updateInspectionStatusSchema>,
  requestId: string
): Promise<Inspection> {
  assertPermission(ctx, "inspections:write");
  const existing = await prisma.inspection.findFirst({
    where: { id, companyId: ctx.companyId },
  });
  if (!existing) throw new NotFoundError("Inspection");
  assertBranchAccess(ctx, existing.branchId);

  const nextStatus = mapInspectionStatus(input.status);
  const updated = await withTransaction(async (tx) => {
    const ins = await tx.inspection.update({
      where: { id },
      data: {
        status: nextStatus,
        completedAt:
          nextStatus === InspectionStatus.COMPLETED
            ? existing.completedAt ?? new Date()
            : existing.completedAt,
        ...(input.overallCondition !== undefined
          ? { overallCondition: input.overallCondition }
          : {}),
        ...(input.findingsCount !== undefined ? { findingsCount: input.findingsCount } : {}),
        ...(input.summary !== undefined ? { summary: input.summary } : {}),
      },
      include: { property: true, unit: true, branch: true },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: ins.branchId,
        actorUserId: ctx.userId,
        action: "inspection.status_update",
        entityType: "Inspection",
        entityId: id,
        beforeJson: { status: existing.status },
        afterJson: { status: ins.status },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return ins;
  });

  return {
    id: updated.id,
    reference: updated.reference,
    type: unmapInspectionType(updated.type),
    propertyId: updated.propertyId,
    propertyTitle: updated.property.title,
    unitCode: updated.unit?.code ?? null,
    branchId: updated.branchId,
    branchName: updated.branch.name,
    inspectorName: updated.inspectorName,
    scheduledDate: formatDateOnly(updated.scheduledAt),
    completedDate: formatNullableDateOnly(updated.completedAt),
    status: unmapInspectionStatus(updated.status),
    findingsCount: updated.findingsCount,
    summary: updated.summary,
  };
}

// ============================================================================
// Service Functions — Key Register
// ============================================================================

export async function listKeys(
  ctx: AuthContext,
  filters: { branchId?: string; propertyId?: string } = {}
): Promise<KeyRecord[]> {
  assertPermission(ctx, "keys:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);

  const rows = await prisma.keyRecord.findMany({
    where: {
      companyId: ctx.companyId,
      ...branchWhere,
      ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
    },
    include: { property: true, branch: true },
    orderBy: { keyTag: "asc" },
  });

  return rows.map((k) => ({
    id: k.id,
    keyTag: k.keyTag,
    propertyId: k.propertyId,
    propertyTitle: k.property.title,
    branchId: k.branchId,
    branchName: k.branch.name,
    keyType: unmapKeyType(k.keyType),
    holderName: k.holderName,
    holderRole: k.holderRole,
    signedOutAt: k.signedOutAt ? k.signedOutAt.toISOString() : null,
    dueBackAt: k.dueBackAt ? k.dueBackAt.toISOString() : null,
    status: unmapKeyStatus(k.status, k.dueBackAt),
  }));
}

export async function createKey(
  ctx: AuthContext,
  input: z.infer<typeof createKeySchema>,
  requestId: string
): Promise<KeyRecord> {
  assertPermission(ctx, "keys:write");
  const property = await prisma.property.findFirst({
    where: { id: input.propertyId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!property) throw new NotFoundError("Property");
  assertBranchAccess(ctx, property.branchId);

  const created = await withTransaction(async (tx) => {
    const key = await tx.keyRecord.create({
      data: {
        companyId: ctx.companyId,
        propertyId: property.id,
        branchId: property.branchId,
        keyTag: input.keyTag,
        keyType: mapKeyType(input.keyType),
        status: KeyStatus.IN_OFFICE,
      },
      include: { property: true, branch: true },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: property.branchId,
        actorUserId: ctx.userId,
        action: "key.create",
        entityType: "KeyRecord",
        entityId: key.id,
        afterJson: { keyTag: key.keyTag, propertyId: property.id },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return key;
  });

  return {
    id: created.id,
    keyTag: created.keyTag,
    propertyId: created.propertyId,
    propertyTitle: created.property.title,
    branchId: created.branchId,
    branchName: created.branch.name,
    keyType: unmapKeyType(created.keyType),
    holderName: null,
    holderRole: null,
    signedOutAt: null,
    dueBackAt: null,
    status: "In Office",
  };
}

export async function signOutKey(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof signOutKeySchema>,
  requestId: string
): Promise<KeyRecord> {
  assertPermission(ctx, "keys:write");
  const existing = await prisma.keyRecord.findFirst({
    where: { id, companyId: ctx.companyId },
  });
  if (!existing) throw new NotFoundError("Key record");
  assertBranchAccess(ctx, existing.branchId);

  if (existing.status === KeyStatus.SIGNED_OUT) {
    throw new BusinessRuleError("Key is already signed out. Return it first.");
  }

  const now = new Date();
  const dueBackAt = new Date(input.dueBackAt);

  const updated = await withTransaction(async (tx) => {
    const key = await tx.keyRecord.update({
      where: { id },
      data: {
        holderName: input.holderName,
        holderRole: input.holderRole,
        linkedMaintenanceJobId: input.linkedMaintenanceJobId ?? null,
        signedOutAt: now,
        dueBackAt,
        status: KeyStatus.SIGNED_OUT,
      },
      include: { property: true, branch: true },
    });

    await tx.keyMovementLog.create({
      data: {
        keyRecordId: id,
        action: KeyAction.SIGN_OUT,
        holderName: input.holderName,
        holderRole: input.holderRole,
        dueBackAt,
        notes: input.notes ?? null,
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: key.branchId,
        actorUserId: ctx.userId,
        action: "key.sign_out",
        entityType: "KeyRecord",
        entityId: id,
        afterJson: { holderName: input.holderName, dueBackAt: input.dueBackAt },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return key;
  });

  return {
    id: updated.id,
    keyTag: updated.keyTag,
    propertyId: updated.propertyId,
    propertyTitle: updated.property.title,
    branchId: updated.branchId,
    branchName: updated.branch.name,
    keyType: unmapKeyType(updated.keyType),
    holderName: updated.holderName,
    holderRole: updated.holderRole,
    signedOutAt: updated.signedOutAt?.toISOString() ?? null,
    dueBackAt: updated.dueBackAt?.toISOString() ?? null,
    status: unmapKeyStatus(updated.status, updated.dueBackAt),
  };
}

export async function returnKey(
  ctx: AuthContext,
  id: string,
  requestId: string
): Promise<KeyRecord> {
  assertPermission(ctx, "keys:write");
  const existing = await prisma.keyRecord.findFirst({
    where: { id, companyId: ctx.companyId },
  });
  if (!existing) throw new NotFoundError("Key record");
  assertBranchAccess(ctx, existing.branchId);

  const updated = await withTransaction(async (tx) => {
    const key = await tx.keyRecord.update({
      where: { id },
      data: {
        holderName: null,
        holderRole: null,
        linkedMaintenanceJobId: null,
        signedOutAt: null,
        dueBackAt: null,
        status: KeyStatus.IN_OFFICE,
      },
      include: { property: true, branch: true },
    });

    await tx.keyMovementLog.create({
      data: {
        keyRecordId: id,
        action: KeyAction.SIGN_IN,
        holderName: existing.holderName,
        holderRole: existing.holderRole,
        receivedByUserId: ctx.userId,
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: key.branchId,
        actorUserId: ctx.userId,
        action: "key.return",
        entityType: "KeyRecord",
        entityId: id,
        beforeJson: { holderName: existing.holderName },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return key;
  });

  return {
    id: updated.id,
    keyTag: updated.keyTag,
    propertyId: updated.propertyId,
    propertyTitle: updated.property.title,
    branchId: updated.branchId,
    branchName: updated.branch.name,
    keyType: unmapKeyType(updated.keyType),
    holderName: null,
    holderRole: null,
    signedOutAt: null,
    dueBackAt: null,
    status: "In Office",
  };
}
