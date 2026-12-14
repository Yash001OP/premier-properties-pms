import { z } from "zod";
import {
  ExpenseCategory,
  ExpenseStatus,
  InvoiceStatus,
  InvoiceType,
  LedgerTransactionType,
  NotificationCategory,
  NotificationSeverity,
  PayerType,
  PaymentMethod,
  PaymentRecordStatus,
  PayoutStatus,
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
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
} from "@/server/http/errors";
import { formatDateOnly, formatNullableDateOnly, toNumber } from "@/server/modules/common/mappers";
import {
  assertCanApprovePayout,
  assertPayoutVersionMatch,
} from "@/server/modules/finance/payout-rules";
import type {
  ExpenseRecord,
  LandlordPayout,
  PaymentStatus,
  RentIncomeRecord,
} from "@/types/entities";

// ============================================================================
// DTOs
// ============================================================================

export const createInvoiceSchema = z.object({
  propertyId: z.string().uuid(),
  unitId: z.string().uuid().optional().nullable(),
  leaseId: z.string().uuid().optional().nullable(),
  tenantId: z.string().uuid().optional().nullable(),
  landlordId: z.string().uuid().optional().nullable(),
  invoiceType: z
    .enum(["RENT", "COUNCIL_CHARGE", "DEPOSIT", "FEE", "MAINTENANCE_RECHARGE"])
    .default("RENT"),
  payerType: z.enum(["Tenant", "Council", "Landlord"]).default("Tenant"),
  payerName: z.string().trim().min(2).max(160),
  dueDate: z.string(),
  periodStart: z.string().optional().nullable(),
  periodEnd: z.string().optional().nullable(),
  paymentMethod: z
    .enum(["Bank Transfer", "Direct Debit", "Council BACS", "Standing Order"])
    .default("Bank Transfer"),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1),
        quantity: z.coerce.number().positive().default(1),
        unitPrice: z.coerce.number().min(0),
        taxRate: z.coerce.number().min(0).max(100).default(0),
        accountCode: z.string().optional(),
      })
    )
    .min(1),
});

export const recordPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  payerType: z.enum(["Tenant", "Council", "Landlord"]).default("Tenant"),
  payerId: z.string().uuid().optional().nullable(),
  payerName: z.string().trim().optional(),
  method: z
    .enum(["Bank Transfer", "Direct Debit", "Council BACS", "Standing Order", "Card", "Cash"])
    .default("Bank Transfer"),
  externalReference: z.string().trim().max(120).optional().nullable(),
  idempotencyKey: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().uuid(),
        allocatedAmount: z.coerce.number().positive(),
      })
    )
    .min(1),
});

export const recordSingleInvoicePaymentSchema = z.object({
  amountPaid: z.coerce.number().positive(),
  method: z
    .enum(["Bank Transfer", "Direct Debit", "Council BACS", "Standing Order", "Card", "Cash"])
    .optional(),
  externalReference: z.string().trim().optional(),
  idempotencyKey: z.string().trim().optional(),
});

export const updatePayoutStatusSchema = z.object({
  status: z.enum(["Scheduled", "Processing", "Paid", "On Hold"]),
  expectedVersion: z.coerce.number().int().positive().optional(),
  expectedUpdatedAt: z.string().optional(),
  notes: z.string().trim().max(500).optional(),
});

export const approvePayoutSchema = z.object({
  expectedVersion: z.coerce.number().int().positive(),
  notes: z.string().trim().max(500).optional(),
});

export const createExpenseSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  maintenanceJobId: z.string().uuid().optional().nullable(),
  contractorId: z.string().uuid().optional().nullable(),
  branchId: z.string().uuid(),
  category: z.enum([
    "Maintenance",
    "Compliance",
    "Utilities",
    "Insurance",
    "Council Tax",
    "Legal",
  ]),
  vendorName: z.string().trim().min(2).max(160),
  date: z.string(),
  amount: z.coerce.number().positive(),
  rechargeableToLandlord: z.boolean().default(false),
  description: z.string().trim().min(2).max(500),
});

export const updateExpenseStatusSchema = z.object({
  status: z.enum(["Approved", "Pending Approval", "Paid", "Rejected"]),
  expectedUpdatedAt: z.string().optional(),
  notes: z.string().trim().max(500).optional(),
});

