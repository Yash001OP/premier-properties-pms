"use client";

import React, { useEffect, useState } from "react";
import { RoleGuard } from "@/components/shared/role-guard";
import { PageHeader } from "@/components/layout/page-header";
import { apiRequest } from "@/lib/api-client";

interface QueueSummary {
  redis: boolean;
  boardPath?: string;
  queues: Array<{ name: string; counts: Record<string, number> }>;
}

export default function AdminQueuesPage() {
  const [summary, setSummary] = useState<QueueSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<QueueSummary>("/admin/queues")
      .then(setSummary)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load queues"));
  }, []);

  return (
    <RoleGuard allowedRoles={["director"]}>
      <div className="space-y-5">
        <PageHeader
          title="Background queues"
          subtitle="Bull Board is restricted to Director accounts."
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        {summary && (
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 text-sm">
            <p className="font-semibold text-[#102541]">
              Redis: {summary.redis ? "connected" : "unavailable"}
            </p>
            <ul className="mt-3 space-y-2">
              {summary.queues.map((queue) => (
                <li key={queue.name}>
                  {queue.name}: waiting {queue.counts.waiting ?? 0}, active {queue.counts.active ?? 0},
                  failed {queue.counts.failed ?? 0}
                </li>
              ))}
            </ul>
          </div>
        )}
        <iframe
          title="Bull Board"
          src="/api/v1/admin/queues/board"
          className="h-[720px] w-full rounded-xl border border-[#E5E7EB] bg-white"
        />
      </div>
    </RoleGuard>
  );
}
