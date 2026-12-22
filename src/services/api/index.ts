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


export const dashboardService = {
  getSummary: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.dashboard.getSummary(branchId)
      : apiRequest<DashboardSummary>("/dashboard/summary", { params: { branchId } }),
};

export const authService = {
  signIn: (email: string, password: string, totpCode?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.auth.signIn(email, password)
      : apiRequest<{
          user: AuthUser;
          mockMode?: false;
          mfaRequired?: boolean;
          mfaSetupRequired?: boolean;
        }>("/auth/sign-in", {
          method: "POST",
          body: { email, password, totpCode },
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
  getById: (id: string) =>
    IS_MOCK_MODE
      ? mockAdapter.units.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Unit not found");
          return match;
        })
      : apiRequest<Unit>(`/units/${id}`),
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
  getById: (id: string) =>
    IS_MOCK_MODE
      ? mockAdapter.tenants.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Tenant not found");
          return match;
        })
      : apiRequest<Tenant>(`/tenants/${id}`),
  create: (input: Record<string, unknown>) =>
    IS_MOCK_MODE
      ? mockAdapter.tenants.create(input as Omit<Tenant, "id" | "code">)
      : apiRequest<Tenant>("/tenants", { method: "POST", body: input }),
  update: (id: string, patch: Record<string, unknown>) =>
    IS_MOCK_MODE
      ? mockAdapter.tenants.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Tenant not found");
          return { ...match, ...patch } as Tenant;
        })
      : apiRequest<Tenant>(`/tenants/${id}`, { method: "PATCH", body: patch }),
  recordNotice: (id: string, input: { noticeDate: string; moveOutDate: string; reason: string }) =>
    IS_MOCK_MODE
      ? mockAdapter.tenants.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Tenant not found");
          return { ...match, status: "Notice Given" } as Tenant;
        })
      : apiRequest<Tenant>(`/tenants/${id}/notice`, { method: "POST", body: input }),
};

export const leasesService = {
  list: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.leases.list(branchId, propertyId)
      : apiRequest<LeaseRecord[]>("/leases", { params: { branchId, propertyId } }),
  create: (input: Record<string, unknown>) =>
    IS_MOCK_MODE
      ? mockAdapter.leases.create(input as Omit<LeaseRecord, "id" | "leaseNumber">)
      : apiRequest<LeaseRecord>("/leases", { method: "POST", body: input }),
  update: (id: string, patch: Record<string, unknown>) =>
    IS_MOCK_MODE
      ? mockAdapter.leases.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Lease not found");
          return { ...match, ...patch } as LeaseRecord;
        })
      : apiRequest<LeaseRecord>(`/leases/${id}`, { method: "PATCH", body: patch }),
  renew: (id: string, input: { startDate: string; endDate: string; monthlyRent: number }) =>
    IS_MOCK_MODE
      ? mockAdapter.leases.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Lease not found");
          return {
            ...match,
            startDate: input.startDate,
            endDate: input.endDate,
            monthlyRent: input.monthlyRent,
          } as LeaseRecord;
        })
      : apiRequest<LeaseRecord>(`/leases/${id}/renew`, { method: "POST", body: input }),
};

export const landlordsService = {
  list: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.landlords.list(branchId)
      : apiRequest<Landlord[]>("/landlords", { params: { branchId } }),
  getById: (id: string) =>
    IS_MOCK_MODE
      ? mockAdapter.landlords.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Landlord not found");
          return match;
        })
      : apiRequest<Landlord>(`/landlords/${id}`),
  create: (input: Record<string, unknown>) =>
    IS_MOCK_MODE
      ? mockAdapter.landlords.create(input as Omit<Landlord, "id" | "code">)
      : apiRequest<Landlord>("/landlords", { method: "POST", body: input }),
  update: (id: string, patch: Record<string, unknown>) =>
    IS_MOCK_MODE
      ? mockAdapter.landlords.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Landlord not found");
          return { ...match, ...patch } as Landlord;
        })
      : apiRequest<Landlord>(`/landlords/${id}`, { method: "PATCH", body: patch }),
};

