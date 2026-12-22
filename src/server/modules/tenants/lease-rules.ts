import { BusinessRuleError } from "@/server/http/errors";

const ACTIVE_LEASE_STATUSES = new Set([
  "ACTIVE",
  "EXPIRING_SOON",
  "PENDING_RENEWAL",
]);

export function assertLeaseDateOrder(startDate: string | Date, endDate: string | Date): void {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new BusinessRuleError("Lease start and end dates must be valid dates");
  }
  if (end.getTime() <= start.getTime()) {
    throw new BusinessRuleError("Lease end date must be after the start date");
  }
}

export function leaseRangesOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date
): boolean {
  return aStart.getTime() <= bEnd.getTime() && bStart.getTime() <= aEnd.getTime();
}

export function isActiveLeaseStatus(status: string): boolean {
  return ACTIVE_LEASE_STATUSES.has(status);
}

export function assertNoLeaseOverlap(
  candidate: { startDate: Date; endDate: Date; status: string },
  existing: Array<{ id: string; startDate: Date; endDate: Date; status: string }>,
  ignoreLeaseId?: string
): void {
  if (!isActiveLeaseStatus(candidate.status)) return;

  const conflict = existing.find((lease) => {
    if (ignoreLeaseId && lease.id === ignoreLeaseId) return false;
    if (!isActiveLeaseStatus(lease.status)) return false;
    return leaseRangesOverlap(
      candidate.startDate,
      candidate.endDate,
      lease.startDate,
      lease.endDate
    );
  });

  if (conflict) {
    throw new BusinessRuleError(
      "Lease dates overlap an existing active lease on this unit"
    );
  }
}
