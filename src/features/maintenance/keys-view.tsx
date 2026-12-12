"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { KeyRound, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { ModuleRouteTabs } from "@/components/navigation/module-tabs";
import { StatusBadge } from "@/components/shared/status-badge";
import { PermissionGate } from "@/components/shared/permission-gate";
import { RoleGuard } from "@/components/shared/role-guard";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MAINTENANCE_TABS } from "@/features/maintenance/maintenance-jobs-view";
import { useBranch } from "@/hooks/use-branch";
import { usePermissions } from "@/hooks/use-permissions";
import { keysService } from "@/services/api";
import { canonicalPropertiesService } from "@/services/api/canonical-properties-service";
import type { KeyRecord } from "@/types/entities";
import { formatDate } from "@/lib/utils";
import { getBranchDisplayName } from "@/lib/branch-display";

interface KeyRegisterRow extends KeyRecord {
  propertyCode: string | null;
  canonicalPropertyId: string | null;
  isSessionPreview?: boolean;
}

export function KeyRegisterView() {
  return (
    <RoleGuard requiredPermission="keys:view">
      <KeyRegisterViewContent />
    </RoleGuard>
  );
}

function KeyRegisterViewContent() {
  const searchParams = useSearchParams();
  const { activeBranchId, hasBranchAssignment, canAccessBranch } = useBranch();
  const { can } = usePermissions();
  const canWriteKeys = can("keys:write");
  const urlKeyTag = searchParams.get("keyTag")?.trim() ?? "";
  const [clearedKeyTag, setClearedKeyTag] = useState<string | null>(null);
  const focusedKeyTag = clearedKeyTag === urlKeyTag ? "" : urlKeyTag;
  const [keys, setKeys] = useState<KeyRecord[]>([]);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [sessionKeyOverrides, setSessionKeyOverrides] = useState<Record<string, Partial<KeyRecord>>>({});
  const [loading, setLoading] = useState(true);
  const [signOutTarget, setSignOutTarget] = useState<KeyRegisterRow | null>(null);
  const [returnTarget, setReturnTarget] = useState<KeyRegisterRow | null>(null);

  const [holderName, setHolderName] = useState("");
  const [holderRole, setHolderRole] = useState("Contractor");
  const [dueBackAt, setDueBackAt] = useState("2026-12-06");

  useEffect(() => {
    return canonicalPropertiesService.subscribe(() => {
      setSessionVersion((v) => v + 1);
    });
  }, []);

  useEffect(() => {
    let active = true;
    if (!hasBranchAssignment || !activeBranchId) {
      return () => {
        active = false;
      };
    }
    keysService
      .list(activeBranchId)
      .then((data) => {
        if (!active) return;
        setKeys(data.filter((k) => canAccessBranch(k.branchId)));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeBranchId, hasBranchAssignment, canAccessBranch]);

  const scopedKeys = useMemo<KeyRegisterRow[]>(() => {
    if (!hasBranchAssignment || !activeBranchId) return [];
    void sessionVersion;

    const baseRows: KeyRegisterRow[] = keys
      .filter((k) => canAccessBranch(k.branchId))
      .map((k) => {
        const linked = canonicalPropertiesService.getPropertyCodeForKeySync(
          k.keyTag,
          k.propertyId
        );
        return {
          ...k,
          propertyCode: linked.propertyCode,
          canonicalPropertyId: linked.canonicalPropertyId,
        };
      });

    const existingTags = new Set(baseRows.map((r) => r.keyTag.toLowerCase()));
    const sessionRows: KeyRegisterRow[] = canonicalPropertiesService
      .listSessionPropertyKeysSync(activeBranchId)
      .filter(({ key }) => canAccessBranch(key.branchId))
      .filter(({ key }) => !existingTags.has(key.keyTag.toLowerCase()))
      .map(({ key, propertyCode, propertyTitle }) => {
        const override = sessionKeyOverrides[key.id];
        return {
          id: key.id,
          keyTag: key.keyTag,
          propertyId: key.propertyId ?? key.id,
          propertyTitle: propertyTitle ?? key.notes ?? "New Property",
          branchId: key.branchId,
          branchName: key.branchName,
          keyType: key.keyType,
          holderName: override?.holderName !== undefined ? override.holderName : key.holderName,
          holderRole: override?.holderRole !== undefined ? override.holderRole : key.holderRole,
          signedOutAt: override?.signedOutAt !== undefined ? override.signedOutAt : key.signedOutAt,
          dueBackAt: override?.dueBackAt !== undefined ? override.dueBackAt : key.dueBackAt,
          status: override?.status ?? key.status,
          notes: key.notes,
          propertyCode,
          canonicalPropertyId: key.propertyId ?? null,
          isSessionPreview: true,
        };
      });

    return [...sessionRows, ...baseRows];
  }, [keys, hasBranchAssignment, activeBranchId, canAccessBranch, sessionVersion, sessionKeyOverrides]);

  const isTableLoading = hasBranchAssignment && activeBranchId ? loading : false;

  const displayedKeys = useMemo(() => {
    if (!focusedKeyTag) return scopedKeys;
    const normalized = focusedKeyTag.toLowerCase();
    return scopedKeys.filter((k) => k.keyTag.toLowerCase() === normalized);
  }, [scopedKeys, focusedKeyTag]);

  const handleConfirmSignOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteKeys) return;
    if (!signOutTarget || !holderName.trim()) return;
    if (signOutTarget.isSessionPreview) {
      setSessionKeyOverrides((prev) => ({
        ...prev,
        [signOutTarget.id]: {
          holderName: holderName.trim(),
          holderRole,
          dueBackAt,
          signedOutAt: new Date().toISOString().slice(0, 10),
          status: "Signed Out",
        },
      }));
      toast.success(`${signOutTarget.keyTag} signed out to ${holderName.trim()} (Session preview)`);
      setSignOutTarget(null);
      setHolderName("");
      return;
    }
    const updated = await keysService.signOut(signOutTarget.id, holderName, holderRole, dueBackAt);
    setKeys((prev) => prev.map((k) => (k.id === updated.id ? updated : k)));
    setSignOutTarget(null);
    setHolderName("");
    toast.success(`${updated.keyTag} signed out to ${updated.holderName} (Mock preview)`);
  };

  const handleConfirmReturn = async () => {
    if (!canWriteKeys) return;
    if (!returnTarget) return;
    if (returnTarget.isSessionPreview) {
      setSessionKeyOverrides((prev) => ({
        ...prev,
        [returnTarget.id]: {
          holderName: null,
          holderRole: null,
          dueBackAt: null,
          signedOutAt: null,
          status: "In Office",
        },
      }));
      toast.success(`${returnTarget.keyTag} returned to branch cabinet (Session preview)`);
      setReturnTarget(null);
      return;
    }
    const updated = await keysService.returnKey(returnTarget.id);
    setKeys((prev) => prev.map((k) => (k.id === updated.id ? updated : k)));
    setReturnTarget(null);
    toast.success(`${updated.keyTag} returned to branch cabinet (Mock preview)`);
  };

  const columns = useMemo<DataTableColumn<KeyRegisterRow>[]>(
    () => [
      {
        accessorKey: "keyTag",
        header: "Key Tag",
        cell: ({ row }) => <span className="font-mono font-semibold text-[#0B1F3B]">{row.original.keyTag}</span>,
      },
      {
        accessorKey: "propertyCode",
        header: "Property Code",
        cell: ({ row }) => {
          const { propertyCode, canonicalPropertyId } = row.original;
          if (!propertyCode) {
            return <span className="text-xs text-[#8A8F98]">—</span>;
          }
          if (canonicalPropertyId) {
            return (
              <Link
                href={`/properties/${canonicalPropertyId}`}
                className="inline-flex items-center rounded bg-[#102541] px-2 py-0.5 font-mono text-xs font-semibold text-white transition-colors hover:bg-[#B8955C]"
                title={`Open property ${propertyCode}`}
              >
                {propertyCode}
              </Link>
            );
          }
          return (
            <span className="inline-flex items-center rounded bg-[#102541] px-2 py-0.5 font-mono text-xs font-semibold text-white">
              {propertyCode}
            </span>
          );
        },
      },
      {
        accessorKey: "propertyTitle",
        header: "Property",
        cell: ({ row }) => (
          <div>
            <p className="font-semibold text-[#0B1F3B]">{row.original.propertyTitle}</p>
            <p className="text-xs text-[#8A8F98]">
              {row.original.keyType} · {getBranchDisplayName(row.original.branchId, row.original.branchName)}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "holderName",
        header: "Current Holder",
        cell: ({ row }) => (
          <span>
            {row.original.holderName
              ? `${row.original.holderName} (${row.original.holderRole ?? "Staff"})`
              : "Branch Key Cabinet"}
          </span>
        ),
      },
      {
        accessorKey: "dueBackAt",
        header: "Due Back",
        cell: ({ row }) => <span>{formatDate(row.original.dueBackAt)}</span>,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} showDot />,
      },
      {
        id: "actions",
        header: "Action",
        enableSorting: false,
        cell: ({ row }) => (
          <PermissionGate permission="keys:write">
            {row.original.status === "In Office" ? (
              <Button variant="outline" size="sm" onClick={() => setSignOutTarget(row.original)}>
                Sign Out
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setReturnTarget(row.original)}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Return Key
              </Button>
            )}
          </PermissionGate>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Key Register"
        subtitle="Audit master sets, communal fobs, contractor sign-outs, and overdue key returns."
        icon={<KeyRound className="h-5 w-5" aria-hidden="true" />}
      />

      <ModuleRouteTabs items={MAINTENANCE_TABS} ariaLabel="Maintenance module sections" />

      <Card className="p-5 space-y-4">
        {focusedKeyTag && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E0D8] bg-[#FAF8F4] px-3.5 py-2 text-xs">
            <span className="text-[#252B35]">
              Filtered to key record{" "}
              <span className="font-mono font-semibold text-[#102541]">{focusedKeyTag}</span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setClearedKeyTag(urlKeyTag)}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Show all keys
            </Button>
          </div>
        )}
        <DataTable
          data={displayedKeys}
          columns={columns}
          caption="Branch key register"
          showSearch
          searchPlaceholder="Search key tag, property code, property, or holder..."
          isLoading={isTableLoading}
          emptyTitle={
            focusedKeyTag
              ? "Key record unavailable in your branch scope"
              : "No key records found"
          }
          emptyDescription={
            focusedKeyTag
              ? `No accessible key record matching "${focusedKeyTag}" was found for your current branch scope.`
              : "No key records match the current filter."
          }
          emptyAction={
            focusedKeyTag ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setClearedKeyTag(urlKeyTag)}
              >
                Show all keys
              </Button>
            ) : undefined
          }
        />
      </Card>

      <Dialog open={Boolean(signOutTarget)} onOpenChange={(o) => !o && setSignOutTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sign Out {signOutTarget?.keyTag}</DialogTitle>
            <DialogDescription>{signOutTarget?.propertyTitle}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmSignOut} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="kr-holder">Recipient Name</Label>
              <Input
                id="kr-holder"
                required
                placeholder="Contractor or staff name"
                value={holderName}
                onChange={(e) => setHolderName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="kr-role">Role</Label>
                <Input
                  id="kr-role"
                  value={holderRole}
                  onChange={(e) => setHolderRole(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="kr-due">Due Back Date</Label>
                <Input
                  id="kr-due"
                  type="date"
                  required
                  value={dueBackAt}
                  onChange={(e) => setDueBackAt(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSignOutTarget(null)}>Cancel</Button>
              <Button type="submit">Confirm Sign-Out</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(returnTarget)}
        onOpenChange={(o) => !o && setReturnTarget(null)}
        title={`Confirm Return of ${returnTarget?.keyTag ?? ""}`}
        description={`Confirm that ${returnTarget?.keyType} for ${returnTarget?.propertyTitle} has been returned to the branch key cabinet.`}
        confirmLabel="Mark Returned"
        onConfirm={handleConfirmReturn}
      />
    </div>
  );
}
