"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Building2, FileText, Settings, Shield, Users } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { ModuleRouteTabs } from "@/components/navigation/module-tabs";
import { RoleGuard } from "@/components/shared/role-guard";
import { PermissionGate } from "@/components/shared/permission-gate";
import { LoadingSkeleton } from "@/components/shared/state-views";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAdminStore } from "@/features/administration/context/admin-store-context";
import { ADMIN_ROLES } from "@/features/administration/data/admin-module-data";
import { adminService, eSignService, type AdobeSignStatus } from "@/services/api";
import { apiRequest, IS_MOCK_MODE } from "@/lib/api-client";
import type { SystemSettings } from "@/types/entities";

export const ADMIN_TABS = [
  { label: "Admin Settings", href: "/admin" },
  { label: "Employee Management", href: "/admin/employees" },
  { label: "Roles & Permissions", href: "/admin/roles" },
  { label: "Activity / Audit Log", href: "/admin/audit-log" },
  { label: "Branch Management", href: "/admin/branches" },
];

export function AdminSettingsView() {
  const { employees, branches, auditLogs } = useAdminStore();
  const searchParams = useSearchParams();
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [adobeConnecting, setAdobeConnecting] = useState(false);
  const [adobeStatus, setAdobeStatus] = useState<AdobeSignStatus | null>(null);
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [drivePocRunning, setDrivePocRunning] = useState(false);
  const [driveStatus, setDriveStatus] = useState<{
    configured: boolean;
    connected: boolean;
    accountEmail: string | null;
  } | null>(null);
  const [drivePocResult, setDrivePocResult] = useState<{
    folderId: string;
    fileId: string;
    openUrl: string;
  } | null>(null);
  const [driveFlags, setDriveFlags] = useState<
    Array<{ id: string; status: string; entityId: string | null; error: string | null }>
  >([]);

  useEffect(() => {
    adminService.getSettings().then(setSettings);
  }, []);

  useEffect(() => {
    if (IS_MOCK_MODE) return;
    apiRequest<
      Array<{ id: string; status: string; entityId: string | null; error: string | null }>
    >("/integrations/drive/reconciliation")
      .then(setDriveFlags)
      .catch(() => setDriveFlags([]));
  }, []);

  useEffect(() => {
    if (IS_MOCK_MODE) return;
    eSignService
      .getAdobeStatus()
      .then(setAdobeStatus)
      .catch(() =>
        setAdobeStatus({
          configured: false,
          connected: false,
          sandbox: false,
          accountEmail: null,
        })
      );
  }, []);

  useEffect(() => {
    if (IS_MOCK_MODE) return;
    apiRequest<{ configured: boolean; connected: boolean; accountEmail: string | null }>(
      "/integrations/google-drive/status"
    )
      .then(setDriveStatus)
      .catch(() =>
        setDriveStatus({ configured: false, connected: false, accountEmail: null })
      );
  }, []);

  useEffect(() => {
    const adobe = searchParams.get("adobe");
    if (adobe === "connected") {
      toast.success("Adobe Sign connected");
      eSignService.getAdobeStatus().then(setAdobeStatus).catch(() => undefined);
    }
    if (adobe === "error") {
      toast.error(searchParams.get("message") || "Adobe Sign connection failed");
    }
    const drive = searchParams.get("drive");
    if (drive === "connected") {
      toast.success("Google Drive connected");
      apiRequest<{ configured: boolean; connected: boolean; accountEmail: string | null }>(
        "/integrations/google-drive/status"
      )
        .then(setDriveStatus)
        .catch(() => undefined);
    }
    if (drive === "error") {
      toast.error(searchParams.get("message") || "Google Drive connection failed");
    }
  }, [searchParams]);

  const handleConnectDrive = async () => {
    setDriveConnecting(true);
    try {
      const result = await apiRequest<{
        configured: boolean;
        authUrl: string | null;
        state: string;
      }>("/integrations/google-drive/auth-url");
      if (!result.configured || !result.authUrl) {
        toast.error(
          "Google Drive is not configured. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then restart the app."
        );
        return;
      }
      window.location.assign(result.authUrl);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start Google Drive connection");
    } finally {
      setDriveConnecting(false);
    }
  };

  const handleDrivePoc = async () => {
    setDrivePocRunning(true);
    try {
      const result = await apiRequest<{
        folderId: string;
        fileId: string;
        openUrl: string;
      }>("/integrations/google-drive/poc", { method: "POST" });
      setDrivePocResult(result);
      toast.success("Drive proof of concept file created");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Drive proof of concept failed");
    } finally {
      setDrivePocRunning(false);
    }
  };

  const handleConnectAdobe = async () => {
    setAdobeConnecting(true);
    try {
      const result = await eSignService.getAdobeAuthUrl();
      if (!result.configured || !result.authUrl) {
        toast.error(
          "Adobe Sign is not configured. Add ADOBE_CLIENT_ID and ADOBE_CLIENT_SECRET, then restart the app."
        );
        return;
      }
      window.location.assign(result.authUrl);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start Adobe Sign connection");
    } finally {
      setAdobeConnecting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const updated = await adminService.updateSettings(settings);
      setSettings(updated);
      toast.success("Admin settings saved (Mock preview — not persisted to backend)");
    } finally {
      setSaving(false);
    }
  };

  return (
    <RoleGuard requiredPermission="admin:view">
      <div className="space-y-6">
        <PageHeader
          title="Admin Settings"
          subtitle="Configure agency defaults, statutory reminder lead times, and notification preferences."
          icon={<Settings className="h-5 w-5" aria-hidden="true" />}
        />

        <ModuleRouteTabs items={ADMIN_TABS} ariaLabel="Administration sections" />

        {!IS_MOCK_MODE && (
          <Card>
            <CardHeader>
              <CardTitle>Adobe Acrobat Sign</CardTitle>
              <CardDescription>
                Connect the Premier Properties Adobe Sign account used to send lease agreements.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-[#64748B]">
                {adobeStatus?.connected
                  ? `Connected${adobeStatus.accountEmail ? ` as ${adobeStatus.accountEmail}` : ""}.`
                  : adobeStatus?.configured
                    ? "Adobe Sign credentials are configured. Connect the Adobe account to send live agreements."
                    : "Adobe Sign Client ID and Secret are missing. Live e-signature stays blocked until those values are set."}
              </p>
              <Button
                type="button"
                variant="gold"
                disabled={adobeConnecting || Boolean(adobeStatus?.connected)}
                onClick={() => void handleConnectAdobe()}
              >
                {adobeStatus?.connected
                  ? "Adobe Sign connected"
                  : adobeConnecting
                    ? "Opening Adobe..."
                    : "Connect Adobe Sign"}
              </Button>
            </CardContent>
          </Card>
        )}

        {!IS_MOCK_MODE && (
          <Card>
            <CardHeader>
              <CardTitle>Google Drive</CardTitle>
              <CardDescription>
                Connect the client Drive account, then create a test folder and open a test file.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-[#64748B]">
                {driveStatus?.connected
                  ? `Connected${driveStatus.accountEmail ? ` as ${driveStatus.accountEmail}` : ""}.`
                  : driveStatus?.configured
                    ? "Drive credentials are configured. Connect the client Drive account."
                    : "Google Client ID and Secret are missing. Drive OAuth stays blocked until those values are set."}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="gold"
                  disabled={driveConnecting || Boolean(driveStatus?.connected)}
                  onClick={() => void handleConnectDrive()}
                >
                  {driveStatus?.connected
                    ? "Google Drive connected"
                    : driveConnecting
                      ? "Opening Google..."
                      : "Connect Google Drive"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!driveStatus?.connected || drivePocRunning}
                  onClick={() => void handleDrivePoc()}
                >
                  {drivePocRunning ? "Running POC..." : "Create folder and test file"}
                </Button>
                <Button type="button" variant="outline" asChild>
                  <Link href="/admin/queues">Open Bull Board</Link>
                </Button>
              </div>
              {drivePocResult && (
                <p className="text-sm text-[#102541]">
                  Test file ready.{" "}
                  <a
                    href={drivePocResult.openUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                  >
                    Open test file
                  </a>
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {!IS_MOCK_MODE && (
          <Card>
            <CardHeader>
              <CardTitle>Drive reconciliation flags</CardTitle>
              <CardDescription>
                Moved or deleted files from the nightly Drive reconciliation job.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {driveFlags.length === 0 ? (
                <p className="text-sm text-[#64748B]">No Drive file flags recorded.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {driveFlags.map((flag) => (
                    <li key={flag.id} className="rounded-md border border-[#E5E7EB] px-3 py-2">
                      <span className="font-semibold text-[#102541]">{flag.status}</span>
                      {" · "}
                      {flag.entityId ?? "unknown document"}
                      {flag.error ? ` — ${flag.error}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        )}

        {/* Administration Quick Navigation Hub */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Link
            href="/admin/employees"
            className="group flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-xs transition-all hover:border-[#B8955C] hover:shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F7EFE1] text-[#B8955C]">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-[#F1F3F6] px-2.5 py-0.5 text-xs font-semibold text-[#102541]">
                {employees.length} Staff
              </span>
            </div>
            <div className="mt-3">
              <p className="font-semibold text-[#102541] group-hover:text-[#B8955C]">
                Employee Management
              </p>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Manage staff accounts, roles, and branch assignments.
              </p>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#102541] group-hover:text-[#B8955C]">
              Open directory
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Link>

          <Link
            href="/admin/roles"
            className="group flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-xs transition-all hover:border-[#B8955C] hover:shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EBF2FF] text-[#102541]">
                <Shield className="h-5 w-5" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-[#F1F3F6] px-2.5 py-0.5 text-xs font-semibold text-[#102541]">
                {ADMIN_ROLES.length} Roles
              </span>
            </div>
            <div className="mt-3">
              <p className="font-semibold text-[#102541] group-hover:text-[#B8955C]">
                Roles &amp; Permissions
              </p>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Configure module-level View, Create, Edit, Delete, and Export access.
              </p>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#102541] group-hover:text-[#B8955C]">
              Configure matrix
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Link>

          <Link
            href="/admin/audit-log"
            className="group flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-xs transition-all hover:border-[#B8955C] hover:shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#FEF3C7] text-[#D97706]">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-[#F1F3F6] px-2.5 py-0.5 text-xs font-semibold text-[#102541]">
                {auditLogs.length} Events
              </span>
            </div>
            <div className="mt-3">
              <p className="font-semibold text-[#102541] group-hover:text-[#B8955C]">
                Activity / Audit Log
              </p>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Read-only operational audit trail restricted to Director accounts.
              </p>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#102541] group-hover:text-[#B8955C]">
              Inspect audit trail
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Link>

          <Link
            href="/admin/branches"
            className="group flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-xs transition-all hover:border-[#B8955C] hover:shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#16A34A]">
                <Building2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-[#F1F3F6] px-2.5 py-0.5 text-xs font-semibold text-[#102541]">
                {branches.filter((b) => b.status === "Active").length} Active
              </span>
            </div>
            <div className="mt-3">
              <p className="font-semibold text-[#102541] group-hover:text-[#B8955C]">
                Branch Management
              </p>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Manage offices, assigned staff, branch properties, and performance.
              </p>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#102541] group-hover:text-[#B8955C]">
              Manage branches
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Link>
        </div>

        {!settings ? (
          <Card>
            <LoadingSkeleton rows={5} />
          </Card>
        ) : (
          <form onSubmit={handleSave} className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Organisation Profile</CardTitle>
                  <CardDescription>Displayed on landlord statements and notices</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="org-name">Legal Organisation Name</Label>
                    <Input
                      id="org-name"
                      value={settings.organisationName}
                      onChange={(e) => setSettings({ ...settings, organisationName: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="trade-name">Trading Name</Label>
                    <Input
                      id="trade-name"
                      value={settings.tradingName}
                      onChange={(e) => setSettings({ ...settings, tradingName: e.target.value })}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-no">Company Reg No.</Label>
                      <Input
                        id="reg-no"
                        value={settings.companyRegistrationNo}
                        onChange={(e) =>
                          setSettings({ ...settings, companyRegistrationNo: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="date-fmt">Date Format</Label>
                      <select
                        id="date-fmt"
                        className="flex h-10 w-full rounded-lg border border-[#DCD6CC] bg-white px-3 text-sm"
                        value={settings.dateFormat}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            dateFormat: e.target.value as SystemSettings["dateFormat"],
                          })
                        }
                      >
                        <option value="DD/MM/YYYY">DD/MM/YYYY (UK)</option>
                        <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
                      </select>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Operational Defaults &amp; Alerts</CardTitle>
                  <CardDescription>Thresholds used for renewals and management contracts</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="comp-days">Compliance Alert (days)</Label>
                      <Input
                        id="comp-days"
                        type="number"
                        value={settings.complianceAlertDays}
                        onChange={(e) =>
                          setSettings({ ...settings, complianceAlertDays: Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lease-days">Lease Renewal (days)</Label>
                      <Input
                        id="lease-days"
                        type="number"
                        value={settings.leaseRenewalNoticeDays}
                        onChange={(e) =>
                          setSettings({ ...settings, leaseRenewalNoticeDays: Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="fee-pct">Default Mgmt Fee (%)</Label>
                      <Input
                        id="fee-pct"
                        type="number"
                        step="0.5"
                        value={settings.defaultManagementFeePercent}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            defaultManagementFeePercent: Number(e.target.value),
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-3 pt-2">
                    <div className="flex items-center justify-between rounded-lg border border-[#E5E0D8] px-4 py-3">
                      <div>
                        <p className="text-sm font-medium text-[#0B1F3B]">Daily Email Digest</p>
                        <p className="text-xs text-[#8A8F98]">Send morning summary of expiring certificates &amp; arrears</p>
                      </div>
                      <Switch
                        checked={settings.emailDigestEnabled}
                        onCheckedChange={(checked) =>
                          setSettings({ ...settings, emailDigestEnabled: checked })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-[#E5E0D8] px-4 py-3">
                      <div>
                        <p className="text-sm font-medium text-[#0B1F3B]">Urgent Maintenance SMS</p>
                        <p className="text-xs text-[#8A8F98]">Escalate emergency heating/water issues immediately</p>
                      </div>
                      <Switch
                        checked={settings.smsUrgentAlertsEnabled}
                        onCheckedChange={(checked) =>
                          setSettings({ ...settings, smsUrgentAlertsEnabled: checked })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-[#E5E0D8] px-4 py-3">
                      <div>
                        <p className="text-sm font-medium text-[#0B1F3B]">Auto-Suggest Preferred Contractors</p>
                        <p className="text-xs text-[#8A8F98]">Pre-select branch trade vendor when logging repairs</p>
                      </div>
                      <Switch
                        checked={settings.autoAssignMaintenance}
                        onCheckedChange={(checked) =>
                          setSettings({ ...settings, autoAssignMaintenance: checked })
                        }
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            <PermissionGate permission="admin:write">
              <div className="flex justify-end">
                <Button type="submit" variant="gold" disabled={saving}>
                  {saving ? "Saving..." : "Save Settings"}
                </Button>
              </div>
            </PermissionGate>
          </form>
        )}
      </div>
    </RoleGuard>
  );
}
