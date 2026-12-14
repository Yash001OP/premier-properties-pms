import { apiRequest, IS_MOCK_MODE } from "@/lib/api-client";
import { mockAdapter } from "@/services/mock/mock-service";
import type {
  AuthUser,
  Branch,
  ComplianceItem,
  Contractor,
  DashboardSummary,
  DocumentFile,
  Employee,
  ExpenseRecord,
  Inspection,
  KeyRecord,
  Landlord,
  LandlordPayout,
  LeaseRecord,
  MaintenanceJob,
  NotificationItem,
  Property,
  RentIncomeRecord,
  SystemSettings,
  Tenant,
  Unit,
} from "@/types/entities";

/**
 * Unified frontend service layer.
 * Presentation components import ONLY from here — never directly from mock data.
 * When NEXT_PUBLIC_USE_MOCK_DATA=false, all calls hit NEXT_PUBLIC_API_BASE_URL.
 */
export const dashboardService = {
  getSummary: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.dashboard.getSummary(branchId)
      : apiRequest<DashboardSummary>("/dashboard/summary", { params: { branchId } }),
};

export const authService = {
  signIn: (email: string, password: string) =>
    IS_MOCK_MODE
      ? mockAdapter.auth.signIn(email, password)
      : apiRequest<{ user: AuthUser; mockMode?: false }>("/auth/sign-in", {
          method: "POST",
          body: { email, password },
        }),
  getDemoUsers: () => mockAdapter.auth.getDemoUsers(),
};

export const propertiesService = {
  list: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.properties.list(branchId)
      : apiRequest<Property[]>("/properties", { params: { branchId } }),
  getById: (id: string) =>
    IS_MOCK_MODE
      ? mockAdapter.properties.getById(id)
      : apiRequest<Property>(`/properties/${id}`),
  create: (input: Omit<Property, "id" | "code" | "propertyIdNumber" | "createdAt" | "updatedAt">) =>
    IS_MOCK_MODE
      ? mockAdapter.properties.create(input)
      : apiRequest<Property>("/properties", { method: "POST", body: input }),
  update: (id: string, patch: Partial<Property>) =>
    IS_MOCK_MODE
      ? mockAdapter.properties.update(id, patch)
      : apiRequest<Property>(`/properties/${id}`, { method: "PATCH", body: patch }),
};

export const unitsService = {
  list: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.units.list(branchId, propertyId)
      : apiRequest<Unit[]>("/units", { params: { branchId, propertyId } }),
  create: (input: Omit<Unit, "id">) =>
    IS_MOCK_MODE
      ? mockAdapter.units.create(input)
      : apiRequest<Unit>("/units", { method: "POST", body: input }),
  update: (id: string, patch: Partial<Unit>) =>
    IS_MOCK_MODE
      ? mockAdapter.units.update(id, patch)
      : apiRequest<Unit>(`/units/${id}`, { method: "PATCH", body: patch }),
};

export const tenantsService = {
  list: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.tenants.list(branchId)
      : apiRequest<Tenant[]>("/tenants", { params: { branchId } }),
  create: (input: Omit<Tenant, "id" | "code">) =>
    IS_MOCK_MODE
      ? mockAdapter.tenants.create(input)
      : apiRequest<Tenant>("/tenants", { method: "POST", body: input }),
};

export const leasesService = {
  list: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.leases.list(branchId, propertyId)
      : apiRequest<LeaseRecord[]>("/leases", { params: { branchId, propertyId } }),
  create: (input: Omit<LeaseRecord, "id" | "leaseNumber">) =>
    IS_MOCK_MODE
      ? mockAdapter.leases.create(input)
      : apiRequest<LeaseRecord>("/leases", { method: "POST", body: input }),
};

export const landlordsService = {
  list: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.landlords.list(branchId)
      : apiRequest<Landlord[]>("/landlords", { params: { branchId } }),
  create: (input: Omit<Landlord, "id" | "code">) =>
    IS_MOCK_MODE
      ? mockAdapter.landlords.create(input)
      : apiRequest<Landlord>("/landlords", { method: "POST", body: input }),
};

