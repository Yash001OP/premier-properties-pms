import { z } from "zod";
import {
  ApprovalDecision,
  ContractorStatus,
  ContractorTrade,
  LandlordSignoffStatus,
  MaintenanceApprovalType,
  MaintenanceCategory,
  MaintenancePriority,
  MaintenanceStatus,
  UserStatus,
  NotificationCategory,
  NotificationSeverity,
  OrganisedBy,
  PaymentResponsibility,
  Prisma,
} from "@prisma/client";
import * as XLSX from "xlsx";
import { prisma, withTransaction } from "@/server/db/prisma";
import type { AuthContext } from "@/server/auth/session";
import {
  assertBranchAccess,
  assertPermission,
  buildBranchWhereFilter,
  resolveScopedBranchIds,
} from "@/server/authorization/policy";
import { recordAuditLog } from "@/server/audit/audit.service";
import { enqueueEmailNotification } from "@/server/jobs/send-email";
import { BusinessRuleError, NotFoundError } from "@/server/http/errors";
import {
  formatDateOnly,
  formatNullableDateOnly,
  toNumber,
} from "@/server/modules/common/mappers";
import type {
  Contractor,
  MaintenanceJob,
  MaintenancePriority as FrontendPriority,
  MaintenanceStatus as FrontendMaintenanceStatus,
} from "@/types/entities";

// ============================================================================
// DTOs
// ============================================================================

export const createMaintenanceJobSchema = z.object({
  title: z.string().trim().min(2).max(255),
  category: z
    .enum([
      "Plumbing",
      "Electrical",
      "Heating & Gas",
      "Structural",
      "Appliances",
      "General",
      "Boiler repairs",
      "Pest control",
      "Roofing",
      "Window Repairs",
      "Blockage",
    ])
    .default("General"),
  propertyId: z.string().uuid(),
  unitCode: z.string().trim().nullable().optional(),
  unitId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable().optional()),
  branchId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
  inspectionId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable().optional()),
  reportedBy: z.string().trim().default("Staff"),
  contractorId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable().optional()),
  assignedUserId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable().optional()),
  priority: z.enum(["Emergency", "Urgent", "Routine", "Low", "Critical", "High", "Medium"]).default("Routine"),
  status: z
    .enum(["Open", "Assigned", "In Progress", "Awaiting Parts", "Completed", "Cancelled"])
    .default("Open"),
  reportedDate: z.string().optional(),
  scheduledDate: z.string().nullable().optional(),
  scheduledEnd: z.string().nullable().optional(),
  estimatedCost: z.coerce.number().min(0).default(0),
  description: z.string().trim().default(""),
  organisedBy: z.enum(["PP", "LL", "UNASSIGNED"]).default("PP"),
  paymentResponsibility: z
    .enum(["TBC", "PP_PAYS", "LL_PAYS", "DEDUCT_FROM_LL", "TEAM_SORTED"])
    .default("TBC"),
});

export const updateMaintenanceJobSchema = z.object({
  status: z
    .enum(["Open", "Assigned", "In Progress", "Awaiting Parts", "Completed", "Cancelled"])
    .optional(),
  priority: createMaintenanceJobSchema.shape.priority.optional(),
  contractorId: z.string().uuid().nullable().optional(),
  assignedUserId: z.string().uuid().nullable().optional(),
  scheduledDate: z.string().nullable().optional(),
  scheduledEnd: z.string().nullable().optional(),
  estimatedCost: z.coerce.number().min(0).optional(),
  finalInvoiceAmount: z.coerce.number().min(0).nullable().optional(),
  paymentResponsibility: createMaintenanceJobSchema.shape.paymentResponsibility.optional(),
  organisedBy: z.enum(["PP", "LL", "UNASSIGNED"]).optional(),
});

export const addMaintenanceUpdateSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  contentType: z.enum(["Update", "Reply"]).default("Update"),
  parentUpdateId: z.string().uuid().optional().nullable(),
});

export const addMaintenanceQuoteSchema = z.object({
  contractorId: z.string().uuid().optional().nullable(),
  quoteReference: z.string().trim().min(1).max(80).optional(),
  amount: z.coerce.number().positive(),
  notes: z.string().trim().max(1000).optional(),
});