export const createPayoutSchema = z.object({
  landlordId: z.string().uuid(),
  propertyId: z.string().uuid().optional().nullable(),
  branchId: z.string().uuid(),
  period: z.string().trim().min(2).max(80),
  periodStart: z.string(),
  periodEnd: z.string(),
  grossRent: z.coerce.number().positive(),
  managementFee: z.coerce.number().min(0),
  maintenanceDeductions: z.coerce.number().min(0).default(0),
  scheduledDate: z.string(),
  notes: z.string().trim().max(500).optional().nullable(),
});

// ============================================================================
// Mappers
// ============================================================================

function mapPaymentMethod(val: string): PaymentMethod {
  if (val === "Direct Debit") return PaymentMethod.DIRECT_DEBIT;
  if (val === "Council BACS") return PaymentMethod.COUNCIL_BACS;
  if (val === "Standing Order") return PaymentMethod.STANDING_ORDER;
  if (val === "Card") return PaymentMethod.CARD;
  if (val === "Cash") return PaymentMethod.CASH;
  return PaymentMethod.BANK_TRANSFER;
}

function unmapPaymentMethod(val: PaymentMethod): RentIncomeRecord["paymentMethod"] {
  if (val === PaymentMethod.DIRECT_DEBIT) return "Direct Debit";
  if (val === PaymentMethod.COUNCIL_BACS) return "Council BACS";
  if (val === PaymentMethod.STANDING_ORDER) return "Standing Order";
  return "Bank Transfer";
}

function unmapInvoiceStatus(val: InvoiceStatus): PaymentStatus {
  if (val === InvoiceStatus.PAID) return "Paid";
  if (val === InvoiceStatus.PARTIAL) return "Partial";
  if (val === InvoiceStatus.OVERDUE) return "Overdue";
  return "Pending";
}

function mapPayoutStatus(val: LandlordPayout["status"]): PayoutStatus {
  if (val === "Processing") return PayoutStatus.PROCESSING;
  if (val === "Paid") return PayoutStatus.PAID;
  if (val === "On Hold") return PayoutStatus.ON_HOLD;
  return PayoutStatus.SCHEDULED;
}

function unmapPayoutStatus(val: PayoutStatus): LandlordPayout["status"] {
  if (val === PayoutStatus.PROCESSING) return "Processing";
  if (val === PayoutStatus.PAID) return "Paid";
  if (val === PayoutStatus.ON_HOLD) return "On Hold";
  return "Scheduled";
}

function mapExpenseCategory(val: ExpenseRecord["category"]): ExpenseCategory {
  if (val === "Compliance") return ExpenseCategory.COMPLIANCE;
  if (val === "Utilities") return ExpenseCategory.UTILITIES;
  if (val === "Insurance") return ExpenseCategory.INSURANCE;
  if (val === "Council Tax") return ExpenseCategory.COUNCIL_TAX;
  if (val === "Legal") return ExpenseCategory.LEGAL;
  return ExpenseCategory.MAINTENANCE;
}

function unmapExpenseCategory(val: ExpenseCategory): ExpenseRecord["category"] {
  if (val === ExpenseCategory.COMPLIANCE) return "Compliance";
  if (val === ExpenseCategory.UTILITIES) return "Utilities";
  if (val === ExpenseCategory.INSURANCE) return "Insurance";
  if (val === ExpenseCategory.COUNCIL_TAX) return "Council Tax";
  if (val === ExpenseCategory.LEGAL) return "Legal";
  return "Maintenance";
}

function mapExpenseStatus(val: ExpenseRecord["status"]): ExpenseStatus {
  if (val === "Approved") return ExpenseStatus.APPROVED;
  if (val === "Paid") return ExpenseStatus.PAID;
  if (val === "Rejected") return ExpenseStatus.REJECTED;
  return ExpenseStatus.PENDING_APPROVAL;
}

function unmapExpenseStatus(val: ExpenseStatus): ExpenseRecord["status"] {
  if (val === ExpenseStatus.APPROVED) return "Approved";
  if (val === ExpenseStatus.PAID) return "Paid";
  if (val === ExpenseStatus.REJECTED) return "Rejected";
  return "Pending Approval";
}

function mapPayoutDto(
  p: Prisma.LandlordPayoutGetPayload<{ include: { landlord: true } }>
): LandlordPayout {
  return {
    id: p.id,
    reference: p.reference,
    landlordId: p.landlordId,
    landlordName: p.landlord.name,
    branchId: p.branchId,
    period: p.period,
    grossRent: toNumber(p.grossAmount),
    managementFee: toNumber(p.managementFee),
    maintenanceDeductions: toNumber(p.deductions),
    netPayout: toNumber(p.netAmount),
    scheduledDate: formatDateOnly(p.scheduledDate),
    status: unmapPayoutStatus(p.status),
    version: p.version,
    updatedAt: p.updatedAt.toISOString(),
    preparedByUserId: p.preparedByUserId,
    approvedByUserId: p.approvedByUserId,
  };
}

