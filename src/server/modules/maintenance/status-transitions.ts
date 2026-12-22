import { MaintenanceStatus } from "@prisma/client";

export const VALID_STATUS_TRANSITIONS: Record<MaintenanceStatus, MaintenanceStatus[]> = {
  OPEN: ["ASSIGNED", "IN_PROGRESS", "AWAITING_PARTS", "COMPLETED", "CANCELLED"],
  ASSIGNED: ["OPEN", "IN_PROGRESS", "AWAITING_PARTS", "COMPLETED", "CANCELLED"],
  IN_PROGRESS: ["ASSIGNED", "AWAITING_PARTS", "AWAITING_INVOICE", "COMPLETED", "CANCELLED"],
  AWAITING_PARTS: ["IN_PROGRESS", "AWAITING_INVOICE", "COMPLETED", "CANCELLED"],
  AWAITING_INVOICE: ["COMPLETED", "CANCELLED"],
  COMPLETED: ["IN_PROGRESS"],
  CANCELLED: ["OPEN"],
};

export function isValidMaintenanceTransition(
  from: MaintenanceStatus,
  to: MaintenanceStatus
): boolean {
  if (from === to) return true;
  return VALID_STATUS_TRANSITIONS[from].includes(to);
}