export const recordMaintenanceApprovalSchema = z.object({
  approvalType: z.enum(["LANDLORD_SIGNOFF", "QUOTE_APPROVAL", "INTERNAL_APPROVAL"]),
  decision: z.enum(["APPROVED", "REJECTED", "NOT_REQUIRED"]),
  decisionBy: z.string().trim().optional(),
  quoteId: z.string().uuid().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const createContractorSchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  contactName: z.string().trim().min(2).max(120),
  trade: z
    .enum([
      "Plumbing & Gas",
      "Electrical",
      "General Maintenance",
      "Roofing & Structural",
      "Compliance & Fire",
      "Cleaning & Inventory",
    ])
    .default("General Maintenance"),
  email: z.string().trim().email(),
  phone: z.string().trim().min(3).max(40),
  branchCoverage: z.string().trim().default("All London Branches"),
  hourlyRate: z.coerce.number().min(0).default(65),
  insuranceExpiry: z.string(),
  rating: z.coerce.number().min(0).max(5).default(4.5),
  status: z.enum(["Approved", "Expiring Insurance", "Suspended"]).default("Approved"),
});

// ============================================================================
// Mappers
// ============================================================================

function mapMaintenanceCategory(val: string): MaintenanceCategory {
  const map: Record<string, MaintenanceCategory> = {
    Plumbing: MaintenanceCategory.PLUMBING,
    Electrical: MaintenanceCategory.ELECTRICAL,
    "Heating & Gas": MaintenanceCategory.HEATING_GAS,
    "Boiler repairs": MaintenanceCategory.BOILER_REPAIRS,
    "Pest control": MaintenanceCategory.PEST_CONTROL,
    Roofing: MaintenanceCategory.ROOFING,
    "Window Repairs": MaintenanceCategory.WINDOW_REPAIRS,
    Blockage: MaintenanceCategory.BLOCKAGE,
    Structural: MaintenanceCategory.STRUCTURAL,
    Appliances: MaintenanceCategory.APPLIANCES,
    General: MaintenanceCategory.GENERAL_REPAIRS,
  };
  return map[val] ?? MaintenanceCategory.GENERAL_REPAIRS;
}

function unmapMaintenanceCategory(val: MaintenanceCategory): MaintenanceJob["category"] {
  if (val === MaintenanceCategory.PLUMBING || val === MaintenanceCategory.BLOCKAGE)
    return "Plumbing";
  if (val === MaintenanceCategory.ELECTRICAL) return "Electrical";
  if (
    val === MaintenanceCategory.HEATING_GAS ||
    val === MaintenanceCategory.BOILER_REPAIRS
  )
    return "Heating & Gas";
  if (
    val === MaintenanceCategory.STRUCTURAL ||
    val === MaintenanceCategory.ROOFING ||
    val === MaintenanceCategory.WINDOW_REPAIRS
  )
    return "Structural";
  if (val === MaintenanceCategory.APPLIANCES) return "Appliances";
  return "General";
}

function mapPriority(val: string): MaintenancePriority {
  if (val === "Emergency") return MaintenancePriority.EMERGENCY;
  if (val === "Critical") return MaintenancePriority.CRITICAL;
  if (val === "Urgent") return MaintenancePriority.URGENT;
  if (val === "High") return MaintenancePriority.HIGH;
  if (val === "Medium") return MaintenancePriority.MEDIUM;
  if (val === "Low") return MaintenancePriority.LOW;
  return MaintenancePriority.ROUTINE;
}

function unmapPriority(val: MaintenancePriority): FrontendPriority {
  if (val === MaintenancePriority.EMERGENCY || val === MaintenancePriority.CRITICAL)
    return "Emergency";
  if (val === MaintenancePriority.URGENT || val === MaintenancePriority.HIGH)
    return "Urgent";
  if (val === MaintenancePriority.LOW) return "Low";
  return "Routine";
}

function mapStatus(val: FrontendMaintenanceStatus): MaintenanceStatus {
  if (val === "Assigned") return MaintenanceStatus.ASSIGNED;
  if (val === "In Progress") return MaintenanceStatus.IN_PROGRESS;
  if (val === "Awaiting Parts") return MaintenanceStatus.AWAITING_PARTS;
  if (val === "Completed") return MaintenanceStatus.COMPLETED;
  if (val === "Cancelled") return MaintenanceStatus.CANCELLED;
  return MaintenanceStatus.OPEN;
}