export const maintenanceService = {
  list: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.maintenance.list(branchId, propertyId)
      : apiRequest<MaintenanceJob[]>("/maintenance/jobs", { params: { branchId, propertyId } }),
  getById: (id: string) =>
    IS_MOCK_MODE
      ? mockAdapter.maintenance.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Maintenance job not found");
          return match;
        })
      : apiRequest<MaintenanceJob & Record<string, unknown>>(`/maintenance-jobs/${id}`),
  create: (input: Record<string, unknown>) =>
    IS_MOCK_MODE
      ? mockAdapter.maintenance.create(input as Omit<MaintenanceJob, "id" | "jobNumber">)
      : apiRequest<MaintenanceJob>("/maintenance/jobs", { method: "POST", body: input }),
  update: (id: string, patch: Record<string, unknown>) =>
    IS_MOCK_MODE
      ? mockAdapter.maintenance.list().then((rows) => {
          const match = rows.find((row) => row.id === id);
          if (!match) throw new Error("Maintenance job not found");
          return { ...match, ...patch } as MaintenanceJob;
        })
      : apiRequest<MaintenanceJob>(`/maintenance-jobs/${id}`, { method: "PATCH", body: patch }),
  updateStatus: (id: string, status: MaintenanceJob["status"]) =>
    IS_MOCK_MODE
      ? mockAdapter.maintenance.updateStatus(id, status)
      : apiRequest<MaintenanceJob>(`/maintenance/jobs/${id}/status`, { method: "PATCH", body: { status } }),
  listStaff: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.admin.listEmployees(branchId).then((rows) =>
          rows.map((row) => ({
            id: row.id,
            name: row.name,
            email: row.email,
            phone: row.phone,
            roleLabel: row.roleLabel,
            branchName: row.branchName,
          }))
        )
      : apiRequest<
          Array<{
            id: string;
            name: string;
            email: string;
            phone: string;
            roleLabel: string;
            branchName: string;
          }>
        >("/maintenance/staff", { params: { branchId } }),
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
  recordPayment: (
    id: string,
    amountPaid: number,
    extras?: { method?: string; externalReference?: string; idempotencyKey?: string }
  ) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.recordPayment(id, amountPaid)
      : apiRequest<RentIncomeRecord>(`/finance/rent-income/${id}/payments`, {
          method: "POST",
          body: {
            amountPaid,
            method: extras?.method,
            externalReference: extras?.externalReference,
            idempotencyKey: extras?.idempotencyKey,
          },
        }),
  listPayouts: (branchId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.listPayouts(branchId)
      : apiRequest<LandlordPayout[]>("/finance/payouts", { params: { branchId } }),
  updatePayoutStatus: (id: string, status: LandlordPayout["status"]) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.updatePayoutStatus(id, status)
      : apiRequest<LandlordPayout>(`/finance/payouts/${id}/status`, { method: "PATCH", body: { status } }),
  listExpenses: (branchId?: string, propertyId?: string) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.listExpenses(branchId, propertyId)
      : apiRequest<ExpenseRecord[]>("/finance/expenses", { params: { branchId, propertyId } }),
  createExpense: (input: Omit<ExpenseRecord, "id" | "reference">) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.createExpense(input)
      : apiRequest<ExpenseRecord>("/finance/expenses", { method: "POST", body: input }),
  listContractors: () =>
    IS_MOCK_MODE
      ? mockAdapter.finance.listContractors()
      : apiRequest<Contractor[]>("/contractors"),
  createContractor: (input: Omit<Contractor, "id" | "code">) =>
    IS_MOCK_MODE
      ? mockAdapter.finance.createContractor(input)
      : apiRequest<Contractor>("/contractors", { method: "POST", body: input }),
};

export interface ESignAgreement {
  id: string;
  agreementId: string;
  entityType: string;
  entityId: string;
  branchId: string;
  title: string;
  status: string;
  sentAt: string | null;
  signedAt: string | null;
  signingUrl?: string | null;
  sandbox?: boolean;
}

export interface AdobeSignStatus {
  configured: boolean;
  connected: boolean;
  sandbox: boolean;
  accountEmail: string | null;
}

export const eSignService = {
  createAgreement: (input: {
    entityType: "LEASE" | "LANDLORD" | "TENANT";
    entityId: string;
    branchId: string;
    title: string;
    signers: Array<{
      email: string;
      name: string;
      role?: "SIGNER" | "APPROVER" | "WITNESS";
      order?: number;
    }>;
    transientDocumentId?: string;
    idempotencyKey?: string;
  }) =>
    IS_MOCK_MODE
      ? Promise.resolve({
          id: `esig-${Date.now()}`,
          agreementId: `adobe-mock-${Date.now()}`,
          entityType: input.entityType,
          entityId: input.entityId,
          branchId: input.branchId,
          title: input.title,
          status: "OUT_FOR_SIGNATURE",
          sentAt: new Date().toISOString(),
          signedAt: null,
          signingUrl: null,
          sandbox: true,
        } satisfies ESignAgreement)
      : apiRequest<ESignAgreement>("/e-sign/agreements", {
          method: "POST",
          body: input,
        }),
  getAgreement: (id: string) =>
    IS_MOCK_MODE
      ? Promise.reject(new Error("Mock e-sign get is not implemented"))
      : apiRequest<ESignAgreement>(`/e-sign/agreements/${id}`),
  getLatestForEntity: (entityType: "LEASE" | "LANDLORD" | "TENANT", entityId: string) =>
    IS_MOCK_MODE
      ? Promise.resolve(null)
      : apiRequest<ESignAgreement | null>("/e-sign/agreements", {
          params: { entityType, entityId },
        }),
  getAdobeStatus: () =>
    IS_MOCK_MODE
      ? Promise.resolve({
          configured: false,
          connected: false,
          sandbox: true,
          accountEmail: null,
        } satisfies AdobeSignStatus)
      : apiRequest<AdobeSignStatus>("/integrations/adobe-sign/status"),
  getAdobeAuthUrl: () =>
    apiRequest<{
      configured: boolean;
      authUrl: string | null;
      state: string;
      sandbox: boolean;
    }>("/integrations/adobe-sign/auth-url"),
  completeAgreement: (id: string) =>
    IS_MOCK_MODE
      ? Promise.resolve({
          id,
          agreementId: id,
          entityType: "LEASE",
          entityId: id,
          branchId: "",
          title: "Mock",
          status: "SIGNED",
          sentAt: new Date().toISOString(),
          signedAt: new Date().toISOString(),
        } satisfies ESignAgreement)
      : apiRequest<ESignAgreement>(`/e-sign/agreements/${id}/complete`, {
          method: "POST",
        }),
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
