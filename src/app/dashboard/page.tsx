"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppShell, AppShellUser } from "@/components/AppShell";
import {
  ChevronDown,
  ChevronRight,
  RefreshCw,
  PlusCircle,
  Users,
  Coins,
  Scale,
  Flame,
  Vault,
  Hammer,
  TrendingUp,
  CalendarClock,
  Printer,
  Search,
  Smartphone,
  X,
} from "lucide-react";
import { PROCESS_DISPLAY_LABELS, ProcessType } from "@/lib/domain/types";
import { smartFilterAndRank } from "@/lib/smart-search";
import {
  fetchActorCached,
  fetchCachedJson,
  getCachedActor,
  getCachedJson,
} from "@/lib/client-cache";
import type {
  AdminMakingChargeSummary,
  MakingChargeFilter,
} from "@/lib/admin-making-charge";
import type {
  CastingLossFilter,
  CastingLossSummary,
} from "@/lib/casting-loss";
import type { SchedulerAlertsSummary } from "@/lib/scheduler-service";
import { formatWeight3 } from "@/lib/decimal";
import {
  getKolkataMonthKey,
  getTodayBusinessDateString,
} from "@/lib/date-and-export";

interface DashboardSummary {
  groupA_adminStock: {
    totalFine: string;
    mixedPhysical: string;
    byPurity: Array<{
      purityId: string;
      displayLabel: string;
      touchPercent: string;
      physicalWeight: string;
      fineWeight: string;
    }>;
  };
  groupB_customerGoldOwed: {
    totalFine: string;
    openBillCount: number;
    items: Array<{
      billId: string;
      billNumber: string;
      customerId: string;
      outstandingFine: string;
    }>;
  };
  groupC_productionAndRecovery: {
    totalFine: string;
    wipPhysical: string;
    wipFine: string;
    wipOrders: Array<{
      orderId: string;
      bagNumber: string;
      orderName: string;
      registerSheetId?: string | null;
      purityLabel?: string;
      stageType?: string | null;
      stageStatus?: string | null;
      karigarName?: string | null;
      custodyPhysical: string;
      custodyFine: string;
    }>;
    finishedGoodsPhysical: string;
    finishedGoodsFine: string;
    finishedGoodsOrders: Array<{
      orderId: string;
      bagNumber: string;
      orderName: string;
      registerSheetId?: string | null;
      netWeight: string;
    }>;
    outstandingLossFine: string;
    outstandingLosses: Array<{
      karigarId: string;
      karigarName: string;
      processType: string;
      outstandingFine: string;
    }>;
  };
  totals: {
    totalAccountedGoldFine: string;
    physicalGoldFine: string;
    physicalGoldMixed: string;
    unusedCustomerGoldCredits: string;
    karigarReturnObligations: string;
    netTrackedGoldPosition: string;
  };
}

