
"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { TopNavbar } from "@/components/layout/top-navbar";
import { IS_MOCK_MODE } from "@/lib/api-client";
import { useAuth } from "@/hooks/use-auth";
import { useBranch } from "@/hooks/use-branch";

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading, mfaRequired, mfaSetupRequired } = useAuth();

  const {
    activeBranchName,
    activeBranchId,
    canAccessAllBranches,
    hasBranchAssignment,
    setActiveBranchId,
  } = useBranch();

  useEffect(() => {
    if (!IS_MOCK_MODE && !authLoading && (!isAuthenticated || mfaRequired || mfaSetupRequired)) {
      router.replace("/login");
    }
  }, [authLoading, isAuthenticated, mfaRequired, mfaSetupRequired, router]);

  if (!IS_MOCK_MODE && (authLoading || !isAuthenticated)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F1E9] text-[#252B35]">
        <div className="flex flex-col items-center gap-3 text-sm text-[#6B7280]">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#B8955C] border-t-transparent" />
          <span>
            {authLoading
              ? "Verifying session..."
              : "Redirecting to sign in..."}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F1E9] text-[#252B35]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[#B8955C] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      <TopNavbar />

      {(IS_MOCK_MODE || activeBranchId !== "all") && (
        <div className="border-b border-[#E5E7EB] bg-[#FAF8F4]">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-xs text-[#6B7280] sm:px-6">
            <div className="flex items-center gap-2">
              {IS_MOCK_MODE && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#B8955C]/15 px-2.5 py-0.5 font-medium text-[#8E6F3E]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[#B8955C]"
                    aria-hidden="true"
                  />
                  Mock Data Mode — session changes are not persisted to a backend
                </span>
              )}
            </div>

            {hasBranchAssignment && activeBranchId !== "all" && (
              <div className="flex items-center gap-2">
                <span>
                  {canAccessAllBranches
                    ? "Filtered by branch:"
                    : "Assigned branch:"}{" "}
                  <strong className="text-[#102541]">
                    {activeBranchName}
                  </strong>
                </span>

                {canAccessAllBranches && (
                  <button
                    type="button"
                    onClick={() => setActiveBranchId("all")}
                    className="font-medium text-[#B8955C] hover:underline cursor-pointer"
                  >
                    Show all
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <main
        id="main-content"
        className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6"
      >
        {children}
      </main>
    </div>
  );
}
