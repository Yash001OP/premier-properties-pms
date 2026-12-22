export type UserRole =
  | "director"
  | "branch_manager"
  | "compliance_officer"
  | "property_officer"
  | "finance_accountant"
  | "maintenance_coordinator"
  | "hr";

export type Permission =
  | "dashboard:view"
  | "properties:view"
  | "properties:write"
  | "units:view"
  | "units:write"
  | "tenants:view"
  | "tenants:write"
  | "landlords:view"
  | "landlords:write"
  | "maintenance:view"
  | "maintenance:write"
  | "inspections:view"
  | "inspections:write"
  | "keys:view"
  | "keys:write"
  | "compliance:view"
  | "compliance:write"
  | "finance:view"
  | "finance:write"
  | "reports:view"
  | "reports:export"
  | "files:view"
  | "files:write"
  | "notifications:view"
  | "branches:view"
  | "branches:write"
  | "employees:view"
  | "employees:write"
  | "roles:view"
  | "roles:write"
  | "admin:view"
  | "admin:write";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  roleLabel: string;
  branchId: string;
  branchName: string;
  avatarInitials: string;
  jobTitle: string;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  area: string;
  address: string;
  postcode: string;
  phone: string;
  email: string;
  managerName: string;
  propertyCount: number;
  unitCount: number;
  staffCount: number;
  status: "Active" | "Inactive";
}

export interface Employee {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  roleLabel: string;
  department: string;
  branchId: string;
  branchName: string;
  startDate: string;
  jobTitle?: string;
  firstName?: string;
  lastName?: string;
  lastLoginAt?: string | null;
  branchIds?: string[];
  allBranches?: boolean;
  status: "Active" | "On Leave" | "Inactive" | "Invited" | "Suspended";
}

export type PropertyType = "Flat" | "House" | "HMO" | "Studio" | "Commercial";
export type PropertyPortfolioTabStatus = "Active" | "Incomplete" | "Archived";
export type PropertyOccupancyStatus = "Booked" | "Unavailable" | "Incomplete" | "Available";

export interface PropertyImage {
  id: string;
  url: string;
  caption: string;
  uploadedAt: string;
}

export interface Property {
  id: string;
  code: string;
  propertyIdNumber: string;
  title: string;
  addressLine1: string;
  city: string;
  postcode: string;
  uprn: string;
  type: PropertyType;
  bedrooms: number;
  bathrooms: number;
  branchId: string;
  branchName: string;
  area: string;
  note: string;
  portfolioStatus: PropertyPortfolioTabStatus;
  occupancyStatus: PropertyOccupancyStatus;
  unitCount: number;
  openMaintenanceCount: number;
  activeTenantName: string | null;
  landlordId: string;
  landlordName: string;
  hasRepair: boolean;
  hasComplaint: boolean;
  documentTypes: string[];
  monthlyRentTarget: number;
  heroImage: string;
  images: PropertyImage[];
  createdAt: string;
  updatedAt: string;
}

export type UnitStatus =
  | "Occupied"
  | "Available"
  | "Vacant"
  | "Under Maintenance"
  | "On Hold"
  | "Reserved";

export type UnitRoomType =
  | "Studio"
  | "1 Bedroom"
  | "2 Bedroom"
  | "3 Bedroom"
  | "1 Bed Flat"
  | "2 Bed Flat"
  | "3 Bed Flat"
  | "En-suite Room"
  | "Whole House";

export interface Unit {
  id: string;
  code: string;
  propertyId: string;
  propertyTitle: string;
  branchId: string;
  branchName: string;
  unitNumber: string;
  floor: string;
  type: UnitRoomType;
  bedrooms: number;
  bathrooms: number;
  monthlyRent: number;
  targetRent?: number;
  currentRent?: number | null;
  voidDays?: number | null;
  depositAmount: number;
  status: UnitStatus;
  tenantId: string | null;
  tenantName: string | null;
  leaseEndDate: string | null;
}

export type TenantType = "Private" | "Council / Housing" | "Corporate";
export type TenantStatus = "Active" | "Notice Given" | "Arrears" | "Former";