function mapExpenseDto(
  e: Prisma.ExpenseGetPayload<{ include: { property: true } }>
): ExpenseRecord {
  return {
    id: e.id,
    reference: e.reference,
    propertyId: e.propertyId ?? "",
    propertyTitle: e.property?.title ?? "Portfolio / General",
    maintenanceJobId: e.maintenanceJobId,
    branchId: e.branchId,
    category: unmapExpenseCategory(e.category),
    vendorName: e.vendorName,
    date: formatDateOnly(e.incurredAt),
    amount: toNumber(e.amount),
    rechargeableToLandlord: e.rechargeableToLandlord,
    status: unmapExpenseStatus(e.status),
    description: e.description,
    updatedAt: e.updatedAt.toISOString(),
  };
}

type InvoiceWithRelations = Prisma.InvoiceGetPayload<{
  include: { property: true; unit: true; tenant: true };
}>;

export function mapRentIncomeDto(inv: InvoiceWithRelations): RentIncomeRecord {
  return {
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    propertyId: inv.propertyId,
    propertyTitle: inv.property.title,
    unitCode: inv.unit?.code ?? "WHOLE",
    tenantName: inv.tenant?.fullName ?? inv.payerName,
    payerType: inv.payerType === PayerType.COUNCIL ? "Council" : "Tenant",
    branchId: inv.branchId,
    dueDate: formatDateOnly(inv.dueDate),
    paidDate: formatNullableDateOnly(inv.paidDate),
    amountDue: toNumber(inv.total),
    amountPaid: toNumber(inv.amountPaid),
    paymentMethod: unmapPaymentMethod(inv.paymentMethod),
    status: unmapInvoiceStatus(inv.status),
  };
}

// ============================================================================
// Service Functions
// ============================================================================

