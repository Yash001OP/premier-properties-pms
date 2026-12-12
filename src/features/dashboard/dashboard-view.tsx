"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Bell, Building2, Home, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PermissionGate } from "@/components/shared/permission-gate";
import { BranchScopeBar } from "@/components/shared/branch-scope-bar";
import { ErrorState, LoadingSkeleton } from "@/components/shared/state-views";
import { useBranch } from "@/hooks/use-branch";
import { dashboardService } from "@/services/api";
import type { DashboardSummary } from "@/types/entities";
import { cn } from "@/lib/utils";

type AlertTone = "critical" | "warning" | "neutral";

interface DashboardAlertRow {
  id: string;
  message: string;
  href: string;
  tone: AlertTone;
}

const ALERT_TONE_STYLES: Record<AlertTone, string> = {
  critical: "border-l-[#C93B3B] bg-[#FBECEC] hover:bg-[#F7E1E1]",
  warning: "border-l-[#D99B26] bg-[#FDF3E3] hover:bg-[#F9EAD2]",
  neutral: "border-l-[#8A8F98] bg-[#EFEFEF] hover:bg-[#E6E6E6]",
};

export function DashboardView() {
  const { activeBranchId, hasBranchAssignment } = useBranch();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSummary = () => {
    if (!hasBranchAssignment) {
      setSummary(null);
      setLoading(false);
      return;
    }
    setError(null);
    dashboardService
      .getSummary(activeBranchId)
      .then((data) => setSummary(data))
      .catch(() => setError("Unable to load dashboard summary."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!hasBranchAssignment) return;
    let active = true;
    dashboardService
      .getSummary(activeBranchId)
      .then((data) => {
        if (!active) return;
        setSummary(data);
        setError(null);
      })
      .catch(() => {
        if (active) setError("Unable to load dashboard summary.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeBranchId, hasBranchAssignment]);

  const alertRows: DashboardAlertRow[] = summary
    ? [
        {
          id: "overdue-rents",
          message: `${summary.overdueRentsCount} rents are overdue.`,
          href: "/finance/rent-income",
          tone: "critical",
        },
        {
          id: "open-maintenance",
          message: `${summary.openMaintenanceCount} maintenance jobs are still open.`,
          href: "/maintenance",
          tone: "critical",
        },
        {
          id: "expiring-certs",
          message: `${summary.expiringCertificates30dCount} certificates are expiring within 30 days.`,
          href: "/compliance",
          tone: "warning",
        },
        {
          id: "expiring-leases",
          message: `${summary.expiringLeasesCount} leases / contracts are expiring soon.`,
          href: "/tenants/leases",
          tone: "warning",
        },
        {
          id: "due-inspections",
          message: `${summary.inspectionsDueThisMonthCount} inspections are due this month.`,
          href: "/maintenance/inspections",
          tone: "neutral",
        },
        {
          id: "incomplete-properties",
          message: `${summary.incompletePropertiesCount} properties are marked as incomplete.`,
          href: "/properties?status=Incomplete",
          tone: "neutral",
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Welcome Header matching approved Dashboard design */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl tracking-tight text-[#111827] sm:text-[26px]">
            <span className="font-normal">Welcome to </span>
            <span className="font-bold text-[#0B1F3B]">Premier Properties</span>
          </h1>
          <p className="mt-1 text-sm text-[#6E6A63]">
            Overview of your properties, tasks and key updates.
          </p>
        </div>
        <PermissionGate permission="properties:write">
          <Button variant="gold" asChild className="h-10 px-5 font-medium">
            <Link href="/properties?action=new">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Property
            </Link>
          </Button>
        </PermissionGate>
      </div>

      {/* Branch Selector below Welcome Header */}
      <BranchScopeBar label="Branch View" variant="dropdown" />

      {!hasBranchAssignment ? (
        <Card className="p-8 text-center">
          <h2 className="text-base font-semibold text-[#102541]">No Branch Assigned</h2>
          <p className="mt-1.5 text-sm text-[#64748B]">
            Your account does not have an assigned branch scope. Contact a Director to configure branch access.
          </p>
        </Card>
      ) : loading ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <LoadingSkeleton rows={6} />
          </Card>
          <Card>
            <LoadingSkeleton rows={5} />
          </Card>
        </div>
      ) : error || !summary ? (
        <ErrorState description={error ?? "Unable to load dashboard."} onRetry={fetchSummary} />
      ) : (
        /* Balanced 2-column layout matching approved Dashboard design */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-stretch">
          {/* Left Card: Alerts */}
          <Card className="flex flex-col p-6">
            <div className="flex items-center gap-2.5">
              <Bell className="h-5 w-5 text-[#1A1A1A]" aria-hidden="true" />
              <h2 className="text-xl font-bold tracking-tight text-[#1A1A1A]">Alerts</h2>
            </div>

            <ul className="mt-5 flex flex-1 flex-col justify-between gap-3.5" aria-label="Operational alerts">
              {alertRows.map((alert) => (
                <li key={alert.id}>
                  <div
                    className={cn(
                      "flex items-center justify-between gap-4 rounded-lg border-l-4 px-4 py-3.5 transition-colors",
                      ALERT_TONE_STYLES[alert.tone]
                    )}
                  >
                    <span className="text-[15px] font-medium text-[#1F2937]">
                      {alert.message}
                    </span>
                    <Link
                      href={alert.href}
                      className="shrink-0 text-sm font-medium text-[#4B5563] underline underline-offset-4 hover:text-[#0B1F3B]"
                    >
                      View
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          {/* Right Column: Properties Card + Tenancy Split Card */}
          <div className="flex flex-col gap-4">
            {/* Properties Summary Card */}
            <Card className="flex flex-1 flex-col justify-between p-6">
              <div>
                <div className="flex items-center gap-2.5">
                  <Building2 className="h-5 w-5 text-[#B08D57]" aria-hidden="true" />
                  <h2 className="text-xl font-bold tracking-tight text-[#1A1A1A]">
                    Properties
                  </h2>
                </div>

                {/* 2x2 KPI Tile Grid */}
                <div className="mt-5 grid grid-cols-2 gap-4">
                  <Link
                    href="/properties?status=Incomplete"
                    className="group flex flex-col items-center justify-center rounded-xl bg-[#F5F1EB] px-4 py-7 text-center transition-colors hover:bg-[#ECE5DA]"
                  >
                    <span className="text-2xl font-bold tracking-tight text-[#111827] sm:text-[26px]">
                      {summary.incompletePropertiesCount}
                    </span>
                    <span className="mt-1.5 text-[15px] font-normal text-[#2F2F2F] group-hover:text-[#0B1F3B]">
                      Incomplete
                    </span>
                  </Link>

                  <Link
                    href="/properties"
                    className="group flex flex-col items-center justify-center rounded-xl bg-[#EFF1F3] px-4 py-7 text-center transition-colors hover:bg-[#E5E8EC]"
                  >
                    <span className="text-2xl font-bold tracking-tight text-[#111827] sm:text-[26px]">
                      {summary.availableVacantCount}
                    </span>
                    <span className="mt-1.5 text-[15px] font-normal text-[#2F2F2F] group-hover:text-[#0B1F3B]">
                      Available / Vacant
                    </span>
                  </Link>

                  <Link
                    href="/properties?status=Active"
                    className="group flex flex-col items-center justify-center rounded-xl bg-[#EFF1F3] px-4 py-7 text-center transition-colors hover:bg-[#E5E8EC]"
                  >
                    <span className="text-2xl font-bold tracking-tight text-[#111827] sm:text-[26px]">
                      {summary.activePropertiesCount}
                    </span>
                    <span className="mt-1.5 text-[15px] font-normal text-[#2F2F2F] group-hover:text-[#0B1F3B]">
                      Active Properties
                    </span>
                  </Link>

                  <Link
                    href="/properties?status=Active"
                    className="group flex flex-col items-center justify-center rounded-xl bg-[#EFF1F3] px-4 py-7 text-center transition-colors hover:bg-[#E5E8EC]"
                  >
                    <span className="text-2xl font-bold tracking-tight text-[#111827] sm:text-[26px]">
                      {summary.unavailablePropertiesCount}
                    </span>
                    <span className="mt-1.5 text-[15px] font-normal text-[#2F2F2F] group-hover:text-[#0B1F3B]">
                      Unavailable
                    </span>
                  </Link>
                </div>
              </div>

              <div className="mt-5">
                <Button asChild className="h-11 w-full rounded-lg text-sm font-semibold">
                  <Link href="/properties">
                    View All Properties
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </Card>

            {/* Bottom Tenancy Split Card: Council Placements | Private Tenancies */}
            <Card className="overflow-hidden">
              <div className="grid grid-cols-1 divide-y divide-[#E5E0D8] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                <Link
                  href="/tenants"
                  className="flex items-center gap-4 px-6 py-5 transition-colors hover:bg-[#FAF8F4]"
                >
                  <Users className="h-7 w-7 shrink-0 text-[#B08D57]" strokeWidth={1.6} aria-hidden="true" />
                  <div>
                    <p className="text-xl font-bold leading-tight text-[#111827]">
                      {summary.councilPlacementsCount}
                    </p>
                    <p className="mt-0.5 text-sm text-[#2F2F2F]">Council Placements</p>
                  </div>
                </Link>

                <Link
                  href="/tenants"
                  className="flex items-center gap-4 px-6 py-5 transition-colors hover:bg-[#FAF8F4]"
                >
                  <Home className="h-7 w-7 shrink-0 text-[#B08D57]" strokeWidth={1.6} aria-hidden="true" />
                  <div>
                    <p className="text-xl font-bold leading-tight text-[#111827]">
                      {summary.privateTenanciesCount}
                    </p>
                    <p className="mt-0.5 text-sm text-[#2F2F2F]">Private Tenancies</p>
                  </div>
                </Link>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