export default function DashboardPage() {
  const cachedDash = getCachedJson<{
    summary: DashboardSummary;
    adminMakingCharge?: AdminMakingChargeSummary | null;
    castingLoss?: CastingLossSummary | null;
    schedulerAlerts?: SchedulerAlertsSummary | null;
  }>("/api/dashboard");
  const [user, setUser] = useState<AppShellUser | null>(() => getCachedActor());
  const [summary, setSummary] = useState<DashboardSummary | null>(
    () => cachedDash?.summary || null
  );
  const [adminMakingCharge, setAdminMakingCharge] =
    useState<AdminMakingChargeSummary | null>(
      () => cachedDash?.adminMakingCharge || null
    );
  const [castingLoss, setCastingLoss] = useState<CastingLossSummary | null>(
    () => cachedDash?.castingLoss || null
  );
  const [schedulerAlerts, setSchedulerAlerts] =
    useState<SchedulerAlertsSummary | null>(
      () => cachedDash?.schedulerAlerts || null
    );
  const [folderSummaries, setFolderSummaries] = useState<
    Array<{
      id: string;
      title: string;
      orderCount: number;
      inProcessCount: number;
      completedCount: number;
      totalIssuedWeight: string;
      totalLossWeight: string;
      wipBagCount?: number;
      wipPhysicalWeight?: string;
      wipFineWeight?: string;
      totalMakingCharge?: string;
    }>
  >([]);
  const [makingFilter, setMakingFilter] = useState<MakingChargeFilter>("today");
  const [makingSheetId, setMakingSheetId] = useState<string>("ALL");
  const [makingMonth, setMakingMonth] = useState<string>(() =>
    getKolkataMonthKey(new Date())
  );
  const [makingFrom, setMakingFrom] = useState<string>(() =>
    getTodayBusinessDateString()
  );
  const [makingTo, setMakingTo] = useState<string>(() =>
    getTodayBusinessDateString()
  );
  const [castingFilter, setCastingFilter] = useState<CastingLossFilter>("today");
  const [castingMonth, setCastingMonth] = useState<string>(() =>
    getKolkataMonthKey(new Date())
  );
  const [castingFrom, setCastingFrom] = useState<string>(() =>
    getTodayBusinessDateString()
  );
  const [castingTo, setCastingTo] = useState<string>(() =>
    getTodayBusinessDateString()
  );
  const [showMakingBills, setShowMakingBills] = useState(false);
  const [loading, setLoading] = useState(!cachedDash?.summary);
  const [error, setError] = useState<string | null>(null);
  const [openCard, setOpenCard] = useState<"A" | "B" | "C" | null>("A");
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [wipModalOpen, setWipModalOpen] = useState(false);
  const [wipModalFolder, setWipModalFolder] = useState<string>("ALL");
  const [wipModalStage, setWipModalStage] = useState<string>("ALL");
  const [wipModalSearch, setWipModalSearch] = useState<string>("");

  useEffect(() => {
    if (!wipModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWipModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [wipModalOpen]);

  const buildDashboardUrl = (
    filter: MakingChargeFilter,
    sheetId: string,
    month: string,
    from: string,
    to: string,
    cFilter: CastingLossFilter,
    cMonth: string,
    cFrom: string,
    cTo: string
  ) => {
    const qs = new URLSearchParams({
      makingFilter: filter,
      makingSheetId: sheetId,
      castingFilter: cFilter,
    });
    if (filter === "month" && month) qs.set("month", month);
    if (filter === "range") {
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
    }
    if (cFilter === "month" && cMonth) qs.set("castingMonth", cMonth);
    if (cFilter === "range") {
      if (cFrom) qs.set("castingFrom", cFrom);
      if (cTo) qs.set("castingTo", cTo);
    }
    return `/api/dashboard?${qs.toString()}`;
  };

  const loadData = async (
    force = false,
    override?: {
      filter?: MakingChargeFilter;
      sheetId?: string;
      month?: string;
      from?: string;
      to?: string;
      castingFilter?: CastingLossFilter;
      castingMonth?: string;
      castingFrom?: string;
      castingTo?: string;
    }
  ) => {
    const activeFilter = override?.filter ?? makingFilter;
    const activeSheetId = override?.sheetId ?? makingSheetId;
    const activeMonth = override?.month ?? makingMonth;
    const activeFrom = override?.from ?? makingFrom;
    const activeTo = override?.to ?? makingTo;
    const activeCastingFilter = override?.castingFilter ?? castingFilter;
    const activeCastingMonth = override?.castingMonth ?? castingMonth;
    const activeCastingFrom = override?.castingFrom ?? castingFrom;
    const activeCastingTo = override?.castingTo ?? castingTo;
    const dashUrl = buildDashboardUrl(
      activeFilter,
      activeSheetId,
      activeMonth,
      activeFrom,
      activeTo,
      activeCastingFilter,
      activeCastingMonth,
      activeCastingFrom,
      activeCastingTo
    );

    if (!summary || force) setLoading(true);
    setError(null);
    try {
      const [actor, d] = await Promise.all([
        fetchActorCached(force),
        fetchCachedJson<{
          summary: DashboardSummary;
          adminMakingCharge?: AdminMakingChargeSummary | null;
          castingLoss?: CastingLossSummary | null;
          schedulerAlerts?: SchedulerAlertsSummary | null;
          folderSummaries?: Array<{
            id: string;
            title: string;
            orderCount: number;
            inProcessCount: number;
            completedCount: number;
            totalIssuedWeight: string;
            totalLossWeight: string;
            wipBagCount?: number;
            wipPhysicalWeight?: string;
            wipFineWeight?: string;
            totalMakingCharge?: string;
          }>;
          error?: string;
        }>(dashUrl, {
          force:
            force ||
            activeFilter !== "today" ||
            activeSheetId !== "ALL" ||
            activeCastingFilter !== "today",
        }),
      ]);
      if (actor) setUser(actor);
      if (d.error) throw new Error(d.error);
      setSummary(d.summary);
      if (d.adminMakingCharge !== undefined) {
        setAdminMakingCharge(d.adminMakingCharge);
      }
      if (d.castingLoss !== undefined) {
        setCastingLoss(d.castingLoss);
      }
      if (d.schedulerAlerts !== undefined) {
        setSchedulerAlerts(d.schedulerAlerts);
      }
      if (d.folderSummaries !== undefined) {
        setFolderSummaries(d.folderSummaries);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load home summary");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!user) {
    return (
      <div className="p-6 text-xs text-slate-500">
        Loading workshop home...
      </div>
    );
  }

  return (
    <AppShell actor={user}>
      <div className="space-y-4">
        {/* Header + Quick Shortcuts */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              Workshop Home
            </h1>
            <p className="text-xs font-medium text-slate-600">
              Live fine-gold balances across your locker, customers, and karigars.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {user.role === "OWNER_ADMIN" && (
              <Link
                href="/owner"
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 shadow-2xs"
                title="Open Mobile-First Owner Dashboard (Home + View-Only Customer App Orders)"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>Phone View</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => void loadData(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 shadow-2xs cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Delivery Deadline Alerts Banner */}
        {schedulerAlerts &&
          (schedulerAlerts.overdueCount > 0 ||
            schedulerAlerts.dueIn3DaysNotReadyCount > 0 ||
            schedulerAlerts.urgentCount > 0) && (
            <Link
              href="/scheduler"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-amber-300 bg-amber-50 px-4 py-3 text-xs hover:bg-amber-100/80 transition-colors shadow-2xs"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-amber-900">
                  <CalendarClock className="h-4 w-4 text-amber-700" />
                  Delivery Alerts:
                </span>
                {schedulerAlerts.overdueCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300 font-bold">
                    {schedulerAlerts.overdueCount} Overdue
                  </span>
                )}
                {schedulerAlerts.dueIn3DaysNotReadyCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 border border-orange-300 font-bold">
                    {schedulerAlerts.dueIn3DaysNotReadyCount} Due in ≤ 3 Days (Not Ready)
                  </span>
                )}
                {schedulerAlerts.urgentCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white font-bold">
                    {schedulerAlerts.urgentCount} Urgent
                  </span>
                )}
              </div>
              <span className="font-bold text-amber-900 underline">
                Open Delivery Scheduler →
              </span>
            </Link>
          )}

        {/* Production Folders Summary (Active Sheet vs Saved Folders) */}
        {folderSummaries.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900">
                Production Folders / Sheets (Physical Gold &amp; Custody Remain Global Totals Below)
              </div>
              <Link
                href="/production-register"
                className="text-[11px] font-semibold text-blue-700 hover:underline"
              >
                Open Orders &amp; Folders →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {folderSummaries.slice(0, 8).map((f) => (
                <div
                  key={f.id}
                  className={`rounded-md border p-2.5 text-xs ${
                    f.id === "ACTIVE"
                      ? "bg-blue-50/70 border-blue-200"
                      : "bg-slate-50 border-slate-200"
                  }`}
                >
                  <div className="font-bold text-slate-900 truncate">
                    {f.title}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">
                    {f.orderCount} Orders ({f.inProcessCount} Running, {f.completedCount} Done)
                  </div>
                  <div className="text-[11px] font-mono text-slate-700 mt-0.5">
                    Issued: {f.totalIssuedWeight}g • Loss: {f.totalLossWeight}g
                  </div>
                  {f.wipFineWeight !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        setWipModalFolder(f.id);
                        setWipModalStage("ALL");
                        setWipModalSearch("");
                        setWipModalOpen(true);
                      }}
                      className={`mt-1 w-full text-left text-[11px] font-mono rounded px-1.5 py-0.5 transition-colors cursor-pointer ${
                        Number(f.wipFineWeight) > 0
                          ? "font-semibold text-amber-900 bg-amber-100/70 hover:bg-amber-200/80 border border-amber-200"
                          : "text-slate-400 hover:bg-slate-100"
                      }`}
                      title="Click to inspect every WIP bag with karigars in this folder"
                    >
                      With Karigars: {formatWeight3(f.wipFineWeight)}g fine (
                      {formatWeight3(f.wipPhysicalWeight || 0)}g raw •{" "}
                      {f.wipBagCount ?? 0} bags)
                      {(f.wipBagCount ?? 0) > 0 && (
                        <span className="ml-1 font-sans text-[10px] underline">
                          View list →
                        </span>
                      )}
                    </button>
                  )}
                  {user?.role === "OWNER_ADMIN" &&
                    f.totalMakingCharge !== undefined && (
                      <div className="text-[11px] font-mono font-bold text-emerald-700 mt-0.5">
                        Making: {formatWeight3(f.totalMakingCharge)}g
                      </div>
                    )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4 Useful Everyday Shortcuts */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Link
            href="/orders/new"
            className="flex items-center gap-2.5 rounded-lg border-2 border-blue-200 bg-blue-50/80 px-3.5 py-3 text-xs font-bold text-blue-900 hover:bg-blue-100 transition-colors shadow-2xs"
          >
            <PlusCircle className="h-5 w-5 text-blue-700 shrink-0" />
            <span>New Order</span>
          </Link>
          <Link
            href="/directory?tab=customers"
            className="flex items-center gap-2.5 rounded-lg border-2 border-emerald-200 bg-emerald-50/80 px-3.5 py-3 text-xs font-bold text-emerald-900 hover:bg-emerald-100 transition-colors shadow-2xs"
          >
            <Users className="h-5 w-5 text-emerald-700 shrink-0" />
            <span>Customer Gold &amp; Bills</span>
          </Link>
          <Link
            href="/recovery"
            className="flex items-center gap-2.5 rounded-lg border-2 border-amber-200 bg-amber-50/80 px-3.5 py-3 text-xs font-bold text-amber-900 hover:bg-amber-100 transition-colors shadow-2xs"
          >
            <Coins className="h-5 w-5 text-amber-700 shrink-0" />
            <span>Recover Karigar Gold</span>
          </Link>
          <Link
            href="/stock"
            className="flex items-center gap-2.5 rounded-lg border-2 border-slate-200 bg-white px-3.5 py-3 text-xs font-bold text-slate-900 hover:bg-slate-100 transition-colors shadow-2xs"
          >
            <Scale className="h-5 w-5 text-slate-700 shrink-0" />
            <span>Gold Stock &amp; Convert</span>
          </Link>
        </div>

        {error && (
          <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading && !summary ? (
          <div className="rounded border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            Loading workshop gold balances...
          </div>
        ) : summary ? (
          <>
            {/* Admin Internal Making Charge Card */}
            {user.role === "OWNER_ADMIN" && adminMakingCharge && (
              <div className="rounded-lg border border-amber-300 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide text-amber-800">
                      Total Making Charge (Admin Internal)
                    </div>
                    <div className="mt-1 flex items-baseline gap-2.5">
                      <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                        {formatWeight3(adminMakingCharge.totalRupees)} g
                      </span>
                      <span className="text-xs font-medium text-slate-600">
                        ({adminMakingCharge.billCount}{" "}
                        {adminMakingCharge.billCount === 1 ? "bill" : "bills"} •{" "}
                        {adminMakingCharge.filter === "all"
                          ? "All Dates"
                          : adminMakingCharge.fromDate === adminMakingCharge.toDate
                          ? adminMakingCharge.fromDate
                          : `${adminMakingCharge.fromDate} to ${adminMakingCharge.toDate}`}
                        {makingSheetId !== "ALL"
                          ? ` • ${
                              folderSummaries.find((f) => f.id === makingSheetId)
                                ?.title || "Selected Folder"
                            }`
                          : ""}
                        )
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={makingSheetId}
                      onChange={(e) => {
                        const nextSheet = e.target.value;
                        const nextFilter =
                          nextSheet !== "ALL" && makingFilter === "today"
                            ? "all"
                            : makingFilter;
                        setMakingSheetId(nextSheet);
                        if (nextFilter !== makingFilter) {
                          setMakingFilter(nextFilter);
                        }
                        void loadData(true, {
                          sheetId: nextSheet,
                          filter: nextFilter,
                        });
                      }}
                      className="px-2 py-1 text-xs font-semibold border border-amber-300 rounded-xs bg-amber-50/70 text-slate-900"
                      title="Filter Making Charge by Order Folder / Sheet"
                    >
                      <option value="ALL">Folder: All Folders</option>
                      {folderSummaries.map((f) => (
                        <option key={f.id} value={f.id}>
                          Folder: {f.title}
                        </option>
                      ))}
                    </select>

                    {(
                      [
                        ["today", "Today"],
                        ["month", "Monthly"],
                        ["range", "Date Range"],
                        ["all", "All Dates"],
                      ] as const
                    ).map(([fId, fLabel]) => (
                      <button
                        key={fId}
                        type="button"
                        onClick={() => {
                          setMakingFilter(fId);
                          void loadData(true, { filter: fId });
                        }}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-xs border cursor-pointer ${
                          makingFilter === fId
                            ? "bg-amber-600 text-white border-amber-600"
                            : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        {fLabel}
                      </button>
                    ))}

                    {makingFilter === "month" && (
                      <input
                        type="month"
                        value={makingMonth}
                        onChange={(e) => {
                          const nextMonth = e.target.value;
                          setMakingMonth(nextMonth);
                          void loadData(true, {
                            filter: "month",
                            month: nextMonth,
                          });
                        }}
                        className="px-2 py-1 text-xs border border-slate-300 rounded-xs bg-white font-mono"
                      />
                    )}

                    {makingFilter === "range" && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="date"
                          value={makingFrom}
                          onChange={(e) => {
                            const nextFrom = e.target.value;
                            setMakingFrom(nextFrom);
                            void loadData(true, {
                              filter: "range",
                              from: nextFrom,
                              to: makingTo,
                            });
                          }}
                          className="px-2 py-1 text-xs border border-slate-300 rounded-xs bg-white font-mono"
                        />
                        <span className="text-xs text-slate-500">to</span>
                        <input
                          type="date"
                          value={makingTo}
                          onChange={(e) => {
                            const nextTo = e.target.value;
                            setMakingTo(nextTo);
                            void loadData(true, {
                              filter: "range",
                              from: makingFrom,
                              to: nextTo,
                            });
                          }}
                          className="px-2 py-1 text-xs border border-slate-300 rounded-xs bg-white font-mono"
                        />
                      </div>
                    )}

                    {adminMakingCharge.bills.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowMakingBills((v) => !v)}
                        className="px-2.5 py-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xs hover:bg-amber-100 cursor-pointer"
                      >
                        {showMakingBills ? "Hide Bills" : "View Bills"}
                      </button>
                    )}
                  </div>
                </div>

                {showMakingBills && adminMakingCharge.bills.length > 0 && (
                  <div className="border-t border-amber-100 pt-2 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-[11px] text-slate-500">
                          <th className="py-1">Bill #</th>
                          <th className="py-1">Customer</th>
                          <th className="py-1">Folder / Sheet</th>
                          <th className="py-1">Date</th>
                          <th className="py-1 text-right">Making Charge (g)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adminMakingCharge.bills.map((b) => (
                          <tr key={b.billId} className="border-b border-slate-100">
                            <td className="py-1 font-mono font-semibold text-slate-900">
                              {b.billNumber}
                            </td>
                            <td className="py-1 font-medium text-slate-800">
                              {b.customerId ? (
                                <Link
                                  href={`/customers/${b.customerId}`}
                                  className="hover:underline text-slate-900"
                                >
                                  {b.customerName || "—"}
                                </Link>
                              ) : (
                                b.customerName || "—"
                              )}
                            </td>
                            <td className="py-1 text-slate-600">
                              {b.sheetLabel || "—"}
                            </td>
                            <td className="py-1 font-mono text-slate-600">
                              {b.billDate}
                            </td>
                            <td className="py-1 text-right font-mono font-semibold text-emerald-700">
                              {formatWeight3(b.amountRupees)} g
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Casting Loss Card (Informational Only, Separate from Stock) */}
            {castingLoss && (
              <div className="rounded-lg border border-orange-300 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Link
                        href="/casting-loss"
                        className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-orange-800 hover:underline"
                      >
                        <Flame className="h-3.5 w-3.5 text-orange-600" />
                        Casting Loss (Fine Converted)
                      </Link>
                      <span className="rounded-xs bg-orange-50 border border-orange-200 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700">
                        Info Only • Separate from Stock
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
                      <Link
                        href="/casting-loss"
                        className="text-2xl font-bold font-mono tabular-nums text-slate-900 hover:text-orange-700"
                      >
                        {formatWeight3(castingLoss.totalFineGrams)} g fine
                      </Link>
                      <span className="text-xs font-medium text-slate-600">
                        ({castingLoss.entryCount}{" "}
                        {castingLoss.entryCount === 1 ? "entry" : "entries"} •{" "}
                        {castingLoss.fromDate === castingLoss.toDate
                          ? castingLoss.fromDate
                          : `${castingLoss.fromDate} to ${castingLoss.toDate}`}
                        )
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        ["today", "Today"],
                        ["month", "Monthly"],
                        ["range", "Date Range"],
                      ] as const
                    ).map(([fId, fLabel]) => (
                      <button
                        key={fId}
                        type="button"
                        onClick={() => {
                          setCastingFilter(fId);
                          void loadData(true, { castingFilter: fId });
                        }}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-xs border cursor-pointer ${
                          castingFilter === fId
                            ? "bg-orange-600 text-white border-orange-600"
                            : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        {fLabel}
                      </button>
                    ))}

                    {castingFilter === "month" && (
                      <input
                        type="month"
                        value={castingMonth}
                        onChange={(e) => {
                          const nextMonth = e.target.value;
                          setCastingMonth(nextMonth);
                          void loadData(true, {
                            castingFilter: "month",
                            castingMonth: nextMonth,
                          });
                        }}
                        className="px-2 py-1 text-xs border border-slate-300 rounded-xs bg-white font-mono"
                      />
                    )}

                    {castingFilter === "range" && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="date"
                          value={castingFrom}
                          onChange={(e) => {
                            const nextFrom = e.target.value;
                            setCastingFrom(nextFrom);
                            void loadData(true, {
                              castingFilter: "range",
                              castingFrom: nextFrom,
                              castingTo,
                            });
                          }}
                          className="px-2 py-1 text-xs border border-slate-300 rounded-xs bg-white font-mono"
                        />
                        <span className="text-xs text-slate-500">to</span>
                        <input
                          type="date"
                          value={castingTo}
                          onChange={(e) => {
                            const nextTo = e.target.value;
                            setCastingTo(nextTo);
                            void loadData(true, {
                              castingFilter: "range",
                              castingFrom,
                              castingTo: nextTo,
                            });
                          }}
                          className="px-2 py-1 text-xs border border-slate-300 rounded-xs bg-white font-mono"
                        />
                      </div>
                    )}

                    <Link
                      href="/casting-loss"
                      className="px-2.5 py-1 text-xs font-semibold text-orange-800 bg-orange-50 border border-orange-200 rounded-xs hover:bg-orange-100"
                    >
                      Open Casting Section →
                    </Link>
                  </div>
                </div>

                {castingLoss.byKarat.length > 0 && (
                  <div className="border-t border-orange-100 pt-2 flex flex-wrap gap-2">
                    {castingLoss.byKarat.map((k) => (
                      <Link
                        key={k.purityId}
                        href="/casting-loss"
                        className="inline-flex items-center gap-1.5 rounded-xs border border-orange-200 bg-orange-50/50 px-2.5 py-1 text-xs hover:bg-orange-100/70"
                      >
                        <span className="font-bold text-slate-800">
                          {k.karatLabel}:
                        </span>
                        <span className="font-mono text-slate-600">
                          {formatWeight3(k.totalPhysicalGrams)} g
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="font-mono font-bold text-orange-700">
                          {formatWeight3(k.totalFineGrams)} g fine
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 3 Main Balance Cards */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* 1. Gold Available with Admin */}
              <div className="rounded-lg border-2 border-emerald-200 bg-white shadow-2xs">
                <button
                  type="button"
                  onClick={() => setOpenCard(openCard === "A" ? null : "A")}
                  className="flex w-full items-center justify-between p-4 text-left hover:bg-emerald-50/40 cursor-pointer"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                      <Vault className="h-4 w-4 text-emerald-700" />
                      Gold in Locker (Admin Stock)
                    </div>
                    <div className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900">
                      {formatWeight3(summary.groupA_adminStock.totalFine)} g fine
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {formatWeight3(summary.groupA_adminStock.mixedPhysical)} g mixed physical on hand
                    </div>
                    {Number(summary.totals.unusedCustomerGoldCredits) > 0 && (
                      <div className="text-[11px] text-amber-700 font-medium tabular-nums mt-0.5">
                        +{formatWeight3(summary.totals.unusedCustomerGoldCredits)} g customer advance in locker
                      </div>
                    )}
                  </div>
                  {openCard === "A" ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {openCard === "A" && (
                  <div className="border-t border-slate-100 px-4 py-3 text-xs">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-[11px] text-slate-500">
                          <th className="py-1">Touch</th>
                          <th className="py-1 text-right">Physical</th>
                          <th className="py-1 text-right">Fine Eq.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.groupA_adminStock.byPurity.map((p) => (
                          <tr key={p.purityId} className="border-b border-slate-100">
                            <td className="py-1 font-medium">{p.displayLabel}</td>
                            <td className="py-1 text-right tabular-nums">
                              {formatWeight3(p.physicalWeight)} g
                            </td>
                            <td className="py-1 text-right tabular-nums font-semibold">
                              {formatWeight3(p.fineWeight)} g
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="mt-2 text-right">
                      <Link
                        href="/stock"
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        View Gold Stock →
                      </Link>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Gold Due from Customers */}
              <div className="rounded-lg border-2 border-blue-200 bg-white shadow-2xs">
                <button
                  type="button"
                  onClick={() => setOpenCard(openCard === "B" ? null : "B")}
                  className="flex w-full items-center justify-between p-4 text-left hover:bg-blue-50/40 cursor-pointer"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-blue-800">
                      <TrendingUp className="h-4 w-4 text-blue-700" />
                      Gold Due from Customers
                    </div>
                    <div className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900">
                      {formatWeight3(summary.groupB_customerGoldOwed.totalFine)} g fine
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Across {summary.groupB_customerGoldOwed.openBillCount} unpaid bill(s)
                    </div>
                  </div>
                  {openCard === "B" ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {openCard === "B" && (
                  <div className="border-t border-slate-100 px-4 py-3 text-xs">
                    {summary.groupB_customerGoldOwed.items.length === 0 ? (
                      <p className="text-slate-500">No unpaid customer gold dues.</p>
                    ) : (
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-slate-200 text-left text-[11px] text-slate-500">
                            <th className="py-1">Bill #</th>
                            <th className="py-1 text-right">Due (g fine)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.groupB_customerGoldOwed.items.map((b) => (
                            <tr key={b.billId} className="border-b border-slate-100">
                              <td className="py-1 font-medium">
                                <Link
                                  href={`/customers/${b.customerId}`}
                                  className="text-blue-700 hover:underline"
                                >
                                  {b.billNumber}
                                </Link>
                              </td>
                              <td className="py-1 text-right tabular-nums font-semibold">
                                {formatWeight3(b.outstandingFine)} g
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    <div className="mt-2 text-right">
                      <Link
                        href="/billing"
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        View Bills →
                      </Link>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Gold in Production & Recovery */}
              <div className="rounded-lg border-2 border-amber-200 bg-white shadow-2xs">
                <button
                  type="button"
                  onClick={() => setOpenCard(openCard === "C" ? null : "C")}
                  className="flex w-full items-center justify-between p-4 text-left hover:bg-amber-50/40 cursor-pointer"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amber-800">
                      <Hammer className="h-4 w-4 text-amber-700" />
                      Production &amp; Karigar Recovery
                    </div>
                    <div className="mt-1.5 text-2xl font-extrabold tabular-nums text-slate-900">
                      {formatWeight3(summary.groupC_productionAndRecovery.totalFine)} g fine
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      With Karigars {formatWeight3(summary.groupC_productionAndRecovery.wipFine)} + Finished{" "}
                      {formatWeight3(summary.groupC_productionAndRecovery.finishedGoodsFine)} + Loss{" "}
                      {formatWeight3(summary.groupC_productionAndRecovery.outstandingLossFine)}
                    </div>
                  </div>
                  {openCard === "C" ? (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {openCard === "C" && (
                  <div className="space-y-3 border-t border-slate-100 px-4 py-3 text-xs">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-slate-700">
                          Work with karigars / between processes (
                          {formatWeight3(summary.groupC_productionAndRecovery.wipPhysical)} g raw •{" "}
                          {formatWeight3(summary.groupC_productionAndRecovery.wipFine)} g fine)
                        </div>
                        {summary.groupC_productionAndRecovery.wipOrders.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setWipModalFolder("ALL");
                              setWipModalStage("ALL");
                              setWipModalSearch("");
                              setWipModalOpen(true);
                            }}
                            className="px-2 py-0.5 text-[11px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 rounded cursor-pointer"
                          >
                            View All {summary.groupC_productionAndRecovery.wipOrders.length} Bags (Raw &amp; Fine) →
                          </button>
                        )}
                      </div>
                      {folderSummaries.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[10px]">
                          {folderSummaries.map((f) => (
                            <span
                              key={f.id}
                              className={`px-1.5 py-0.5 rounded border font-mono ${
                                f.id === "ACTIVE"
                                  ? "bg-blue-50 border-blue-200 text-blue-900"
                                  : "bg-amber-50 border-amber-200 text-amber-900"
                              }`}
                            >
                              {f.id === "ACTIVE" ? "Active Sheet" : f.title}:{" "}
                              {formatWeight3(f.wipPhysicalWeight || 0)}g raw •{" "}
                              {formatWeight3(f.wipFineWeight || 0)}g fine (
                              {f.wipBagCount ?? 0} bags)
                            </span>
                          ))}
                        </div>
                      )}
                      {summary.groupC_productionAndRecovery.wipOrders.length === 0 ? (
                        <div className="text-slate-400">None</div>
                      ) : (
                        <ul className="mt-1 space-y-0.5">
                          {summary.groupC_productionAndRecovery.wipOrders.map((w) => {
                            const fTitle = w.registerSheetId
                              ? folderSummaries.find((f) => f.id === w.registerSheetId)
                                  ?.title || "Saved Folder"
                              : "Active Sheet";
                            return (
                              <li key={w.orderId} className="flex justify-between items-center gap-2">
                                <span className="flex items-center gap-1.5 min-w-0">
                                  <Link
                                    href={`/production-register?order=${w.orderId}`}
                                    className="text-blue-700 hover:underline truncate"
                                  >
                                    Bag #{w.bagNumber} ({w.orderName})
                                  </Link>
                                  <span
                                    className={`px-1 py-0 text-[9px] font-semibold rounded border shrink-0 ${
                                      w.registerSheetId
                                        ? "bg-amber-50 text-amber-800 border-amber-200"
                                        : "bg-blue-50 text-blue-800 border-blue-200"
                                    }`}
                                  >
                                    {fTitle}
                                  </span>
                                </span>
                                <span className="tabular-nums font-medium shrink-0">
                                  {formatWeight3(w.custodyPhysical)} g raw •{" "}
                                  {formatWeight3(w.custodyFine)} g fine
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    <div>
                      <div className="font-semibold text-slate-700">
                        Finished jewellery waiting for delivery (
                        {formatWeight3(summary.groupC_productionAndRecovery.finishedGoodsFine)} g fine)
                      </div>
                      {summary.groupC_productionAndRecovery.finishedGoodsOrders.length === 0 ? (
                        <div className="text-slate-400">None</div>
                      ) : (
                        <ul className="mt-1 space-y-0.5">
                          {summary.groupC_productionAndRecovery.finishedGoodsOrders.map(
                            (fg) => {
                              const fgTitle = fg.registerSheetId
                                ? folderSummaries.find(
                                    (f) => f.id === fg.registerSheetId
                                  )?.title || "Saved Folder"
                                : "Active Sheet";
                              return (
                                <li key={fg.orderId} className="flex justify-between items-center gap-2">
                                  <span className="flex items-center gap-1.5 min-w-0">
                                    <Link
                                      href={`/production-register?order=${fg.orderId}`}
                                      className="text-blue-700 hover:underline truncate"
                                    >
                                      Bag #{fg.bagNumber} ({fg.orderName})
                                    </Link>
                                    <span
                                      className={`px-1 py-0 text-[9px] font-semibold rounded border shrink-0 ${
                                        fg.registerSheetId
                                          ? "bg-amber-50 text-amber-800 border-amber-200"
                                          : "bg-blue-50 text-blue-800 border-blue-200"
                                      }`}
                                    >
                                      {fgTitle}
                                    </span>
                                  </span>
                                  <span className="tabular-nums font-medium shrink-0">
                                    {formatWeight3(fg.netWeight)} g net
                                  </span>
                                </li>
                              );
                            }
                          )}
                        </ul>
                      )}
                    </div>

                    <div>
                      <div className="font-semibold text-slate-700">
                        Loss remaining to recover (
                        {formatWeight3(summary.groupC_productionAndRecovery.outstandingLossFine)} g fine)
                      </div>
                      {summary.groupC_productionAndRecovery.outstandingLosses.length === 0 ? (
                        <div className="text-slate-400">None</div>
                      ) : (
                        <ul className="mt-1 space-y-0.5">
                          {summary.groupC_productionAndRecovery.outstandingLosses.map(
                            (l, idx) => (
                              <li key={idx} className="flex justify-between">
                                <span>
                                  {l.karigarName} — {l.processType}
                                </span>
                                <span className="tabular-nums font-medium text-red-700">
                                  {formatWeight3(l.outstandingFine)} g fine
                                </span>
                              </li>
                            )
                          )}
                        </ul>
                      )}
                    </div>

                    <div className="flex justify-between pt-1">
                      <Link
                        href="/production-register"
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        View Orders →
                      </Link>
                      <Link
                        href="/recovery"
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        Recover Karigar Gold →
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Total Accounted Gold + Expandable Physical/Advance/Net Breakdown */}
            <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-amber-900">
                    Total Accounted Gold
                  </div>
                  <div className="mt-0.5 text-2xl font-bold tabular-nums text-amber-950">
                    {formatWeight3(summary.totals.totalAccountedGoldFine)} g fine
                  </div>
                  <p className="mt-0.5 text-xs text-amber-900">
                    Sum of gold with Admin ({formatWeight3(summary.groupA_adminStock.totalFine)}g) + gold due from customers ({formatWeight3(summary.groupB_customerGoldOwed.totalFine)}g) + gold in orders &amp; karigar recovery ({formatWeight3(summary.groupC_productionAndRecovery.totalFine)}g).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBreakdown((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 cursor-pointer"
                >
                  {showBreakdown ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <span>Physical Gold, Credits &amp; Net Position</span>
                </button>
              </div>

              {showBreakdown && (
                <div className="grid grid-cols-1 gap-3 pt-2 border-t border-amber-200 md:grid-cols-3">
                  <div className="rounded border border-slate-200 bg-white p-3">
                    <div className="text-[11px] font-semibold uppercase text-slate-600">
                      Physical Gold On Hand
                    </div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                      {formatWeight3(summary.totals.physicalGoldFine)} g fine
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                      {formatWeight3(summary.totals.physicalGoldMixed)} g mixed physical (Admin + With Karigars + Finished)
                    </div>
                  </div>

                  <div className="rounded border border-slate-200 bg-white p-3">
                    <div className="text-[11px] font-semibold uppercase text-slate-600">
                      Customer Advances &amp; Return Obligations
                    </div>
                    <div className="mt-1 text-xs text-slate-700 tabular-nums">
                      Unused Customer Advances:{" "}
                      <span className="font-semibold text-blue-700">
                        {formatWeight3(summary.totals.unusedCustomerGoldCredits)} g fine
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-700 tabular-nums">
                      Karigar Return Obligations:{" "}
                      <span className="font-semibold text-indigo-700">
                        {formatWeight3(summary.totals.karigarReturnObligations)} g fine
                      </span>
                    </div>
                  </div>

                  <div className="rounded border border-emerald-300 bg-emerald-50 p-3">
                    <div className="text-[11px] font-semibold uppercase text-emerald-800">
                      Net Tracked Gold Position
                    </div>
                    <div className="mt-1 text-lg font-bold tabular-nums text-emerald-950">
                      {formatWeight3(summary.totals.netTrackedGoldPosition)} g fine
                    </div>
                    <div className="mt-0.5 text-[11px] text-emerald-800">
                      Total Accounted Gold minus unused customer advances &amp; obligations
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : null}

        {/* Karigar WIP Breakdown Modal */}
        {wipModalOpen &&
          summary &&
          (() => {
            const allWip = summary.groupC_productionAndRecovery.wipOrders;
            const folderTitleOf = (sid?: string | null) =>
              sid
                ? folderSummaries.find((f) => f.id === sid)?.title || "Saved Folder"
                : "Active Sheet";

            const byFolder =
              wipModalFolder === "ALL"
                ? allWip
                : wipModalFolder === "ACTIVE"
                ? allWip.filter((w) => !w.registerSheetId)
                : allWip.filter((w) => w.registerSheetId === wipModalFolder);

            const stageStats = new Map<
              string,
              { count: number; raw: number; fine: number }
            >();
            for (const w of byFolder) {
              const st = w.stageType || "OTHER";
              const cur = stageStats.get(st) ?? { count: 0, raw: 0, fine: 0 };
              cur.count += 1;
              cur.raw += Number(w.custodyPhysical || 0);
              cur.fine += Number(w.custodyFine || 0);
              stageStats.set(st, cur);
            }

            const byStage =
              wipModalStage === "ALL"
                ? byFolder
                : byFolder.filter((w) => (w.stageType || "OTHER") === wipModalStage);

            const visibleWip = wipModalSearch.trim()
              ? smartFilterAndRank(byStage, wipModalSearch.trim(), (w) => [
                  { text: w.bagNumber, weight: 2.0 },
                  { text: w.orderName, weight: 1.4 },
                  { text: w.karigarName || "", weight: 1.3 },
                  { text: w.purityLabel || "", weight: 1.1 },
                ])
              : byStage;

            const totalRaw = visibleWip.reduce(
              (s, w) => s + Number(w.custodyPhysical || 0),
              0
            );
            const totalFine = visibleWip.reduce(
              (s, w) => s + Number(w.custodyFine || 0),
              0
            );

            const karatTotals = new Map<
              string,
              { count: number; raw: number; fine: number }
            >();
            for (const w of visibleWip) {
              const kl = w.purityLabel || "Unknown";
              const cur = karatTotals.get(kl) ?? { count: 0, raw: 0, fine: 0 };
              cur.count += 1;
              cur.raw += Number(w.custodyPhysical || 0);
              cur.fine += Number(w.custodyFine || 0);
              karatTotals.set(kl, cur);
            }

            const handlePrintWip = () => {
              const esc = (s: string) =>
                s
                  .replace(/&/g, "&amp;")
                  .replace(/</g, "&lt;")
                  .replace(/>/g, "&gt;");
              const folderLabel =
                wipModalFolder === "ALL"
                  ? "All Folders"
                  : wipModalFolder === "ACTIVE"
                  ? "Active Sheet"
                  : folderTitleOf(wipModalFolder);
              const rowsHtml = visibleWip
                .map((w, idx) => {
                  const stLabel = w.stageType
                    ? PROCESS_DISPLAY_LABELS[w.stageType as ProcessType] ||
                      w.stageType
                    : "-";
                  const karigarDisplay =
                    w.stageStatus === "PENDING"
                      ? w.karigarName
                        ? `Waiting / Not Assigned (from ${w.karigarName})`
                        : "Waiting / Not Assigned"
                      : w.karigarName || "-";
                  return `<tr>
                    <td style="text-align:center">${idx + 1}</td>
                    <td><strong>#${esc(w.bagNumber)}</strong></td>
                    <td>${esc(w.orderName)}</td>
                    <td>${esc(w.purityLabel || "-")}</td>
                    <td>${esc(stLabel)}</td>
                    <td>${esc(karigarDisplay)}</td>
                    <td>${esc(folderTitleOf(w.registerSheetId))}</td>
                    <td style="text-align:right;font-family:monospace">${formatWeight3(
                      w.custodyPhysical
                    )}</td>
                    <td style="text-align:right;font-family:monospace">${formatWeight3(
                      w.custodyFine
                    )}</td>
                  </tr>`;
                })
                .join("");

              const html = `<!doctype html><html><head><title>Karigar WIP Breakdown</title>
                <style>
                  body{font-family:Arial,sans-serif;font-size:11px;color:#0f172a;margin:16px}
                  h1{font-size:15px;margin:0 0 4px}
                  .meta{font-size:11px;color:#475569;margin-bottom:10px}
                  table{width:100%;border-collapse:collapse}
                  th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}
                  th{background:#f1f5f9;font-size:10px;text-transform:uppercase}
                  tfoot td{background:#fef3c7;font-weight:bold}
                </style></head><body>
                <h1>Work With Karigars (WIP Breakdown) — ${esc(folderLabel)}</h1>
                <div class="meta">${visibleWip.length} Bags • Total Raw: ${totalRaw.toFixed(
                3
              )} g • Total Fine: ${totalFine.toFixed(3)} g</div>
                <table>
                  <thead><tr>
                    <th>#</th><th>Bag #</th><th>Order</th><th>Karat</th><th>Stage</th><th>Karigar</th><th>Folder</th><th style="text-align:right">Raw (g)</th><th style="text-align:right">Fine (g)</th>
                  </tr></thead>
                  <tbody>${rowsHtml}</tbody>
                  <tfoot><tr>
                    <td colspan="7" style="text-align:right">Total (${visibleWip.length} bags):</td>
                    <td style="text-align:right;font-family:monospace">${totalRaw.toFixed(
                      3
                    )} g</td>
                    <td style="text-align:right;font-family:monospace">${totalFine.toFixed(
                      3
                    )} g</td>
                  </tr></tfoot>
                </table>
                </body></html>`;

              const iframe = document.createElement("iframe");
              iframe.style.position = "fixed";
              iframe.style.right = "0";
              iframe.style.bottom = "0";
              iframe.style.width = "0";
              iframe.style.height = "0";
              iframe.style.border = "0";
              document.body.appendChild(iframe);
              const doc = iframe.contentDocument || iframe.contentWindow?.document;
              if (doc) {
                doc.open();
                doc.write(html);
                doc.close();
                setTimeout(() => {
                  iframe.contentWindow?.focus();
                  iframe.contentWindow?.print();
                  setTimeout(() => iframe.remove(), 1500);
                }, 150);
              }
            };

            return (
              <div
                onClick={() => setWipModalOpen(false)}
                className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-2 sm:p-4"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-5xl max-h-[90vh] bg-white border border-slate-300 rounded-md shadow-2xl flex flex-col overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        Work With Karigars — Complete Bag Breakdown
                      </h2>
                      <p className="text-[11px] text-slate-600 font-mono">
                        Showing {visibleWip.length} bags • Raw:{" "}
                        <strong>{totalRaw.toFixed(3)} g</strong> • Fine:{" "}
                        <strong>{totalFine.toFixed(3)} g</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handlePrintWip}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-xs cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print List</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setWipModalOpen(false)}
                        aria-label="Close"
                        className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-xs cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Filters Bar */}
                  <div className="px-4 py-2.5 border-b border-slate-200 bg-white space-y-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Folder pills */}
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setWipModalFolder("ALL")}
                          className={`px-2 py-1 rounded-xs font-semibold border cursor-pointer ${
                            wipModalFolder === "ALL"
                              ? "bg-slate-900 text-white border-slate-900"
                              : "bg-slate-50 text-slate-700 border-slate-300"
                          }`}
                        >
                          All Folders ({allWip.length})
                        </button>
                        {folderSummaries.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setWipModalFolder(f.id)}
                            className={`px-2 py-1 rounded-xs font-semibold border cursor-pointer ${
                              wipModalFolder === f.id
                                ? "bg-blue-700 text-white border-blue-700"
                                : "bg-slate-50 text-slate-700 border-slate-300"
                            }`}
                          >
                            {f.id === "ACTIVE" ? "Active Sheet" : f.title} (
                            {f.wipBagCount ?? 0} •{" "}
                            {formatWeight3(f.wipPhysicalWeight || 0)}g)
                          </button>
                        ))}
                      </div>

                      {/* Search box */}
                      <div className="relative ml-auto min-w-[200px]">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                        <input
                          type="text"
                          value={wipModalSearch}
                          onChange={(e) => setWipModalSearch(e.target.value)}
                          placeholder="Search bag #, item, karigar, karat..."
                          className="w-full pl-8 pr-3 py-1 text-xs border border-slate-300 rounded-xs"
                        />
                      </div>
                    </div>

                    {/* Stage subtotal pills */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setWipModalStage("ALL")}
                        className={`px-2 py-0.5 rounded-xs text-[11px] font-semibold border cursor-pointer ${
                          wipModalStage === "ALL"
                            ? "bg-amber-700 text-white border-amber-700"
                            : "bg-amber-50 text-amber-900 border-amber-200"
                        }`}
                      >
                        All Stages ({byFolder.length} •{" "}
                        {byFolder
                          .reduce((s, w) => s + Number(w.custodyPhysical || 0), 0)
                          .toFixed(3)}
                        g)
                      </button>
                      {Array.from(stageStats.entries()).map(([st, info]) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setWipModalStage(st)}
                          className={`px-2 py-0.5 rounded-xs text-[11px] font-semibold border cursor-pointer ${
                            wipModalStage === st
                              ? "bg-amber-700 text-white border-amber-700"
                              : "bg-slate-50 text-slate-800 border-slate-300 hover:bg-amber-50"
                          }`}
                        >
                          {PROCESS_DISPLAY_LABELS[st as ProcessType] || st} (
                          {info.count} • {info.raw.toFixed(3)}g raw)
                        </button>
                      ))}
                    </div>

                    {/* Karat-wise subtotals */}
                    {karatTotals.size > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-semibold text-slate-500">
                          By Karat:
                        </span>
                        {Array.from(karatTotals.entries()).map(([k, info]) => (
                          <span
                            key={k}
                            className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-slate-700"
                          >
                            {k}: {info.count} bags •{" "}
                            <strong>{info.raw.toFixed(3)}g</strong> raw (
                            {info.fine.toFixed(3)}g fine)
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Table */}
                  <div className="flex-1 overflow-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead className="sticky top-0 bg-slate-100 border-b border-slate-300 text-slate-700 z-10">
                        <tr>
                          <th className="p-2 text-center font-semibold w-10">#</th>
                          <th className="p-2 text-left font-semibold">Bag #</th>
                          <th className="p-2 text-left font-semibold">Order Name</th>
                          <th className="p-2 text-left font-semibold">Karat</th>
                          <th className="p-2 text-left font-semibold">Current Stage</th>
                          <th className="p-2 text-left font-semibold">Karigar</th>
                          <th className="p-2 text-left font-semibold">Folder</th>
                          <th className="p-2 text-right font-semibold">Raw (g)</th>
                          <th className="p-2 text-right font-semibold">Fine (g)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleWip.length === 0 ? (
                          <tr>
                            <td
                              colSpan={9}
                              className="p-6 text-center text-slate-500"
                            >
                              No WIP bags match this filter.
                            </td>
                          </tr>
                        ) : (
                          visibleWip.map((w, idx) => (
                            <tr
                              key={w.orderId}
                              className="border-b border-slate-100 hover:bg-blue-50/40"
                            >
                              <td className="p-2 text-center text-slate-400 font-mono">
                                {idx + 1}
                              </td>
                              <td className="p-2 font-mono font-bold">
                                <Link
                                  href={`/production-register?order=${w.orderId}`}
                                  onClick={() => setWipModalOpen(false)}
                                  className="text-blue-700 hover:underline"
                                >
                                  #{w.bagNumber}
                                </Link>
                              </td>
                              <td className="p-2 text-slate-900 font-medium">
                                {w.orderName}
                              </td>
                              <td className="p-2 text-slate-700">
                                {w.purityLabel || "-"}
                              </td>
                              <td className="p-2 text-slate-700">
                                {w.stageType
                                  ? PROCESS_DISPLAY_LABELS[
                                      w.stageType as ProcessType
                                    ] || w.stageType
                                  : "-"}
                                {w.stageStatus ? (
                                  <span className="ml-1 text-[10px] text-slate-500">
                                    ({w.stageStatus === "IN_PROGRESS" ? "In Progress" : w.stageStatus === "PENDING" ? "Pending" : w.stageStatus})
                                  </span>
                                ) : null}
                              </td>
                              <td className="p-2 text-slate-700">
                                {w.stageStatus === "PENDING" ? (
                                  <span className="text-amber-700 font-medium">
                                    Waiting / Not Assigned
                                    {w.karigarName ? (
                                      <span className="text-slate-500 font-normal">
                                        {" "}
                                        (from {w.karigarName})
                                      </span>
                                    ) : null}
                                  </span>
                                ) : (
                                  w.karigarName || "-"
                                )}
                              </td>
                              <td className="p-2">
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                                    w.registerSheetId
                                      ? "bg-amber-50 text-amber-800 border-amber-200"
                                      : "bg-blue-50 text-blue-800 border-blue-200"
                                  }`}
                                >
                                  {folderTitleOf(w.registerSheetId)}
                                </span>
                              </td>
                              <td className="p-2 text-right font-mono font-bold text-slate-900 tabular-nums">
                                {formatWeight3(w.custodyPhysical)}
                              </td>
                              <td className="p-2 text-right font-mono text-amber-900 tabular-nums">
                                {formatWeight3(w.custodyFine)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {visibleWip.length > 0 && (
                        <tfoot className="sticky bottom-0 bg-amber-50 border-t-2 border-amber-300 font-bold">
                          <tr>
                            <td colSpan={7} className="p-2 text-right text-amber-950">
                              Total ({visibleWip.length} bags):
                            </td>
                            <td className="p-2 text-right font-mono text-amber-950 tabular-nums">
                              {totalRaw.toFixed(3)} g
                            </td>
                            <td className="p-2 text-right font-mono text-amber-950 tabular-nums">
                              {totalFine.toFixed(3)} g
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}
      </div>
    </AppShell>
  );
}
