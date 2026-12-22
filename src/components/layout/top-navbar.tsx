"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Building2,
  CheckCheck,
  LogOut,
  Menu,
  Plus,
  Search,
  Shield,
  User as UserIcon,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/shared/brand-logo";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { PRIMARY_NAV_ITEMS, QUICK_ADD_ITEMS } from "@/config/navigation";
import { ROLE_DEFINITIONS } from "@/config/permissions";
import { useAuth } from "@/hooks/use-auth";
import { useBranch } from "@/hooks/use-branch";
import { usePermissions } from "@/hooks/use-permissions";
import {
  landlordsService,
  maintenanceService,
  notificationsService,
  propertiesService,
  tenantsService,
} from "@/services/api";
import type {
  Landlord,
  MaintenanceJob,
  NotificationItem,
  Property,
  Tenant,
  UserRole,
} from "@/types/entities";
import { cn } from "@/lib/utils";
import { getBranchDisplayName } from "@/lib/branch-display";

export function TopNavbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, signOut, switchPreviewRole, isMockAuth } = useAuth();
  const {
    accessibleBranches,
    canAccessAllBranches,
    hasBranchAssignment,
    activeBranchId,
    activeBranchName,
    setActiveBranchId,
    canAccessBranch,
  } = useBranch();
  const { can } = usePermissions();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Cached quick search index
  const [searchData, setSearchData] = useState<{
    properties: Property[];
    tenants: Tenant[];
    landlords: Landlord[];
    jobs: MaintenanceJob[];
  }>({ properties: [], tenants: [], landlords: [], jobs: [] });

  useEffect(() => {
    notificationsService.list().then(setNotifications).catch(() => {});
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const branchScope = hasBranchAssignment ? activeBranchId : "__none__";
    Promise.all([
      propertiesService.list(branchScope),
      tenantsService.list(branchScope),
      landlordsService.list(branchScope),
      maintenanceService.list(branchScope),
    ])
      .then(([properties, tenants, landlords, jobs]) => {
        setSearchData({ properties, tenants, landlords, jobs });
      })
      .catch(() => {});
  }, [searchOpen, activeBranchId, hasBranchAssignment]);

  const visibleNavItems = useMemo(
    () => PRIMARY_NAV_ITEMS.filter((item) => can(item.permission)),
    [can]
  );

  const visibleQuickAdd = useMemo(
    () => QUICK_ADD_ITEMS.filter((item) => can(item.permission)),
    [can]
  );

  const unreadCount = notifications.filter((n) => !n.read).length;

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: { type: string; title: string; subtitle: string; href: string }[] = [];

    if (can("properties:view") && hasBranchAssignment) {
      for (const p of searchData.properties) {
        if (!canAccessBranch(p.branchId)) continue;
        if (activeBranchId !== "all" && p.branchId !== activeBranchId) continue;
        if (
          p.title.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          p.postcode.toLowerCase().includes(q)
        ) {
          results.push({
            type: "Property",
            title: `${p.code} — ${p.title}`,
            subtitle: `${p.type} · ${getBranchDisplayName(p.branchId, p.branchName)}`,
            href: `/properties/${p.id}`,
          });
        }
      }
    }
    for (const t of searchData.tenants) {
      if (t.name.toLowerCase().includes(q) || t.propertyTitle.toLowerCase().includes(q)) {
        results.push({
          type: "Tenant",
          title: t.name,
          subtitle: `${t.type} · ${t.propertyTitle}`,
          href: "/tenants",
        });
      }
    }
    for (const l of searchData.landlords) {
      if (
        l.name.toLowerCase().includes(q) ||
        (l.companyName?.toLowerCase().includes(q) ?? false)
      ) {
        results.push({
          type: "Landlord",
          title: l.name,
          subtitle: l.companyName ?? l.contractType,
          href: "/landlords",
        });
      }
    }
    for (const j of searchData.jobs) {
      if (
        j.title.toLowerCase().includes(q) ||
        j.jobNumber.toLowerCase().includes(q) ||
        j.propertyTitle.toLowerCase().includes(q)
      ) {
        results.push({
          type: "Maintenance",
          title: `${j.jobNumber} — ${j.title}`,
          subtitle: `${j.priority} · ${j.propertyTitle}`,
          href: "/maintenance",
        });
      }
    }
    return results.slice(0, 8);
  }, [searchQuery, searchData, can, canAccessBranch, hasBranchAssignment, activeBranchId]);

  const handleMarkAllRead = async () => {
    const updated = await notificationsService.markAllRead();
    setNotifications(updated);
    toast.success("All notifications marked as read");
  };

  const handleNotificationClick = async (item: NotificationItem) => {
    const updated = await notificationsService.markRead(item.id);
    setNotifications(updated);
    router.push(item.href);
  };

  const handleSignOut = () => {
    signOut();
    toast.info("Signed out of Premier Properties");
    router.push("/login");
  };

  const isRouteActive = (prefixes: string[]) =>
    prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

  return (
    <header className="sticky top-0 z-40 w-full border-b border-white/10 bg-[#102541] text-white shadow-sm">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
        {/* Official Premier Properties Logo (far left, vertically centred) */}
        <div className="flex items-center shrink-0">
          <Link
            href="/dashboard"
            aria-label="Premier Properties Dashboard"
            title="Premier Properties — Dashboard"
            aria-current={pathname === "/dashboard" ? "page" : undefined}
            className="flex items-center rounded-lg py-1 pr-1 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]"
          >
            <BrandLogo variant="light" layout="navbar" />
          </Link>
        </div>

        {/* Desktop Primary Horizontal Navigation */}
        <nav
          aria-label="Primary"
          className="hidden xl:flex min-w-0 flex-1 items-center justify-center"
        >
          <ul className="flex items-center gap-0.5 2xl:gap-1.5">
            {visibleNavItems.map((item) => {
              const active = isRouteActive(item.matchPrefixes);
              return (
                <li key={item.id} className="shrink-0">
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex h-9 items-center rounded-md px-2.5 2xl:px-3 text-[13px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8955C]",
                      active
                        ? "bg-[#B8955C] text-white shadow-xs ring-1 ring-[#D4B47B]/35"
                        : "text-white/90 hover:bg-white/10 hover:text-white"
                    )}
                  >
                    {item.shortLabel}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Right utility controls: Search, Quick Add, Notifications, Profile, Mobile Menu */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Global Search */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Global search (Ctrl+K)"
            title="Search (Ctrl+K)"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/15 bg-white/8 px-2.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            <span className="hidden md:inline">Search</span>
            <kbd className="hidden 2xl:inline rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white/75">
              ⌘K
            </kbd>
          </button>

          {/* Quick Add */}
          {visibleQuickAdd.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Quick add"
                  title="Quick Add"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#B8955C] text-white transition-colors hover:bg-[#A3814B] shadow-xs cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuLabel>Quick Add</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {visibleQuickAdd.map((action) => (
                  <DropdownMenuItem
                    key={action.label}
                    onClick={() => router.push(action.href)}
                    className="flex flex-col items-start gap-0.5 py-2.5"
                  >
                    <span className="font-medium text-[#102541]">{action.label}</span>
                    <span className="text-xs text-[#6B7280]">{action.description}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* Notifications Bell */}
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={`Notifications (${unreadCount} unread)`}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-white/90 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span
                    className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#B8955C] ring-2 ring-[#102541]"
                    aria-hidden="true"
                  />
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 sm:w-96">
              <div className="flex items-center justify-between border-b border-[#E5E0D8] px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#0B1F3B]">Notifications</h2>
                  <p className="text-xs text-[#8A8F98]">{unreadCount} unread alerts</p>
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#B08D57] hover:underline cursor-pointer"
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-80 divide-y divide-[#F0ECE4] overflow-y-auto">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleNotificationClick(n)}
                    className={cn(
                      "flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-[#FAF7F2] cursor-pointer",
                      !n.read && "bg-[#F4EFE6]/45"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#0B1F3B]">{n.title}</span>
                      {!n.read && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#B08D57]" />
                      )}
                    </div>
                    <p className="text-xs text-[#6B7280] line-clamp-2">{n.message}</p>
                    <span className="text-[11px] text-[#8A8F98]">{n.timestamp}</span>
                  </button>
                ))}
              </div>
              <div className="border-t border-[#E5E0D8] p-2.5 text-center">
                <Link
                  href="/files/notifications"
                  className="text-xs font-medium text-[#0B1F3B] hover:text-[#B08D57]"
                >
                  View all notifications
                </Link>
              </div>
            </PopoverContent>
          </Popover>

          {/* User Profile Avatar Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="User profile and workspace settings"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#0B1F3B] text-xs font-semibold shadow-xs transition-transform hover:scale-105 cursor-pointer"
              >
                {user ? user.avatarInitials : <UserIcon className="h-4 w-4" aria-hidden="true" />}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <div className="px-2.5 py-2">
                <p className="text-sm font-semibold text-[#0B1F3B]">
                  {user?.name ?? "Guest User"}
                </p>
                <p className="text-xs text-[#8A8F98]">{user?.email ?? "Not signed in"}</p>
                <span className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-[#F4EFE6] px-2 py-0.5 text-[11px] font-medium text-[#8E6F3E]">
                  <Shield className="h-3 w-3" aria-hidden="true" />
                  {user?.roleLabel ?? "No Role"}
                </span>
              </div>

              <DropdownMenuSeparator />
              <DropdownMenuLabel>Branch Scope ({activeBranchName})</DropdownMenuLabel>
              {canAccessAllBranches && (
                <DropdownMenuItem onClick={() => setActiveBranchId("all")}>
                  <Building2 className="h-3.5 w-3.5 text-[#8A8F98]" aria-hidden="true" />
                  <span className={activeBranchId === "all" ? "font-semibold text-[#0B1F3B]" : ""}>
                    All Branches
                  </span>
                </DropdownMenuItem>
              )}
              {accessibleBranches.map((branch) => (
                <DropdownMenuItem
                  key={branch.id}
                  onClick={() => setActiveBranchId(branch.id)}
                >
                  <Building2 className="h-3.5 w-3.5 text-[#8A8F98]" aria-hidden="true" />
                  <span
                    className={
                      activeBranchId === branch.id ? "font-semibold text-[#0B1F3B]" : ""
                    }
                  >
                    {getBranchDisplayName(branch.id, branch.name)}
                  </span>
                </DropdownMenuItem>
              ))}
              {!hasBranchAssignment && (
                <DropdownMenuItem disabled>
                  <Building2 className="h-3.5 w-3.5 text-[#8A8F98]" aria-hidden="true" />
                  <span>No branch assigned</span>
                </DropdownMenuItem>
              )}

              {isMockAuth && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Preview Role (Mock UI Only)</DropdownMenuLabel>
                  {(Object.keys(ROLE_DEFINITIONS) as UserRole[]).map((roleKey) => (
                    <DropdownMenuItem
                      key={roleKey}
                      onClick={() => {
                        switchPreviewRole(roleKey);
                        toast.info(`Previewing UI as ${ROLE_DEFINITIONS[roleKey].label}`);
                      }}
                    >
                      <span
                        className={cn(
                          "h-2 w-2 rounded-full",
                          user?.role === roleKey ? "bg-[#B08D57]" : "bg-transparent"
                        )}
                      />
                      <span className={user?.role === roleKey ? "font-semibold text-[#0B1F3B]" : ""}>
                        {ROLE_DEFINITIONS[roleKey].label}
                      </span>
                    </DropdownMenuItem>
                  ))}
                </>
              )}

              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleSignOut} className="text-red-700 focus:text-red-800">
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign Out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Mobile / Tablet Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-primary-nav"
            aria-label="Toggle navigation menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-white hover:bg-white/10 xl:hidden cursor-pointer"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile / Tablet Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          id="mobile-primary-nav"
          aria-label="Mobile navigation"
          className="border-t border-white/10 bg-[#102541] px-4 pb-4 pt-3 xl:hidden"
        >
          <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-5">
            {visibleNavItems.map((item) => {
              const active = isRouteActive(item.matchPrefixes);
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "block rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-[#B8955C] text-white shadow-xs"
                        : "text-white/90 hover:bg-white/10 hover:text-white"
                    )}
                  >
                    {item.shortLabel}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}

      {/* Global Search Modal */}
      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent className="max-w-xl p-0 overflow-hidden gap-0">
          <DialogHeader className="sr-only">
            <DialogTitle>Global Search</DialogTitle>
            <DialogDescription>
              Search properties, tenants, landlords, and maintenance jobs.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center border-b border-[#E5E0D8] px-4 py-3">
            <Search className="mr-3 h-4 w-4 text-[#8A8F98]" aria-hidden="true" />
            <Input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search properties, postcodes, tenants, landlords, or job numbers..."
              className="border-0 shadow-none focus-visible:ring-0 px-0 h-8"
            />
          </div>
          <div className="max-h-96 overflow-y-auto p-3">
            {!searchQuery.trim() ? (
              <div className="space-y-2 p-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#8A8F98]">
                  Quick Navigation
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {visibleNavItems.slice(0, 8).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        router.push(item.href);
                      }}
                      className="rounded-lg border border-[#E5E0D8] px-3 py-2 text-left text-sm font-medium text-[#0B1F3B] hover:bg-[#F4EFE6] cursor-pointer"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : searchResults.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#8A8F98]">
                No matching records found for &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : (
              <ul className="divide-y divide-[#F0ECE4]">
                {searchResults.map((item, idx) => (
                  <li key={`${item.href}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchQuery("");
                        router.push(item.href);
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-[#FAF7F2] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#0B1F3B]">{item.title}</p>
                        <p className="truncate text-xs text-[#8A8F98]">{item.subtitle}</p>
                      </div>
                      <span className="shrink-0 rounded-md bg-[#F4EFE6] px-2 py-0.5 text-[11px] font-medium text-[#8E6F3E]">
                        {item.type}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </header>
  );
}
