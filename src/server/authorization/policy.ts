import { DocumentCategory, DocumentOwnerType } from "@prisma/client";
import type { AuthContext } from "@/server/auth/session";
import { ForbiddenError } from "@/server/http/errors";
import { abilityAllows } from "@/server/authorization/abilities";

export const CONFIDENTIAL_DOCUMENT_CATEGORIES = new Set<DocumentCategory>([
  DocumentCategory.TENANT_ID,
  DocumentCategory.PASSPORT,
  DocumentCategory.RIGHT_TO_RENT,
  DocumentCategory.BANK_DETAILS,
  DocumentCategory.SIGNED_AGREEMENT,
]);

export const FINANCIAL_DOCUMENT_CATEGORIES = new Set<DocumentCategory>([
  DocumentCategory.INVOICE,
  DocumentCategory.LANDLORD_CONTRACT,
  DocumentCategory.BANK_DETAILS,
]);

export function requirePermission(ctx: AuthContext, permission: string): void {
  if (!abilityAllows(ctx, permission)) {
    throw new ForbiddenError(`Missing required permission: ${permission}`);
  }
}

export function assertPermission(ctx: AuthContext, permission: string): void {
  requirePermission(ctx, permission);
}

export function assertAnyPermission(ctx: AuthContext, permissions: string[]): void {
  if (!permissions.some((permission) => abilityAllows(ctx, permission))) {
    throw new ForbiddenError(
      `Missing one of required permissions: ${permissions.join(", ")}`
    );
  }
}

export function assertDirector(ctx: AuthContext): void {
  if (ctx.role !== "director") {
    throw new ForbiddenError("This action is restricted to Directors");
  }
}

export function assertBranchAccess(ctx: AuthContext, branchId: string): void {
  if (ctx.isAllBranches) return;
  if (!ctx.allowedBranchIds.includes(branchId)) {
    throw new ForbiddenError("You do not have access to this branch");
  }
}

/**
 * Resolves the authoritative branch filter for PostgreSQL queries.
 * Returns `null` when the user has company-wide visibility and no specific branch filter was requested.
 */
export function resolveScopedBranchIds(
  ctx: AuthContext,
  requestedBranchId?: string | null
): string[] | null {
  const normalized =
    requestedBranchId && requestedBranchId !== "all" ? requestedBranchId : null;

  if (ctx.isAllBranches) {
    return normalized ? [normalized] : null;
  }

  if (normalized) {
    if (!ctx.allowedBranchIds.includes(normalized)) {
      throw new ForbiddenError("You do not have access to the requested branch");
    }
    return [normalized];
  }

  // User has no branches assigned -> return impossible list (empty array) so queries return 0 records
  return ctx.allowedBranchIds;
}

export function buildBranchWhereFilter(
  ctx: AuthContext,
  requestedBranchId?: string | null
): { branchId?: string | { in: string[] } } {
  const scoped = resolveScopedBranchIds(ctx, requestedBranchId);
  if (scoped === null) return {};
  if (scoped.length === 1) return { branchId: scoped[0] };
  return { branchId: { in: scoped } };
}

/**
 * Enforces Requirement Clarification #11 (File access & confidentiality):
 * - Confidential files (Tenant ID, Passport, Right to Rent, Landlord Bank Details, Signed Agreements)
 *   are visible ONLY to Director, Branch Manager, and Compliance Officer (+ Finance for financial docs).
 * - Maintenance Coordinators only see files & photos linked to maintenance jobs.
 * - Normal files follow branch-scoped record visibility.
 */
export function canAccessDocument(
  ctx: AuthContext,
  doc: {
    branchId: string;
    category: DocumentCategory;
    ownerType: DocumentOwnerType;
    isConfidential: boolean;
  }
): boolean {
  if (!ctx.isAllBranches && !ctx.allowedBranchIds.includes(doc.branchId)) {
    return false;
  }

  if (ctx.role === "director") {
    return true;
  }

  if (ctx.role === "maintenance_coordinator") {
    return (
      doc.ownerType === DocumentOwnerType.MAINTENANCE_JOB ||
      doc.category === DocumentCategory.REPAIR_PHOTO
    );
  }

  const isConfidential =
    doc.isConfidential || CONFIDENTIAL_DOCUMENT_CATEGORIES.has(doc.category);

  if (isConfidential) {
    if (
      ctx.role === "branch_manager" ||
      ctx.role === "compliance_officer"
    ) {
      return true;
    }
    if (
      ctx.role === "finance_accountant" &&
      FINANCIAL_DOCUMENT_CATEGORIES.has(doc.category)
    ) {
      return true;
    }
    return false;
  }

  return true;
}

export function assertDocumentAccess(
  ctx: AuthContext,
  doc: {
    branchId: string;
    category: DocumentCategory;
    ownerType: DocumentOwnerType;
    isConfidential: boolean;
  }
): void {
  if (!canAccessDocument(ctx, doc)) {
    throw new ForbiddenError(
      "You do not have permission to access this confidential or restricted document"
    );
  }
}
