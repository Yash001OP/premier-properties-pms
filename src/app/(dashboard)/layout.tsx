import React from "react";
import { AppShell } from "@/components/layout/app-shell";
import { AdminStoreProvider } from "@/features/administration/context/admin-store-context";
import { LandlordsStoreProvider } from "@/features/landlords/context/landlords-store-context";
import { TenantsStoreProvider } from "@/features/tenants/context/tenants-store-context";

export default function DashboardGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AdminStoreProvider>
      <LandlordsStoreProvider>
        <TenantsStoreProvider>
          <AppShell>{children}</AppShell>
        </TenantsStoreProvider>
      </LandlordsStoreProvider>
    </AdminStoreProvider>
  );
}