export const maintenanceService = {
  list: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.maintenance.list(branchId, propertyId)
      : apiRequest<MaintenanceJob[]>("/maintenance/jobs", { params: { branchId, propertyId } }),
  create: (input: Omit<MaintenanceJob, "id" | "jobNumber">) =>
    IS_MOCK_MODE
      ? mockAdapter.maintenance.create(input)
      : apiRequest<MaintenanceJob>("/maintenance/jobs", { method: "POST", body: input }),
  updateStatus: (id: string, status: MaintenanceJob["status"]) =>
    IS_MOCK_MODE
      ? mockAdapter.maintenance.updateStatus(id, status)
      : apiRequest<MaintenanceJob>(`/maintenance/jobs/${id}/status`, { method: "PATCH", body: { status } }),
};

export const inspectionsService = {
  list: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.inspections.list(branchId, propertyId)
      : apiRequest<Inspection[]>("/inspections", { params: { branchId, propertyId } }),
  create: (input: Omit<Inspection, "id" | "reference">) =>
    IS_MOCK_MODE
      ? mockAdapter.inspections.create(input)
      : apiRequest<Inspection>("/inspections", { method: "POST", body: input }),
  updateStatus: (id: string, status: Inspection["status"]) =>
    IS_MOCK_MODE
      ? mockAdapter.inspections.updateStatus(id, status)
      : apiRequest<Inspection>(`/inspections/${id}/status`, { method: "PATCH", body: { status } }),
};

export const keysService = {
  list: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.keys.list(branchId, propertyId)
      : apiRequest<KeyRecord[]>("/keys", { params: { branchId, propertyId } }),
  signOut: (id: string, holderName: string, holderRole: string, dueBackAt: string) =>
    IS_MOCK_MODE
      ? mockAdapter.keys.signOut(id, holderName, holderRole, dueBackAt)
      : apiRequest<KeyRecord>(`/keys/${id}/sign-out`, {
          method: "POST",
          body: { holderName, holderRole, dueBackAt },
        }),
  returnKey: (id: string) =>
    IS_MOCK_MODE
      ? mockAdapter.keys.returnKey(id)
      : apiRequest<KeyRecord>(`/keys/${id}/return`, { method: "POST" }),
  create: (input: Omit<KeyRecord, "id">) =>
    IS_MOCK_MODE
      ? mockAdapter.keys.create(input)
      : apiRequest<KeyRecord>("/keys", { method: "POST", body: input }),
};

export const complianceService = {
  list: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.compliance.list(branchId, propertyId)
      : apiRequest<ComplianceItem[]>("/compliance", { params: { branchId, propertyId } }),
  create: (input: Omit<ComplianceItem, "id">) =>
    IS_MOCK_MODE
      ? mockAdapter.compliance.create(input)
      : apiRequest<ComplianceItem>("/compliance", { method: "POST", body: input }),
};