export interface Tenant {
  id: string;
  code: string;
  name: string;
  type: TenantType;
  councilName: string | null;
  email: string;
  phone: string;
  propertyId: string;
  propertyTitle: string;
  unitCode: string;
  branchId: string;
  branchName: string;
  moveInDate: string;
  monthlyRent: number;
  balance: number;
  status: TenantStatus;
}

export type LeaseStatus = "Active" | "Expiring Soon" | "Pending Renewal" | "Expired" | "Terminated";

export interface LeaseRecord {
  id: string;
  leaseNumber: string;
  propertyId: string;
  propertyTitle: string;
  unitCode: string;
  tenantId: string;
  tenantName: string;
  landlordName: string;
  branchId: string;
  startDate: string;
  endDate: string;
  monthlyRent: number;
  depositAmount: number;
  depositScheme: "DPS" | "TDS" | "MyDeposits";
  status: LeaseStatus;
  eSignStatus?: "NONE" | "DRAFT" | "OUT_FOR_SIGNATURE" | "SIGNED" | "DECLINED" | "CANCELLED" | "EXPIRED";
}

export type LandlordStatus = "Active" | "Onboarding" | "Inactive";

export interface Landlord {
  id: string;
  code: string;
  name: string;
  companyName: string | null;
  email: string;
  phone: string;
  postalAddress?: string;
  branchId: string;
  branchName: string;
  propertyCount: number;
  managementFeePercent: number;
  contractType: "Full Management" | "Guaranteed Rent" | "Let Only";
  contractEndDate: string;
  monthlyPayoutEstimate: number;
  status: LandlordStatus;
}

export type MaintenancePriority = "Emergency" | "Urgent" | "Routine" | "Low";
export type MaintenanceStatus = "Open" | "Assigned" | "In Progress" | "Awaiting Parts" | "Completed" | "Cancelled";

export interface MaintenanceJob {
  id: string;
  jobNumber: string;
  title: string;
  category: "Plumbing" | "Electrical" | "Heating & Gas" | "Structural" | "Appliances" | "General";
  propertyId: string;
  propertyTitle: string;
  unitCode: string | null;
  branchId: string;
  branchName: string;
  reportedBy: string;
  contractorId: string | null;
  contractorName: string | null;
  assignedUserId?: string | null;
  assignedUserName?: string | null;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  reportedDate: string;
  scheduledDate: string | null;
  estimatedCost: number;
  description: string;
}

export type InspectionStatus = "Scheduled" | "Completed" | "Action Required" | "Overdue";

export interface InspectionReportedIssue {
  id: string;
  description: string;
}

export interface InspectionPhotoPreview {
  id: string;
  name: string;
  previewUrl: string;
  fileSize?: string;
}

export interface Inspection {
  id: string;
  reference: string;
  type: "Routine Quarterly" | "Move-In Inventory" | "Move-Out Check" | "HMO Safety" | "Mid-Term";
  propertyId: string;
  propertyTitle: string;
  unitCode: string | null;
  branchId: string;
  branchName: string;
  inspectorName: string;
  scheduledDate: string;
  completedDate: string | null;
  status: InspectionStatus;
  findingsCount: number;
  summary: string;
  reportedIssues?: InspectionReportedIssue[];
  photos?: InspectionPhotoPreview[];
}

export type KeyStatus = "In Office" | "Signed Out" | "Overdue" | "Lost";

export interface KeyRecord {
  id: string;
  keyTag: string;
  propertyId: string;
  propertyTitle: string;
  branchId: string;
  branchName: string;
  keyType: "Master Set" | "Front Door" | "Communal Fob" | "Meter Cupboard" | "Spare Set";
  holderName: string | null;
  holderRole: string | null;
  signedOutAt: string | null;
  dueBackAt: string | null;
  status: KeyStatus;
}

export type ComplianceStatus = "Valid" | "Expiring Soon" | "Expired" | "Missing";