function unmapStatus(val: MaintenanceStatus): FrontendMaintenanceStatus {
  if (val === MaintenanceStatus.ASSIGNED) return "Assigned";
  if (val === MaintenanceStatus.IN_PROGRESS) return "In Progress";
  if (val === MaintenanceStatus.AWAITING_PARTS || val === MaintenanceStatus.AWAITING_INVOICE)
    return "Awaiting Parts";
  if (val === MaintenanceStatus.COMPLETED) return "Completed";
  if (val === MaintenanceStatus.CANCELLED) return "Cancelled";
  return "Open";
}

export { VALID_STATUS_TRANSITIONS, isValidMaintenanceTransition } from "./status-transitions";
import { isValidMaintenanceTransition } from "./status-transitions";

type JobWithRelations = Prisma.MaintenanceJobGetPayload<{
  include: {
    property: true;
    unit: true;
    branch: true;
    contractor: true;
    assignedTo: { select: { id: true; fullName: true; email: true } };
  };
}>;

export function mapMaintenanceJobDto(j: JobWithRelations): MaintenanceJob {
  return {
    id: j.id,
    jobNumber: j.jobNumber,
    title: j.title,
    category: unmapMaintenanceCategory(j.category),
    propertyId: j.propertyId ?? "",
    propertyTitle: j.property?.title ?? "Unmapped Property",
    unitCode: j.unit?.code ?? null,
    branchId: j.branchId,
    branchName: j.branch.name,
    reportedBy: j.reportedBy,
    contractorId: j.contractorId,
    contractorName: j.contractor?.companyName ?? null,
    assignedUserId: j.assignedUserId,
    assignedUserName: j.assignedTo?.fullName ?? null,
    priority: unmapPriority(j.priority),
    status: unmapStatus(j.status),
    reportedDate: formatDateOnly(j.reportedAt ?? j.createdAt),
    scheduledDate: formatNullableDateOnly(j.scheduledStart),
    estimatedCost: toNumber(j.estimatedCost),
    description: j.description,
  };
}

// ============================================================================
// Service Functions
// ============================================================================

