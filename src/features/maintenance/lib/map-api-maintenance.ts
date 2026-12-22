import type { Contractor, MaintenanceJob, Property, Unit } from "@/types/entities";
import { inferBranchFromAddress } from "@/features/landlords/data/landlords-module-data";
import type {
  ContractorDirectoryEntry,
  InternalStaffEntry,
  MaintenanceJobRecord,
  MaintenanceJobStatus,
  MaintenancePriority,
  MaintenancePropertyOption,
} from "@/features/maintenance/data/maintenance-module-data";

function mapStatus(status: MaintenanceJob["status"]): MaintenanceJobStatus {
  if (status === "Assigned") return "Assigned";
  if (status === "In Progress") return "In Progress";
  if (status === "Awaiting Parts") return "Awaiting Invoice";
  if (status === "Completed") return "Completed";
  return "New / Reported";
}

function mapPriority(priority: MaintenanceJob["priority"]): MaintenancePriority {
  if (priority === "Emergency") return "Emergency";
  if (priority === "Urgent") return "Urgent";
  return "Routine";
}

export function mapApiJobToRecord(
  job: MaintenanceJob,
  property?: Property
): MaintenanceJobRecord {
  const branch = inferBranchFromAddress(
    property?.city ?? job.branchName,
    property?.postcode ?? ""
  );
  return {
    id: job.id,
    ticketId: job.jobNumber,
    propertyId: job.propertyId,
    propertyName: job.propertyTitle,
    postcode: property?.postcode ?? "",
    branch,
    unitName: job.unitCode ?? "",
    issueTitle: job.title,
    issueDescription: job.description,
    priority: mapPriority(job.priority),
    source: "Staff",
    status: mapStatus(job.status),
    paymentResponsibility: "Landlord Deduction",
    estimatedCost: job.estimatedCost,
    assignee: job.contractorId
      ? {
          id: job.contractorId,
          assigneeType: "Contractor",
          companyName: job.contractorName ?? "Assigned contractor",
          contactPerson: job.contractorName ?? "Contractor",
          phone: "",
          email: "",
          contractorType: "General Maintenance",
        }
      : job.assignedUserId
      ? {
          id: job.assignedUserId,
          assigneeType: "Internal Staff",
          employeeName: job.assignedUserName ?? "Assigned staff",
          assignedBranch: branch,
          jobRole: "Staff",
          phone: "",
          email: "",
        }
      : null,
    reportedDate: job.reportedDate,
    reportedAt: job.reportedDate,
    reportedBy: job.reportedBy,
    workCompleted: job.status === "Completed",
    invoiceRequired: Boolean(job.contractorId),
    invoiceSubmitted: job.status === "Completed",
    invoice: null,
    beforePhotos: [],
    afterPhotos: [],
    activityHistory: [
      {
        id: `${job.id}-loaded`,
        title: "Job loaded",
        description: `${job.jobNumber} loaded from the live maintenance API.`,
        timestamp: job.reportedDate,
        actor: job.reportedBy,
      },
    ],
  };
}

export function mapApiStaff(staff: {
  id: string;
  name: string;
  email: string;
  phone: string;
  roleLabel: string;
  branchName: string;
}): InternalStaffEntry {
  return {
    id: staff.id,
    assigneeType: "Internal Staff",
    employeeName: staff.name,
    assignedBranch: inferBranchFromAddress(staff.branchName, ""),
    jobRole: staff.roleLabel,
    phone: staff.phone,
    email: staff.email,
  };
}

export function mapApiContractor(contractor: Contractor): ContractorDirectoryEntry {
  return {
    id: contractor.id,
    assigneeType: "Contractor",
    companyName: contractor.companyName,
    contactPerson: contractor.contactName,
    phone: contractor.phone,
    email: contractor.email,
    contractorType: contractor.trade,
  };
}

export function mapApiProperties(
  properties: Property[],
  units: Unit[]
): MaintenancePropertyOption[] {
  return properties.map((property) => ({
    propertyId: property.id,
    propertyName: property.title,
    postcode: property.postcode,
    propertyType:
      property.type === "HMO" ? "HMO" : property.type === "House" ? "House" : "Flat",
    branch: inferBranchFromAddress(property.city, property.postcode),
    units: units
      .filter((unit) => unit.propertyId === property.id)
      .map((unit) => ({
        unitName: unit.unitNumber || unit.code,
        floor: unit.floor || "—",
        occupancy: unit.status === "Occupied" ? "Occupied" : "Vacant",
      })),
  }));
}