export interface ComplianceItem {
  id: string;
  certificateType:
    | "Gas Safety (CP12)"
    | "EICR Electrical"
    | "EPC Rating"
    | "HMO Licence"
    | "Fire Risk Assessment"
    | "Legionella Check";
  certificateNumber: string;
  propertyId: string;
  propertyTitle: string;
  branchId: string;
  branchName: string;
  issuedDate: string | null;
  expiryDate: string | null;
  provider: string;
  status: ComplianceStatus;
  documentName: string | null;
}

export type PaymentStatus = "Paid" | "Pending" | "Partial" | "Overdue";

export interface RentIncomeRecord {
  id: string;
  invoiceNumber: string;
  propertyId: string;
  propertyTitle: string;
  unitCode: string;
  tenantName: string;
  payerType: "Tenant" | "Council";
  branchId: string;
  dueDate: string;
  paidDate: string | null;
  amountDue: number;
  amountPaid: number;
  paymentMethod: "Bank Transfer" | "Direct Debit" | "Council BACS" | "Standing Order";
  status: PaymentStatus;
}

export interface LandlordPayout {
  id: string;
  reference: string;
  landlordId: string;
  landlordName: string;
  branchId: string;
  period: string;
  grossRent: number;
  managementFee: number;
  maintenanceDeductions: number;
  netPayout: number;
  scheduledDate: string;
  status: "Scheduled" | "Processing" | "Paid" | "On Hold";
}

export interface ExpenseRecord {
  id: string;
  reference: string;
  propertyId: string;
  propertyTitle: string;
  branchId: string;
  category: "Maintenance" | "Compliance" | "Utilities" | "Insurance" | "Council Tax" | "Legal";
  vendorName: string;
  date: string;
  amount: number;
  rechargeableToLandlord: boolean;
  status: "Approved" | "Pending Approval" | "Paid" | "Rejected";
  description: string;
}

export interface Contractor {
  id: string;
  code: string;
  companyName: string;
  contactName: string;
  trade: "Plumbing & Gas" | "Electrical" | "General Maintenance" | "Roofing & Structural" | "Compliance & Fire" | "Cleaning & Inventory";
  email: string;
  phone: string;
  branchCoverage: string;
  hourlyRate: number;
  insuranceExpiry: string;
  rating: number;
  activeJobs: number;
  status: "Approved" | "Expiring Insurance" | "Suspended";
}

export interface DocumentFile {
  id: string;
  name: string;
  category:
    | "Lease Agreement"
    | "Compliance Certificate"
    | "Inspection Report"
    | "Landlord Contract"
    | "Invoice"
    | "Template"
    | "Tenant ID"
    | "Passport"
    | "Right to Rent"
    | "Bank Details"
    | "Signed Agreement"
    | "Repair Photo";
  entityType: "Property" | "Tenant" | "Landlord" | "Compliance" | "System Template";
  entityReference: string;
  propertyId: string | null;
  branchId: string;
  uploadedBy: string;
  uploadedAt: string;
  fileSize: string;
  fileType: "PDF" | "DOCX" | "XLSX" | "JPG";
  webViewUrl?: string | null;
  ownerId?: string | null;
  isConfidential?: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: "Compliance" | "Maintenance" | "Finance" | "Tenancy" | "System";
  severity: "info" | "warning" | "critical" | "success";
  timestamp: string;
  read: boolean;
  href: string;
}

export interface SystemSettings {
  organisationName: string;
  tradingName: string;
  companyRegistrationNo: string;
  defaultCurrency: "GBP";
  dateFormat: "DD/MM/YYYY" | "YYYY-MM-DD";
  complianceAlertDays: number;
  leaseRenewalNoticeDays: number;
  defaultManagementFeePercent: number;
  emailDigestEnabled: boolean;
  smsUrgentAlertsEnabled: boolean;
  autoAssignMaintenance: boolean;
}

export interface DashboardSummary {
  overdueRentsCount: number;
  openMaintenanceCount: number;
  expiringCertificates30dCount: number;
  expiringLeasesCount: number;
  inspectionsDueThisMonthCount: number;
  incompletePropertiesCount: number;
  availableVacantCount: number;
  activePropertiesCount: number;
  unavailablePropertiesCount: number;
  councilPlacementsCount: number;
  privateTenanciesCount: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export * from "./property-architecture";
