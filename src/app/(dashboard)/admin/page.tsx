import React, { Suspense } from "react";
import { AdminSettingsView } from "@/features/administration/admin-settings-view";
import { LoadingSkeleton } from "@/components/shared/state-views";

export default function AdminPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={6} />}>
      <AdminSettingsView />
    </Suspense>
  );
}