export async function listMaintenanceJobs(
  ctx: AuthContext,
  filters: { branchId?: string; propertyId?: string; status?: string; priority?: string } = {}
): Promise<MaintenanceJob[]> {
  assertPermission(ctx, "maintenance:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);

  const rows = await prisma.maintenanceJob.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      ...branchWhere,
      ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
      ...(filters.status
        ? { status: mapStatus(filters.status as FrontendMaintenanceStatus) }
        : {}),
      ...(filters.priority ? { priority: mapPriority(filters.priority) } : {}),
    },
    include: {
      property: true,
      unit: true,
      branch: true,
      contractor: true,
      assignedTo: { select: { id: true, fullName: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return rows.map(mapMaintenanceJobDto);
}

export async function listAssignableStaff(
  ctx: AuthContext,
  branchId?: string
): Promise<
  Array<{
    id: string;
    name: string;
    email: string;
    phone: string;
    roleLabel: string;
    branchName: string;
  }>
> {
  assertPermission(ctx, "maintenance:view");
  const scoped = resolveScopedBranchIds(ctx, branchId);
  const users = await prisma.user.findMany({
    where: {
      companyId: ctx.companyId,
      deletedAt: null,
      status: { in: [UserStatus.ACTIVE, UserStatus.ON_LEAVE] },
      ...(scoped ? { userBranches: { some: { branchId: { in: scoped } } } } : {}),
    },
    include: {
      userRoles: { include: { role: true } },
      userBranches: { include: { branch: true } },
    },
    orderBy: { fullName: "asc" },
  });

  return users.map((user) => {
    const primaryRole = user.userRoles[0];
    const primaryBranch =
      user.userBranches.find((ub) => ub.isPrimary) ?? user.userBranches[0];
    return {
      id: user.id,
      name: user.fullName,
      email: user.email,
      phone: user.phone,
      roleLabel: primaryRole?.role.name ?? "Staff",
      branchName: primaryBranch?.branch.name ?? "All Branches",
    };
  });
}

export async function getMaintenanceJobDetail(ctx: AuthContext, id: string) {
  assertPermission(ctx, "maintenance:view");
  const job = await prisma.maintenanceJob.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
    include: {
      property: true,
      unit: true,
      branch: true,
      landlord: true,
      contractor: true,
      assignedTo: { select: { id: true, fullName: true, email: true } },
      updates: { orderBy: { createdAt: "asc" } },
      quotes: { include: { contractor: true }, orderBy: { receivedAt: "desc" } },
      approvals: { orderBy: { requestedAt: "desc" } },
      attachments: { include: { document: true } },
    },
  });
  if (!job) throw new NotFoundError("Maintenance job");
  assertBranchAccess(ctx, job.branchId);
  return {
    ...mapMaintenanceJobDto(job),
    updates: job.updates,
    quotes: job.quotes,
    approvals: job.approvals,
    attachments: job.attachments,
    landlordSignoffStatus: job.landlordSignoffStatus,
    paymentResponsibility: job.paymentResponsibility,
    organisedBy: job.organisedBy,
  };
}

export async function createMaintenanceJob(
  ctx: AuthContext,
  input: z.infer<typeof createMaintenanceJobSchema>,
  requestId: string
): Promise<MaintenanceJob> {
  assertPermission(ctx, "maintenance:write");

  const property = await prisma.property.findFirst({
    where: { id: input.propertyId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!property) throw new NotFoundError("Property");
  assertBranchAccess(ctx, property.branchId);

  const count = await prisma.maintenanceJob.count({ where: { companyId: ctx.companyId } });
  const jobNumber = `JOB-${4401 + count}`;

  const priority = mapPriority(input.priority);
  const created = await withTransaction(async (tx) => {
    const job = await tx.maintenanceJob.create({
      data: {
        companyId: ctx.companyId,
        branchId: property.branchId,
        propertyId: property.id,
        unitId: input.unitId ?? null,
        landlordId: property.landlordId,
        inspectionId: input.inspectionId ?? null,
        contractorId: input.contractorId ?? null,
        assignedUserId: input.assignedUserId ?? null,
        jobNumber,
        title: input.title,
        description: input.description,
        reportedBy: input.reportedBy,
        reportedAt: input.reportedDate ? new Date(input.reportedDate) : new Date(),
        category: mapMaintenanceCategory(input.category),
        priority,
        status: mapStatus(input.status),
        scheduledStart: input.scheduledDate ? new Date(input.scheduledDate) : null,
        scheduledEnd: input.scheduledEnd ? new Date(input.scheduledEnd) : null,
        organisedBy: input.organisedBy as OrganisedBy,
        paymentResponsibility: input.paymentResponsibility as PaymentResponsibility,
        estimatedCost: input.estimatedCost,
      },
      include: {
        property: true,
        unit: true,
        branch: true,
        contractor: true,
        assignedTo: { select: { id: true, fullName: true, email: true } },
      },
    });

    await tx.property.update({
      where: { id: property.id },
      data: { hasRepair: true },
    });

    if (priority === MaintenancePriority.EMERGENCY || priority === MaintenancePriority.CRITICAL) {
      await tx.notification.create({
        data: {
          companyId: ctx.companyId,
          branchId: property.branchId,
          title: `Emergency Maintenance Logged: ${jobNumber}`,
          message: `${input.title} at ${property.title}`,
          category: NotificationCategory.MAINTENANCE,
          severity: NotificationSeverity.CRITICAL,
          href: "/maintenance",
          relatedEntityType: "MaintenanceJob",
          relatedEntityId: job.id,
        },
      });
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: property.branchId,
        actorUserId: ctx.userId,
        action: "maintenance.create",
        entityType: "MaintenanceJob",
        entityId: job.id,
        afterJson: { jobNumber, title: job.title, priority: job.priority },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return job;
  });

  if (created.assignedUserId) {
    const assignee = await prisma.user.findUnique({
      where: { id: created.assignedUserId },
      select: { email: true },
    });
    await enqueueEmailNotification({
      companyId: ctx.companyId,
      branchId: created.branchId,
      userId: created.assignedUserId,
      toEmail: assignee?.email ?? null,
      templateCode: "MAINTENANCE_ASSIGNMENT",
      title: `Maintenance job assigned: ${created.jobNumber}`,
      message: `${created.title} at ${created.property?.title ?? "property"}`,
      category: "MAINTENANCE",
      href: "/maintenance",
      relatedEntityType: "MaintenanceJob",
      relatedEntityId: created.id,
    });
  }

  return mapMaintenanceJobDto(created);
}

export async function updateMaintenanceJob(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updateMaintenanceJobSchema>,
  requestId: string
): Promise<MaintenanceJob> {
  assertPermission(ctx, "maintenance:write");
  const existing = await prisma.maintenanceJob.findFirst({
    where: { id, companyId: ctx.companyId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError("Maintenance job");
  assertBranchAccess(ctx, existing.branchId);

  let nextStatus = existing.status;
  if (input.status) {
    nextStatus = mapStatus(input.status);
    if (!isValidMaintenanceTransition(existing.status, nextStatus)) {
      throw new BusinessRuleError(
        `Invalid status transition from ${existing.status} to ${nextStatus}`
      );
    }
  }

  const updated = await withTransaction(async (tx) => {
    const job = await tx.maintenanceJob.update({
      where: { id },
      data: {
        ...(input.status ? { status: nextStatus } : {}),
        ...(nextStatus === MaintenanceStatus.COMPLETED && !existing.completedAt
          ? { completedAt: new Date() }
          : {}),
        ...(input.priority ? { priority: mapPriority(input.priority) } : {}),
        ...(input.contractorId !== undefined ? { contractorId: input.contractorId } : {}),
        ...(input.assignedUserId !== undefined ? { assignedUserId: input.assignedUserId } : {}),
        ...(input.scheduledDate !== undefined
          ? { scheduledStart: input.scheduledDate ? new Date(input.scheduledDate) : null }
          : {}),
        ...(input.scheduledEnd !== undefined
          ? { scheduledEnd: input.scheduledEnd ? new Date(input.scheduledEnd) : null }
          : {}),
        ...(input.estimatedCost !== undefined ? { estimatedCost: input.estimatedCost } : {}),
        ...(input.finalInvoiceAmount !== undefined
          ? { finalInvoiceAmount: input.finalInvoiceAmount }
          : {}),
        ...(input.paymentResponsibility
          ? { paymentResponsibility: input.paymentResponsibility as PaymentResponsibility }
          : {}),
        ...(input.organisedBy ? { organisedBy: input.organisedBy as OrganisedBy } : {}),
      },
      include: {
        property: true,
        unit: true,
        branch: true,
        contractor: true,
        assignedTo: { select: { id: true, fullName: true, email: true } },
      },
    });

    if (existing.propertyId && (nextStatus === "COMPLETED" || nextStatus === "CANCELLED")) {
      const remainingOpen = await tx.maintenanceJob.count({
        where: {
          propertyId: existing.propertyId,
          deletedAt: null,
          status: { notIn: ["COMPLETED", "CANCELLED"] },
        },
      });
      await tx.property.update({
        where: { id: existing.propertyId },
        data: { hasRepair: remainingOpen > 0 },
      });
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: existing.branchId,
        actorUserId: ctx.userId,
        action: "maintenance.update",
        entityType: "MaintenanceJob",
        entityId: id,
        beforeJson: { status: existing.status, contractorId: existing.contractorId },
        afterJson: input,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return job;
  });

  return mapMaintenanceJobDto(updated);
}

export async function addMaintenanceUpdate(
  ctx: AuthContext,
  jobId: string,
  input: z.infer<typeof addMaintenanceUpdateSchema>,
  requestId: string
) {
  assertPermission(ctx, "maintenance:write");
  const job = await prisma.maintenanceJob.findFirst({
    where: { id: jobId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!job) throw new NotFoundError("Maintenance job");
  assertBranchAccess(ctx, job.branchId);

  const created = await withTransaction(async (tx) => {
    const update = await tx.maintenanceUpdate.create({
      data: {
        maintenanceJobId: jobId,
        authorUserId: ctx.userId,
        authorNameSnapshot: ctx.fullName,
        contentType: input.contentType,
        content: input.content,
        parentUpdateId: input.parentUpdateId ?? null,
      },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: job.branchId,
        actorUserId: ctx.userId,
        action: "maintenance.update_posted",
        entityType: "MaintenanceUpdate",
        entityId: update.id,
        afterJson: { jobId, contentType: input.contentType },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return update;
  });

  return created;
}

export async function listMaintenanceUpdates(ctx: AuthContext, jobId: string) {
  assertPermission(ctx, "maintenance:view");
  const job = await prisma.maintenanceJob.findFirst({
    where: { id: jobId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!job) throw new NotFoundError("Maintenance job");
  assertBranchAccess(ctx, job.branchId);
  return prisma.maintenanceUpdate.findMany({
    where: { maintenanceJobId: jobId },
    orderBy: { createdAt: "asc" },
  });
}

export async function addMaintenanceQuote(
  ctx: AuthContext,
  jobId: string,
  input: z.infer<typeof addMaintenanceQuoteSchema>,
  requestId: string
) {
  assertPermission(ctx, "maintenance:write");
  const job = await prisma.maintenanceJob.findFirst({
    where: { id: jobId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!job) throw new NotFoundError("Maintenance job");
  assertBranchAccess(ctx, job.branchId);

  const quoteReference =
    input.quoteReference ?? `QT-${job.jobNumber}-${Date.now().toString().slice(-4)}`;

  return withTransaction(async (tx) => {
    const quote = await tx.maintenanceQuote.create({
      data: {
        maintenanceJobId: jobId,
        contractorId: input.contractorId ?? job.contractorId,
        quoteReference,
        amount: input.amount,
        notes: input.notes ?? null,
      },
    });
    await tx.maintenanceJob.update({
      where: { id: jobId },
      data: { quoteAmount: input.amount, estimatedCost: input.amount },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: job.branchId,
        actorUserId: ctx.userId,
        action: "maintenance.quote_added",
        entityType: "MaintenanceQuote",
        entityId: quote.id,
        afterJson: { jobId, amount: input.amount, quoteReference },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return quote;
  });
}

export async function recordMaintenanceApproval(
  ctx: AuthContext,
  jobId: string,
  input: z.infer<typeof recordMaintenanceApprovalSchema>,
  requestId: string
) {
  assertPermission(ctx, "maintenance:approve");
  const job = await prisma.maintenanceJob.findFirst({
    where: { id: jobId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!job) throw new NotFoundError("Maintenance job");
  assertBranchAccess(ctx, job.branchId);

  const approval = await withTransaction(async (tx) => {
    const approval = await tx.maintenanceApproval.create({
      data: {
        maintenanceJobId: jobId,
        approvalType: input.approvalType as MaintenanceApprovalType,
        decidedAt: new Date(),
        decision: input.decision as ApprovalDecision,
        decisionBy: input.decisionBy ?? ctx.fullName,
        notes: input.notes ?? null,
      },
    });

    if (input.approvalType === "LANDLORD_SIGNOFF") {
      await tx.maintenanceJob.update({
        where: { id: jobId },
        data: {
          landlordSignoffStatus:
            input.decision === "APPROVED"
              ? LandlordSignoffStatus.APPROVED
              : input.decision === "REJECTED"
              ? LandlordSignoffStatus.REJECTED
              : LandlordSignoffStatus.NOT_REQUIRED,
        },
      });
    }

    if (input.quoteId) {
      await tx.maintenanceQuote.update({
        where: { id: input.quoteId },
        data: {
          status: input.decision === "APPROVED" ? "APPROVED" : "REJECTED",
          approvedAt: input.decision === "APPROVED" ? new Date() : null,
          approvedByUserId: ctx.userId,
        },
      });
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: job.branchId,
        actorUserId: ctx.userId,
        action: "maintenance.approval_recorded",
        entityType: "MaintenanceApproval",
        entityId: approval.id,
        afterJson: { jobId, approvalType: input.approvalType, decision: input.decision },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return approval;
  });

  await enqueueEmailNotification({
    companyId: ctx.companyId,
    branchId: job.branchId,
    templateCode: "MAINTENANCE_APPROVAL",
    title: `Maintenance approval ${input.decision.toLowerCase()}`,
    message: `${input.approvalType} recorded for job ${job.jobNumber}.`,
    category: "MAINTENANCE",
    href: "/maintenance",
    relatedEntityType: "MaintenanceJob",
    relatedEntityId: job.id,
  });

  return approval;
}

export async function exportMaintenanceJobsXlsx(
  ctx: AuthContext,
  filters: { branchId?: string; status?: string } = {}
): Promise<Buffer> {
  assertPermission(ctx, "maintenance:view");
  const jobs = await listMaintenanceJobs(ctx, filters);
  const rows = jobs.map((j) => ({
    "Job Number": j.jobNumber,
    "Property": j.propertyTitle,
    "Branch": j.branchName,
    "Maintenance Task": j.title,
    "Category": j.category,
    "Priority": j.priority,
    "Assigned Contractor": j.contractorName ?? "Unassigned",
    "Reported Date": j.reportedDate,
    "Scheduled Date": j.scheduledDate ?? "",
    "Estimated Cost (£)": j.estimatedCost,
    "Status": j.status,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, "Maintenance Tasks");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export async function listContractors(ctx: AuthContext): Promise<Contractor[]> {
  assertPermission(ctx, "maintenance:view");
  const rows = await prisma.contractor.findMany({
    where: { companyId: ctx.companyId, deletedAt: null },
    include: {
      _count: {
        select: {
          maintenanceJobs: {
            where: { deletedAt: null, status: { notIn: ["COMPLETED", "CANCELLED"] } },
          },
        },
      },
    },
    orderBy: { companyName: "asc" },
  });

  const tradeUnmap: Record<ContractorTrade, Contractor["trade"]> = {
    PLUMBING_GAS: "Plumbing & Gas",
    ELECTRICAL: "Electrical",
    GENERAL_MAINTENANCE: "General Maintenance",
    ROOFING_STRUCTURAL: "Roofing & Structural",
    COMPLIANCE_FIRE: "Compliance & Fire",
    CLEANING_INVENTORY: "Cleaning & Inventory",
  };
  const statusUnmap: Record<ContractorStatus, Contractor["status"]> = {
    APPROVED: "Approved",
    EXPIRING_INSURANCE: "Expiring Insurance",
    SUSPENDED: "Suspended",
  };

  return rows.map((c) => ({
    id: c.id,
    code: c.code,
    companyName: c.companyName,
    contactName: c.contactName,
    trade: tradeUnmap[c.trade],
    email: c.email,
    phone: c.phone,
    branchCoverage: c.branchCoverage,
    hourlyRate: toNumber(c.hourlyRate),
    insuranceExpiry: formatDateOnly(c.insuranceExpiry),
    rating: toNumber(c.rating),
    activeJobs: c._count.maintenanceJobs,
    status: statusUnmap[c.status],
  }));
}

export async function createContractor(
  ctx: AuthContext,
  input: z.infer<typeof createContractorSchema>,
  requestId: string
): Promise<Contractor> {
  assertPermission(ctx, "maintenance:write");
  const count = await prisma.contractor.count({ where: { companyId: ctx.companyId } });
  const code = `VND-${String(count + 1).padStart(2, "0")}`;

  const tradeMap: Record<Contractor["trade"], ContractorTrade> = {
    "Plumbing & Gas": ContractorTrade.PLUMBING_GAS,
    Electrical: ContractorTrade.ELECTRICAL,
    "General Maintenance": ContractorTrade.GENERAL_MAINTENANCE,
    "Roofing & Structural": ContractorTrade.ROOFING_STRUCTURAL,
    "Compliance & Fire": ContractorTrade.COMPLIANCE_FIRE,
    "Cleaning & Inventory": ContractorTrade.CLEANING_INVENTORY,
  };
  const statusMap: Record<Contractor["status"], ContractorStatus> = {
    Approved: ContractorStatus.APPROVED,
    "Expiring Insurance": ContractorStatus.EXPIRING_INSURANCE,
    Suspended: ContractorStatus.SUSPENDED,
  };

  const created = await withTransaction(async (tx) => {
    const contractor = await tx.contractor.create({
      data: {
        companyId: ctx.companyId,
        code,
        companyName: input.companyName,
        contactName: input.contactName,
        trade: tradeMap[input.trade],
        email: input.email.toLowerCase(),
        phone: input.phone,
        branchCoverage: input.branchCoverage,
        hourlyRate: input.hourlyRate,
        insuranceExpiry: new Date(input.insuranceExpiry),
        rating: input.rating,
        status: statusMap[input.status],
      },
    });
    await recordAuditLog(
      {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "contractor.create",
        entityType: "Contractor",
        entityId: contractor.id,
        afterJson: { code, companyName: input.companyName },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
    return contractor;
  });

  return {
    id: created.id,
    code: created.code,
    companyName: created.companyName,
    contactName: created.contactName,
    trade: input.trade,
    email: created.email,
    phone: created.phone,
    branchCoverage: created.branchCoverage,
    hourlyRate: toNumber(created.hourlyRate),
    insuranceExpiry: formatDateOnly(created.insuranceExpiry),
    rating: toNumber(created.rating),
    activeJobs: 0,
    status: input.status,
  };
}