export const financeService = {
  listRentIncome: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.listRentIncome(branchId, propertyId)
      : apiRequest<RentIncomeRecord[]>("/finance/rent-income", { params: { branchId, propertyId } }),
  recordPayment: (id: string, amountPaid: number) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.recordPayment(id, amountPaid)
      : apiRequest<RentIncomeRecord>(`/finance/rent-income/${id}/payments`, {
          method: "POST",
          body: { amountPaid },
        }),
  listPayouts: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.listPayouts(branchId)
      : apiRequest<LandlordPayout[]>("/finance/payouts", { params: { branchId } }),
  updatePayoutStatus: (
    id: string,
    status: LandlordPayout["status"],
    expectedVersion?: number
  ) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.updatePayoutStatus(id, status, expectedVersion)
      : apiRequest<LandlordPayout>(`/finance/payouts/${id}/status`, {
          method: "PATCH",
          body: { status, expectedVersion },
        }),
  approvePayout: (id: string, expectedVersion: number) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.updatePayoutStatus(id, "Processing", expectedVersion)
      : apiRequest<LandlordPayout>(`/landlord-payouts/${id}/approve`, {
          method: "POST",
          body: { expectedVersion },
        }),
  listExpenses: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.listExpenses(branchId, propertyId)
      : apiRequest<ExpenseRecord[]>("/finance/expenses", { params: { branchId, propertyId } }),
  createExpense: (input: Omit<ExpenseRecord, "id" | "reference">) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.createExpense(input)
      : apiRequest<ExpenseRecord>("/finance/expenses", { method: "POST", body: input }),
  updateExpenseStatus: (
    id: string,
    status: ExpenseRecord["status"],
    expectedUpdatedAt?: string
  ) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.updateExpenseStatus(id, status, expectedUpdatedAt)
      : apiRequest<ExpenseRecord>(`/finance/expenses/${id}/status`, {
          method: "PATCH",
          body: { status, expectedUpdatedAt },
        }),
  listContractors: () =>
    IS_MOCK_MODE
      ? mockAdapter.finance.listContractors()
      : apiRequest<Contractor[]>("/contractors"),
  createContractor: (input: Omit<Contractor, "id" | "code">) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.createContractor(input)
      : apiRequest<Contractor>("/contractors", { method: "POST", body: input }),
};

export const filesService = {
  list: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.files.list(branchId, propertyId)
      : apiRequest<DocumentFile[]>("/files", { params: { branchId, propertyId } }),
  upload: (input: Omit<DocumentFile, "id" | "uploadedAt">) =>
    IS_MOCK_MODE
      ? mockAdapter.files.upload(input)
      : apiRequest<DocumentFile>("/files", { method: "POST", body: input }),
  remove: (id: string) =>
    IS_MOCK_MODE
      ? mockAdapter.files.remove(id)
      : apiRequest<void>(`/files/${id}`, { method: "DELETE" }),
};

export const notificationsService = {
  list: () =>
    IS_MOCK_MODE
      ? mockAdapter.notifications.list()
      : apiRequest<NotificationItem[]>("/notifications"),
  markRead: (id: string) =>
    IS_MOCK_MODE
      ? mockAdapter.notifications.markRead(id)
      : apiRequest<NotificationItem[]>(`/notifications/${id}/read`, { method: "POST" }),
  markAllRead: () =>
    IS_MOCK_MODE
      ? mockAdapter.notifications.markAllRead()
      : apiRequest<NotificationItem[]>("/notifications/read-all", { method: "POST" }),
};

export const adminService = {
  listBranches: () =>
    IS_MOCK_MODE
      ? mockAdapter.admin.listBranches()
      : apiRequest<Branch[]>("/admin/branches"),
  createBranch: (input: Omit<Branch, "id">) =>
    IS_MOCK_MODE
      ? mockAdapter.admin.createBranch(input)
      : apiRequest<Branch>("/admin/branches", { method: "POST", body: input }),
  listEmployees: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.admin.listEmployees(branchId)
      : apiRequest<Employee[]>("/admin/employees", { params: { branchId } }),
  createEmployee: (input: Omit<Employee, "id" | "employeeCode">) =>
    IS_MOCK_MODE
      ? mockAdapter.admin.createEmployee(input)
      : apiRequest<Employee>("/admin/employees", { method: "POST", body: input }),
  getSettings: () =>
    IS_MOCK_MODE
      ? mockAdapter.admin.getSettings()
      : apiRequest<SystemSettings>("/admin/settings"),
  updateSettings: (patch: Partial<SystemSettings>) =>
    IS_MOCK_MODE
      ? mockAdapter.admin.updateSettings(patch)
      : apiRequest<SystemSettings>("/admin/settings", { method: "PATCH", body: patch }),
};

export { canonicalPropertiesService } from "./canonical-properties-service";
