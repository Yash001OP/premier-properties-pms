"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { RoleGuard } from "@/components/shared/role-guard";
import { Card } from "@/components/ui/card";
import { EmployeeFormFields } from "@/features/administration/components/employee-dialogs";
import { useAdminStore } from "@/features/administration/context/admin-store-context";
import { getEmployeeFullName } from "@/features/administration/data/admin-module-data";

export function AddEmployeeView() {
  const router = useRouter();
  const { branches, employees, addEmployee } = useAdminStore();

  return (
    <RoleGuard requiredPermission="employees:write">
      <div className="mx-auto max-w-3xl space-y-5">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1 font-medium text-[#64748B] transition-colors hover:text-[#102541]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Admin
          </Link>
          <span className="text-[#9CA3AF]">/</span>
          <Link
            href="/admin/employees"
            className="font-medium text-[#64748B] transition-colors hover:text-[#102541]"
          >
            Employee Management
          </Link>
          <span className="text-[#9CA3AF]">/</span>
          <span className="font-semibold text-[#102541]">Add Employee</span>
        </nav>

        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#B8955C]/25 bg-[#F7EFE1] text-[#B8955C]">
            <UserPlus className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#102541]">
              Add Employee
            </h1>
            <p className="mt-0.5 text-sm text-[#64748B]">
              Create a new staff profile, assign role permissions, and link branch access.
            </p>
          </div>
        </div>

        <Card className="border-[#E5E7EB] bg-white p-6 shadow-xs">
          <EmployeeFormFields
            branches={branches}
            existingEmails={employees.map((e) => e.email)}
            submitLabel="Create Employee"
            onCancel={() => router.push("/admin/employees")}
            onSubmit={async (input) => {
              try {
                const created = await addEmployee(input);
                toast.success(
                  `${getEmployeeFullName(created)} added to Employee Directory (${created.status}).`
                );
                router.push(`/admin/employees/${created.id}`);
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "Unable to create employee.");
              }
            }}
          />
        </Card>
      </div>
    </RoleGuard>
  );
}