export async function listRentIncome(
  ctx: AuthContext,
  filters: { branchId?: string; propertyId?: string; status?: string } = {}
): Promise<RentIncomeRecord[]> {
  assertPermission(ctx, "finance:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);

  const rows = await prisma.invoice.findMany({
    where: {
      companyId: ctx.companyId,
      ...branchWhere,
      ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
      ...(filters.status ? { status: filters.status as InvoiceStatus } : {}),
    },
    include: { property: true, unit: true, tenant: true },
    orderBy: { dueDate: "desc" },
  });

  return rows.map(mapRentIncomeDto);
}

export async function createInvoice(
  ctx: AuthContext,
  input: z.infer<typeof createInvoiceSchema>,
  requestId: string
): Promise<RentIncomeRecord> {
  assertPermission(ctx, "finance:write");
  const property = await prisma.property.findFirst({
    where: { id: input.propertyId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!property) throw new NotFoundError("Property");
  assertBranchAccess(ctx, property.branchId);

  let subtotal = 0;
  let taxTotal = 0;
  const computedItems = input.items.map((item) => {
    const lineNet = item.quantity * item.unitPrice;
    const lineTax = (lineNet * item.taxRate) / 100;
    subtotal += lineNet;
    taxTotal += lineTax;
    return {
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      taxRate: item.taxRate,
      lineTotal: lineNet + lineTax,
      accountCode: item.accountCode ?? null,
    };
  });
  const total = subtotal + taxTotal;
  const count = await prisma.invoice.count({ where: { companyId: ctx.companyId } });
  const invoiceNumber = `INV-2026-${String(1201 + count)}`;

  const payerType =
    input.payerType === "Council"
      ? PayerType.COUNCIL
      : input.payerType === "Landlord"
      ? PayerType.LANDLORD
      : PayerType.TENANT;

  const created = await withTransaction(async (tx) => {
    const inv = await tx.invoice.create({
      data: {
        companyId: ctx.companyId,
        branchId: property.branchId,
        propertyId: property.id,
        unitId: input.unitId ?? null,
        leaseId: input.leaseId ?? null,
        tenantId: input.tenantId ?? null,
        landlordId: input.landlordId ?? property.landlordId,
        invoiceNumber,
        invoiceType: input.invoiceType as InvoiceType,
        payerType,
        payerName: input.payerName,
        periodStart: input.periodStart ? new Date(input.periodStart) : null,
        periodEnd: input.periodEnd ? new Date(input.periodEnd) : null,
        dueDate: new Date(input.dueDate),
        currency: "GBP",
        subtotal,
        taxTotal,
        total,
        amountPaid: 0,
        paymentMethod: mapPaymentMethod(input.paymentMethod),
        status:
          payerType === PayerType.COUNCIL
            ? InvoiceStatus.AWAITING_COUNCIL
            : InvoiceStatus.PENDING,
        items: { create: computedItems },
      },
      include: { property: true, unit: true, tenant: true },
    });

    await tx.financialTransaction.create({
      data: {
        companyId: ctx.companyId,
        branchId: property.branchId,
        transactionType: LedgerTransactionType.INVOICE_ISSUED,
        sourceType: "Invoice",
        sourceId: inv.id,
        debitAmount: total,
        creditAmount: 0,
        currency: "GBP",
        description: `Issued ${inv.invoiceNumber} to ${inv.payerName}`,
        createdByUserId: ctx.userId,
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: property.branchId,
        actorUserId: ctx.userId,
        action: "invoice.create",
        entityType: "Invoice",
        entityId: inv.id,
        afterJson: { invoiceNumber: inv.invoiceNumber, total },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return inv;
  });

  return mapRentIncomeDto(created);
}

/**
 * Transaction-safe multi-invoice or single-invoice payment recording with idempotency
 * and immutable FinancialTransaction ledger entry (Blueprint Section 11.3).
 */
export async function recordPayment(
  ctx: AuthContext,
  input: z.infer<typeof recordPaymentSchema>,
  requestId: string
) {
  assertPermission(ctx, "finance:write");

  if (input.idempotencyKey) {
    const existing = await prisma.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { allocations: { include: { invoice: { include: { property: true, unit: true, tenant: true } } } } },
    });
    if (existing) {
      return {
        payment: existing,
        invoices: existing.allocations.map((a) => mapRentIncomeDto(a.invoice)),
        idempotentReplay: true,
      };
    }
  }

  const allocatedSum = input.allocations.reduce((acc, a) => acc + a.allocatedAmount, 0);
  if (allocatedSum > input.amount + 0.001) {
    throw new BusinessRuleError(
      `Allocated total (£${allocatedSum.toFixed(2)}) cannot exceed payment amount (£${input.amount.toFixed(2)})`
    );
  }

  const result = await withTransaction(async (tx) => {
    const invoices = await tx.invoice.findMany({
      where: {
        id: { in: input.allocations.map((a) => a.invoiceId) },
        companyId: ctx.companyId,
      },
      include: { property: true, unit: true, tenant: true },
    });

    if (invoices.length !== input.allocations.length) {
      throw new NotFoundError("One or more referenced invoices");
    }

    const primaryBranchId = invoices[0].branchId;
    for (const inv of invoices) {
      assertBranchAccess(ctx, inv.branchId);
    }

    const paymentCount = await tx.payment.count({ where: { companyId: ctx.companyId } });
    const paymentReference = `RCP-${new Date().getFullYear()}-${String(1001 + paymentCount)}`;

    const payment = await tx.payment.create({
      data: {
        companyId: ctx.companyId,
        branchId: primaryBranchId,
        paymentReference,
        payerType:
          input.payerType === "Council"
            ? PayerType.COUNCIL
            : input.payerType === "Landlord"
            ? PayerType.LANDLORD
            : PayerType.TENANT,
        payerId: input.payerId ?? null,
        payerName: input.payerName ?? invoices[0].payerName,
        amount: input.amount,
        currency: "GBP",
        method: mapPaymentMethod(input.method),
        externalReference: input.externalReference ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        status: PaymentRecordStatus.RECORDED,
        recordedByUserId: ctx.userId,
        notes: input.notes ?? null,
      },
    });

    const updatedInvoices: RentIncomeRecord[] = [];
    for (const alloc of input.allocations) {
      const inv = invoices.find((i) => i.id === alloc.invoiceId)!;
      const total = toNumber(inv.total);
      const alreadyPaid = toNumber(inv.amountPaid);
      const outstanding = Math.max(0, total - alreadyPaid);

      if (alloc.allocatedAmount > outstanding + 0.001) {
        throw new BusinessRuleError(
          `Allocation (£${alloc.allocatedAmount.toFixed(2)}) exceeds outstanding balance (£${outstanding.toFixed(2)}) on ${inv.invoiceNumber}`
        );
      }

      await tx.paymentAllocation.create({
        data: {
          paymentId: payment.id,
          invoiceId: inv.id,
          allocatedAmount: alloc.allocatedAmount,
        },
      });

      const nextPaid = Math.min(total, alreadyPaid + alloc.allocatedAmount);
      const nextStatus: InvoiceStatus =
        nextPaid >= total - 0.001 ? InvoiceStatus.PAID : InvoiceStatus.PARTIAL;

      const updatedInv = await tx.invoice.update({
        where: { id: inv.id },
        data: {
          amountPaid: nextPaid,
          status: nextStatus,
          paidDate: new Date(),
        },
        include: { property: true, unit: true, tenant: true },
      });
      updatedInvoices.push(mapRentIncomeDto(updatedInv));
    }

    await tx.financialTransaction.create({
      data: {
        companyId: ctx.companyId,
        branchId: primaryBranchId,
        transactionType: LedgerTransactionType.PAYMENT_RECEIVED,
        sourceType: "Payment",
        sourceId: payment.id,
        debitAmount: 0,
        creditAmount: input.amount,
        currency: "GBP",
        description: `Payment ${payment.paymentReference} recorded`,
        createdByUserId: ctx.userId,
      },
    });

    await tx.backgroundJob.create({
      data: {
        companyId: ctx.companyId,
        jobType: "RECEIPT_PDF",
        payloadJson: { paymentId: payment.id, paymentReference },
        status: "QUEUED",
        createdByUserId: ctx.userId,
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: primaryBranchId,
        actorUserId: ctx.userId,
        action: "payment.record",
        entityType: "Payment",
        entityId: payment.id,
        afterJson: {
          paymentReference,
          amount: input.amount,
          allocations: input.allocations,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return { payment, invoices: updatedInvoices, idempotentReplay: false };
  });

  return result;
}

export async function recordSingleInvoicePayment(
  ctx: AuthContext,
  invoiceId: string,
  input: z.infer<typeof recordSingleInvoicePaymentSchema>,
  requestId: string
): Promise<RentIncomeRecord> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, companyId: ctx.companyId },
  });
  if (!invoice) throw new NotFoundError("Rent invoice");

  const res = await recordPayment(
    ctx,
    {
      amount: input.amountPaid,
      payerType:
        invoice.payerType === PayerType.COUNCIL
          ? "Council"
          : invoice.payerType === PayerType.LANDLORD
          ? "Landlord"
          : "Tenant",
      payerName: invoice.payerName,
      method:
        (input.method as z.infer<typeof recordPaymentSchema>["method"]) ??
        unmapPaymentMethod(invoice.paymentMethod),
      externalReference: input.externalReference,
      idempotencyKey: input.idempotencyKey,
      allocations: [{ invoiceId: invoice.id, allocatedAmount: input.amountPaid }],
    },
    requestId
  );

  return res.invoices[0];
}

export async function sendRentReminder(
  ctx: AuthContext,
  invoiceId: string,
  requestId: string
) {
  assertPermission(ctx, "finance:write");
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, companyId: ctx.companyId },
    include: { property: true, tenant: true },
  });
  if (!invoice) throw new NotFoundError("Rent invoice");
  assertBranchAccess(ctx, invoice.branchId);

  if (invoice.payerType === PayerType.COUNCIL) {
    throw new BusinessRuleError(
      "Automatic reminders are disabled for Council placements; council arrears require Finance team follow-up."
    );
  }

  await withTransaction(async (tx) => {
    await tx.invoice.update({
      where: { id: invoiceId },
      data: { lastReminderSentAt: new Date() },
    });

    await tx.notification.create({
      data: {
        companyId: ctx.companyId,
        branchId: invoice.branchId,
        channel: "EMAIL",
        templateCode: "PRIVATE_RENT_REMINDER",
        title: `Rent reminder sent for ${invoice.invoiceNumber}`,
        message: `Reminder dispatched to ${invoice.payerName} for ${invoice.property.title}.`,
        category: NotificationCategory.FINANCE,
        severity: NotificationSeverity.INFO,
        href: "/finance",
        relatedEntityType: "Invoice",
        relatedEntityId: invoice.id,
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: invoice.branchId,
        actorUserId: ctx.userId,
        action: "invoice.reminder_sent",
        entityType: "Invoice",
        entityId: invoice.id,
        afterJson: { recipient: invoice.tenant?.email ?? invoice.payerName },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );
  });

  return { sent: true, invoiceNumber: invoice.invoiceNumber };
}

export async function listLandlordPayouts(
  ctx: AuthContext,
  filters: { branchId?: string } = {}
): Promise<LandlordPayout[]> {
  assertPermission(ctx, "finance:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);
  const rows = await prisma.landlordPayout.findMany({
    where: { companyId: ctx.companyId, ...branchWhere },
    include: { landlord: true },
    orderBy: { scheduledDate: "desc" },
  });

  return rows.map(mapPayoutDto);
}

export async function createLandlordPayout(
  ctx: AuthContext,
  input: z.infer<typeof createPayoutSchema>,
  requestId: string
): Promise<LandlordPayout> {
  assertPermission(ctx, "finance:write");
  assertBranchAccess(ctx, input.branchId);

  const landlord = await prisma.landlord.findFirst({
    where: { id: input.landlordId, companyId: ctx.companyId, deletedAt: null },
  });
  if (!landlord) throw new NotFoundError("Landlord");

  if (input.propertyId) {
    const property = await prisma.property.findFirst({
      where: { id: input.propertyId, companyId: ctx.companyId, deletedAt: null },
    });
    if (!property) throw new NotFoundError("Property");
    if (property.branchId !== input.branchId) {
      throw new BusinessRuleError("Property must belong to the payout branch");
    }
  }

  const netPayout = roundMoney(
    input.grossRent - input.managementFee - input.maintenanceDeductions
  );
  if (netPayout < 0) {
    throw new BusinessRuleError("Net payout cannot be negative");
  }

  const count = await prisma.landlordPayout.count({ where: { companyId: ctx.companyId } });
  const reference = `PAY-${new Date().getFullYear()}-${String(count + 1).padStart(2, "0")}`;

  const created = await withTransaction(async (tx) => {
    const p = await tx.landlordPayout.create({
      data: {
        companyId: ctx.companyId,
        branchId: input.branchId,
        landlordId: input.landlordId,
        propertyId: input.propertyId ?? null,
        reference,
        period: input.period,
        periodStart: new Date(input.periodStart),
        periodEnd: new Date(input.periodEnd),
        grossAmount: input.grossRent,
        managementFee: input.managementFee,
        deductions: input.maintenanceDeductions,
        netAmount: netPayout,
        scheduledDate: new Date(input.scheduledDate),
        status: PayoutStatus.SCHEDULED,
        version: 1,
        preparedByUserId: ctx.userId,
        notes: input.notes ?? null,
      },
      include: { landlord: true },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: p.branchId,
        actorUserId: ctx.userId,
        action: "payout.create",
        entityType: "LandlordPayout",
        entityId: p.id,
        afterJson: {
          reference: p.reference,
          netAmount: netPayout,
          preparedByUserId: ctx.userId,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return p;
  });

  return mapPayoutDto(created);
}

export async function approveLandlordPayout(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof approvePayoutSchema>,
  requestId: string
): Promise<LandlordPayout> {
  return updatePayoutStatus(
    ctx,
    id,
    {
      status: "Processing",
      expectedVersion: input.expectedVersion,
      notes: input.notes,
    },
    requestId
  );
}

export async function updatePayoutStatus(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updatePayoutStatusSchema>,
  requestId: string
): Promise<LandlordPayout> {
  const isApprovalTransition =
    input.status === "Paid" || input.status === "Processing";

  if (!isApprovalTransition) {
    assertPermission(ctx, "finance:write");
  }

  const existing = await prisma.landlordPayout.findFirst({
    where: { id, companyId: ctx.companyId },
    include: { landlord: true },
  });
  if (!existing) throw new NotFoundError("Landlord payout");
  assertBranchAccess(ctx, existing.branchId);

  if (isApprovalTransition) {
    assertCanApprovePayout(ctx, existing.preparedByUserId);
    assertPayoutVersionMatch(existing.version, input.expectedVersion);
  } else if (input.expectedVersion !== undefined) {
    assertPayoutVersionMatch(existing.version, input.expectedVersion);
  } else if (
    input.expectedUpdatedAt &&
    existing.updatedAt.toISOString() !== input.expectedUpdatedAt
  ) {
    throw new ConflictError("Payout was modified by another user; refresh and retry.");
  }

  const nextStatus = mapPayoutStatus(input.status);
  const updated = await withTransaction(async (tx) => {
    const p = await tx.landlordPayout.update({
      where: { id },
      data: {
        status: nextStatus,
        version: { increment: 1 },
        ...(nextStatus === PayoutStatus.PROCESSING || nextStatus === PayoutStatus.PAID
          ? { approvedByUserId: ctx.userId, approvedAt: new Date() }
          : {}),
        ...(nextStatus === PayoutStatus.PAID ? { paidAt: new Date() } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      include: { landlord: true },
    });

    if (nextStatus === PayoutStatus.PAID && existing.status !== PayoutStatus.PAID) {
      await tx.financialTransaction.create({
        data: {
          companyId: ctx.companyId,
          branchId: p.branchId,
          transactionType: LedgerTransactionType.LANDLORD_PAYOUT,
          sourceType: "LandlordPayout",
          sourceId: p.id,
          debitAmount: p.netAmount,
          creditAmount: 0,
          currency: "GBP",
          description: `Landlord payout ${p.reference} paid to ${p.landlord.name}`,
          createdByUserId: ctx.userId,
        },
      });
    }

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: p.branchId,
        actorUserId: ctx.userId,
        action: isApprovalTransition ? "payout.approve" : "payout.status_update",
        entityType: "LandlordPayout",
        entityId: id,
        beforeJson: {
          status: existing.status,
          version: existing.version,
          approvedByUserId: existing.approvedByUserId,
        },
        afterJson: {
          status: p.status,
          version: p.version,
          approvedByUserId: p.approvedByUserId,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return p;
  });

  return mapPayoutDto(updated);
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function listExpenses(
  ctx: AuthContext,
  filters: { branchId?: string; propertyId?: string } = {}
): Promise<ExpenseRecord[]> {
  assertPermission(ctx, "finance:view");
  const branchWhere = buildBranchWhereFilter(ctx, filters.branchId);
  const rows = await prisma.expense.findMany({
    where: {
      companyId: ctx.companyId,
      ...branchWhere,
      ...(filters.propertyId ? { propertyId: filters.propertyId } : {}),
    },
    include: { property: true },
    orderBy: { incurredAt: "desc" },
  });

  return rows.map(mapExpenseDto);
}

async function resolveExpenseLinks(
  ctx: AuthContext,
  branchId: string,
  propertyId?: string | null,
  maintenanceJobId?: string | null
) {
  let resolvedPropertyId = propertyId ?? null;

  if (propertyId) {
    const property = await prisma.property.findFirst({
      where: { id: propertyId, companyId: ctx.companyId, deletedAt: null },
    });
    if (!property) throw new NotFoundError("Property");
    if (property.branchId !== branchId) {
      throw new BusinessRuleError("Property must belong to the expense branch");
    }
  }

  if (maintenanceJobId) {
    const job = await prisma.maintenanceJob.findFirst({
      where: { id: maintenanceJobId, companyId: ctx.companyId },
    });
    if (!job) throw new NotFoundError("Maintenance job");
    if (job.branchId !== branchId) {
      throw new BusinessRuleError("Maintenance job must belong to the expense branch");
    }
    if (resolvedPropertyId && job.propertyId !== resolvedPropertyId) {
      throw new BusinessRuleError("Maintenance job must belong to the linked property");
    }
    if (!resolvedPropertyId) {
      resolvedPropertyId = job.propertyId;
    }
  }

  return { propertyId: resolvedPropertyId, maintenanceJobId: maintenanceJobId ?? null };
}

export async function createExpense(
  ctx: AuthContext,
  input: z.infer<typeof createExpenseSchema>,
  requestId: string
): Promise<ExpenseRecord> {
  assertPermission(ctx, "finance:write");
  assertBranchAccess(ctx, input.branchId);

  const links = await resolveExpenseLinks(
    ctx,
    input.branchId,
    input.propertyId,
    input.maintenanceJobId
  );

  const count = await prisma.expense.count({ where: { companyId: ctx.companyId } });
  const reference = `EXP-${3101 + count}`;

  const created = await withTransaction(async (tx) => {
    const exp = await tx.expense.create({
      data: {
        companyId: ctx.companyId,
        branchId: input.branchId,
        propertyId: links.propertyId,
        maintenanceJobId: links.maintenanceJobId,
        contractorId: input.contractorId ?? null,
        reference,
        category: mapExpenseCategory(input.category),
        vendorName: input.vendorName,
        incurredAt: new Date(input.date),
        amount: input.amount,
        currency: "GBP",
        rechargeableToLandlord: input.rechargeableToLandlord,
        status: ExpenseStatus.PENDING_APPROVAL,
        description: input.description,
        createdByUserId: ctx.userId,
      },
      include: { property: true },
    });

    await tx.financialTransaction.create({
      data: {
        companyId: ctx.companyId,
        branchId: exp.branchId,
        transactionType: LedgerTransactionType.EXPENSE_RECORDED,
        sourceType: "Expense",
        sourceId: exp.id,
        debitAmount: exp.amount,
        creditAmount: 0,
        currency: "GBP",
        description: `Expense ${exp.reference}: ${exp.vendorName}`,
        createdByUserId: ctx.userId,
      },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: exp.branchId,
        actorUserId: ctx.userId,
        action: "expense.create",
        entityType: "Expense",
        entityId: exp.id,
        afterJson: {
          reference: exp.reference,
          amount: input.amount,
          propertyId: exp.propertyId,
          maintenanceJobId: exp.maintenanceJobId,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return exp;
  });

  return mapExpenseDto(created);
}

export async function updateExpenseStatus(
  ctx: AuthContext,
  id: string,
  input: z.infer<typeof updateExpenseStatusSchema>,
  requestId: string
): Promise<ExpenseRecord> {
  assertPermission(ctx, "finance:write");

  const existing = await prisma.expense.findFirst({
    where: { id, companyId: ctx.companyId },
    include: { property: true },
  });
  if (!existing) throw new NotFoundError("Expense");
  assertBranchAccess(ctx, existing.branchId);

  if (
    input.expectedUpdatedAt &&
    existing.updatedAt.toISOString() !== input.expectedUpdatedAt
  ) {
    throw new ConflictError("Expense was modified by another user; refresh and retry.");
  }

  const nextStatus = mapExpenseStatus(input.status);
  const updated = await withTransaction(async (tx) => {
    const exp = await tx.expense.update({
      where: { id },
      data: { status: nextStatus },
      include: { property: true },
    });

    await recordAuditLog(
      {
        companyId: ctx.companyId,
        branchId: exp.branchId,
        actorUserId: ctx.userId,
        action: "expense.status_update",
        entityType: "Expense",
        entityId: id,
        beforeJson: {
          status: existing.status,
          propertyId: existing.propertyId,
          maintenanceJobId: existing.maintenanceJobId,
        },
        afterJson: {
          status: exp.status,
          propertyId: exp.propertyId,
          maintenanceJobId: exp.maintenanceJobId,
          notes: input.notes ?? null,
        },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
        requestId,
      },
      tx
    );

    return exp;
  });

  return mapExpenseDto(updated);
}

export async function getInvoiceDocumentHtml(ctx: AuthContext, invoiceId: string) {
  assertPermission(ctx, "finance:view");
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, companyId: ctx.companyId },
    include: {
      company: true,
      branch: true,
      property: true,
      unit: true,
      items: true,
      allocations: { include: { payment: true } },
    },
  });
  if (!invoice) throw new NotFoundError("Invoice");
  assertBranchAccess(ctx, invoice.branchId);

  const outstanding = Math.max(0, toNumber(invoice.total) - toNumber(invoice.amountPaid));
  return {
    invoiceNumber: invoice.invoiceNumber,
    html: `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Invoice ${invoice.invoiceNumber}</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:32px auto;color:#0B1F3B;}
h1{font-size:22px;margin:0;}table{width:100%;border-collapse:collapse;margin-top:24px;}
th,td{border-bottom:1px solid #e5e7eb;padding:10px;text-align:left;}th{background:#f8fafc;}</style>
</head>
<body>
<h1>${invoice.company.tradingName} — ${invoice.status === "PAID" ? "Payment Receipt" : "Rent Invoice"}</h1>
<p><strong>Invoice #:</strong> ${invoice.invoiceNumber} | <strong>Branch:</strong> ${invoice.branch.name}</p>
<p><strong>Property:</strong> ${invoice.property.title} (${invoice.property.postcode})</p>
<p><strong>Billed To:</strong> ${invoice.payerName} (${invoice.payerType})</p>
<p><strong>Issue Date:</strong> ${formatDateOnly(invoice.issueDate)} | <strong>Due Date:</strong> ${formatDateOnly(invoice.dueDate)} | <strong>Status:</strong> ${invoice.status}</p>
<table><thead><tr><th>Description</th><th>Qty</th><th>Unit Price</th><th>Total</th></tr></thead><tbody>
${(invoice.items.length > 0
  ? invoice.items
  : [{ description: "Rent / Placement Charge", quantity: 1, unitPrice: invoice.total, lineTotal: invoice.total }]
)
  .map(
    (item) =>
      `<tr><td>${item.description}</td><td>${toNumber(item.quantity)}</td><td>£${toNumber(item.unitPrice).toFixed(2)}</td><td>£${toNumber(item.lineTotal).toFixed(2)}</td></tr>`
  )
  .join("")}
</tbody></table>
<p style="margin-top:20px;"><strong>Total Due:</strong> £${toNumber(invoice.total).toFixed(2)} | <strong>Amount Paid:</strong> £${toNumber(invoice.amountPaid).toFixed(2)} | <strong>Balance:</strong> £${outstanding.toFixed(2)}</p>
</body></html>`,
  };
}
