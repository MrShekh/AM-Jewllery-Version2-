"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Home,
  ShoppingBag,
  Monitor,
  RefreshCw,
  LogOut,
  ChevronDown,
  ChevronUp,
  CalendarClock,
  Vault,
  Users,
  Hammer,
  TrendingUp,
  Flame,
  FolderOpen,
  Search,
  Phone,
  X,
  MessageSquare,
  Volume2,
} from "lucide-react";
import type { AppShellUser } from "@/components/AppShell";
import { clearAllClientCache, fetchActorCached } from "@/lib/client-cache";
import { formatWeight3 } from "@/lib/decimal";
import {
  formatKolkataDateDDMMYYYY,
  getKolkataMonthKey,
} from "@/lib/date-and-export";
import { PROCESS_DISPLAY_LABELS, ProcessType } from "@/lib/domain/types";
import { smartFilterAndRank } from "@/lib/smart-search";
import type { AdminMakingChargeSummary, MakingChargeFilter } from "@/lib/admin-making-charge";
import type { CastingLossFilter, CastingLossSummary } from "@/lib/casting-loss";
import type { SchedulerAlertsSummary } from "@/lib/scheduler-service";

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

interface FolderSummaryRow {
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
}

interface RequestItemRow {
  id: string;
  quantity: number;
  linkedBagQuantity: number;
  size: string | null;
  purityLabelSnapshot: string | null;
  targetWeight: string | null;
  requestedChanges: string | null;
  textInstructions: string | null;
  voiceAttachmentId: string | null;
  referenceMediaIds: string[];
  designSnapshot: {
    code?: string;
    name?: string;
    thumbnailUrl?: string | null;
  };
  bagLinks: Array<{
    id: string;
    linkedQuantity: number;
    order: { id: string; bagNumber: string; status: string };
  }>;
}

interface RequestRow {
  id: string;
  requestNumber: string;
  status: string;
  requestedDeliveryDate: string | null;
  confirmedDeliveryDate: string | null;
  customerNote: string | null;
  managerVisibleNote: string | null;
  hasPendingChangeReq: boolean;
  submittedAt: string;
  submittedByName?: string | null;
  customer: {
    id: string;
    customerCode: string;
    name: string;
    phone: string | null;
    profilePhotoUrl?: string | null;
  };
  items: RequestItemRow[];
  messages: Array<{
    id: string;
    senderRole: string;
    senderName: string;
    messageType: string;
    body: string;
    createdAt: string;
  }>;
}

interface AppOrdersWorkspace {
  counts: {
    newToday: number;
    awaitingApproval: number;
    waitingCustomerInfo: number;
    approvedAwaitingBag: number;
  };
  requests: RequestRow[];
}

type OrderFilterMode =
  | "ALL"
  | "AWAITING_APPROVAL"
  | "TODAY"
  | "APPROVED"
  | "MORE_DETAILS_NEEDED"
  | "DECLINED";

function getTodayYmdIst(): string {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function getItemPhotoUrls(it: RequestItemRow): string[] {
  const urls: string[] = [];
  if (it.designSnapshot?.thumbnailUrl) {
    urls.push(it.designSnapshot.thumbnailUrl);
  }
  for (const mid of it.referenceMediaIds || []) {
    const u = `/api/app-attachments/${mid}`;
    if (!urls.includes(u)) urls.push(u);
  }
  return urls;
}

function statusBadgeStyle(status: string): string {
  switch (status) {
    case "AWAITING_APPROVAL":
      return "bg-amber-100 text-amber-900 border-amber-300";
    case "APPROVED":
      return "bg-emerald-100 text-emerald-900 border-emerald-300";
    case "MORE_DETAILS_NEEDED":
      return "bg-sky-100 text-sky-900 border-sky-300";
    case "DECLINED":
    case "CANCELLED":
      return "bg-rose-100 text-rose-900 border-rose-300";
    default:
      return "bg-slate-100 text-slate-800 border-slate-300";
  }
}

function formatStatusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

export default function OwnerMobileDashboardPage() {
  const router = useRouter();
  const [actor, setActor] = useState<AppShellUser | null>(null);
  const [activeTab, setActiveTab] = useState<"home" | "orders">("home");

  // Manufacturing Home data
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [adminMakingCharge, setAdminMakingCharge] =
    useState<AdminMakingChargeSummary | null>(null);
  const [castingLoss, setCastingLoss] = useState<CastingLossSummary | null>(null);
  const [schedulerAlerts, setSchedulerAlerts] =
    useState<SchedulerAlertsSummary | null>(null);
  const [folderSummaries, setFolderSummaries] = useState<FolderSummaryRow[]>([]);

  const [makingFilter, setMakingFilter] = useState<MakingChargeFilter>("today");
  const [makingSheetId, setMakingSheetId] = useState<string>("ALL");
  const [makingMonth, setMakingMonth] = useState<string>(() =>
    getKolkataMonthKey(new Date())
  );
  const [castingFilter, setCastingFilter] = useState<CastingLossFilter>("today");
  const [castingMonth, setCastingMonth] = useState<string>(() =>
    getKolkataMonthKey(new Date())
  );

  // App Orders data (strictly read-only)
  const [appOrdersData, setAppOrdersData] = useState<AppOrdersWorkspace | null>(null);
  const [orderFilter, setOrderFilter] = useState<OrderFilterMode>("ALL");
  const [orderSearch, setOrderSearch] = useState("");
  const [expandedMsgsReqId, setExpandedMsgsReqId] = useState<string | null>(null);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

  // Accordion panels in Home tab
  const [showPurityStock, setShowPurityStock] = useState(false);
  const [showOpenBills, setShowOpenBills] = useState(false);
  const [showProdBreakdown, setShowProdBreakdown] = useState(false);
  const [prodSubTab, setProdSubTab] = useState<"wip" | "karigar" | "fg">("wip");
  const [wipSearch, setWipSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>("");
  const lastFetchAtRef = useRef<number>(0);

  const loadOwnerData = useCallback(
    async (opts?: {
      nextMakingFilter?: MakingChargeFilter;
      nextMakingSheetId?: string;
      nextMakingMonth?: string;
      nextCastingFilter?: CastingLossFilter;
      nextCastingMonth?: string;
      quiet?: boolean;
    }) => {
      if (!opts?.quiet) setLoading(true);
      setError(null);
      try {
        const currentActor = await fetchActorCached();
        if (!currentActor) {
          router.replace("/login");
          return;
        }
        if (currentActor.role === "CUSTOMER") {
          router.replace("/customer-app");
          return;
        }
        if (currentActor.role === "CAD_DESIGNER") {
          router.replace("/cad-dashboard");
          return;
        }
        if (currentActor.role !== "OWNER_ADMIN") {
          router.replace("/dashboard");
          return;
        }
        setActor(currentActor);

        const mFilter = opts?.nextMakingFilter ?? makingFilter;
        const mSheet = opts?.nextMakingSheetId ?? makingSheetId;
        const mMonth = opts?.nextMakingMonth ?? makingMonth;
        const cFilter = opts?.nextCastingFilter ?? castingFilter;
        const cMonth = opts?.nextCastingMonth ?? castingMonth;

        const qs = new URLSearchParams();
        qs.set("makingFilter", mFilter);
        if (mSheet && mSheet !== "ALL") qs.set("makingSheetId", mSheet);
        if (mFilter === "month") qs.set("month", mMonth);
        qs.set("castingFilter", cFilter);
        if (cFilter === "month") qs.set("castingMonth", cMonth);

        const [dashRes, appRes] = await Promise.all([
          fetch(`/api/dashboard?${qs.toString()}`, { cache: "no-store" }),
          fetch("/api/app-orders", { cache: "no-store" }),
        ]);

        const dashJson = await dashRes.json();
        if (!dashRes.ok || !dashJson.ok) {
          throw new Error(dashJson.error || "Failed to load dashboard summary");
        }
        setSummary(dashJson.summary);
        setAdminMakingCharge(dashJson.adminMakingCharge || null);
        setCastingLoss(dashJson.castingLoss || null);
        setSchedulerAlerts(dashJson.schedulerAlerts || null);
        setFolderSummaries(dashJson.folderSummaries || []);

        if (appRes.ok) {
          const appJson = await appRes.json();
          if (appJson?.ok) {
            setAppOrdersData({
              counts: appJson.counts,
              requests: appJson.requests || [],
            });
          }
        }

        lastFetchAtRef.current = Date.now();
        const now = new Date();
        setLastUpdatedLabel(
          now.toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
          })
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load data");
      } finally {
        setLoading(false);
      }
    },
    [router, makingFilter, makingSheetId, makingMonth, castingFilter, castingMonth]
  );

  useEffect(() => {
    void loadOwnerData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-refresh when returning to the phone app
  useEffect(() => {
    const onResume = () => {
      if (document.visibilityState === "hidden") return;
      if (Date.now() - lastFetchAtRef.current < 15_000) return;
      void loadOwnerData({ quiet: true });
    };
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("focus", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [loadOwnerData]);

  async function handleLogout() {
    clearAllClientCache();
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const karigarLossSummary = useMemo(() => {
    if (!summary) return [];
    const map = new Map<
      string,
      { karigarId: string; karigarName: string; totalFine: number; entries: number }
    >();
    for (const item of summary.groupC_productionAndRecovery.outstandingLosses) {
      const cur = map.get(item.karigarId) ?? {
        karigarId: item.karigarId,
        karigarName: item.karigarName,
        totalFine: 0,
        entries: 0,
      };
      cur.totalFine += Number(item.outstandingFine || 0);
      cur.entries += 1;
      map.set(item.karigarId, cur);
    }
    return [...map.values()].sort((a, b) => b.totalFine - a.totalFine);
  }, [summary]);

  const filteredWipOrders = useMemo(() => {
    if (!summary) return [];
    const list = summary.groupC_productionAndRecovery.wipOrders;
    const q = wipSearch.trim();
    if (!q) return list;
    return smartFilterAndRank(list, q, (o) => [
      { text: o.bagNumber, weight: 1.5 },
      { text: o.orderName, weight: 1.2 },
      { text: o.karigarName || "", weight: 1.1 },
    ]);
  }, [summary, wipSearch]);

  const sortedOpenBills = useMemo(() => {
    if (!summary) return [];
    return [...summary.groupB_customerGoldOwed.items].sort(
      (a, b) => Number(b.outstandingFine || 0) - Number(a.outstandingFine || 0)
    );
  }, [summary]);

  const filteredAppRequests = useMemo(() => {
    const all = appOrdersData?.requests ?? [];
    const todayYmd = getTodayYmdIst();
    const byStatus = all.filter((r) => {
      if (orderFilter === "ALL") return true;
      if (orderFilter === "TODAY") {
        const istDate = new Date(
          new Date(r.submittedAt).getTime() + 330 * 60 * 1000
        )
          .toISOString()
          .slice(0, 10);
        return istDate === todayYmd;
      }
      return r.status === orderFilter;
    });
    const q = orderSearch.trim();
    if (!q) return byStatus;
    return smartFilterAndRank(byStatus, q, (r) => [
      { text: r.requestNumber, weight: 1.5 },
      { text: r.customer.name, weight: 1.4 },
      { text: r.customer.customerCode, weight: 1.1 },
      { text: r.customer.phone || "", weight: 1.1 },
      {
        text: r.items
          .map(
            (it) =>
              `${it.designSnapshot?.code || ""} ${it.designSnapshot?.name || ""}`
          )
          .join(" "),
        weight: 1.2,
      },
    ]);
  }, [appOrdersData, orderFilter, orderSearch]);

  const awaitingCount = appOrdersData?.counts?.awaitingApproval ?? 0;

  if (!actor && loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-xs text-slate-600">
        Loading Owner Mobile Dashboard...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-24">
      {/* Sticky Emerald Mobile App Header */}
      <header className="sticky top-0 z-30 bg-[#0F3D2E] text-white shadow-sm">
        <div className="max-w-lg mx-auto px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/am-logo-icon.png"
              alt="AM Jewellery"
              className="w-8 h-8 rounded-lg object-contain bg-white/95 p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-tight truncate">
                AM Owner Mobile
              </div>
              <div className="text-[11px] text-emerald-100/90 truncate">
                {actor?.name || "Owner Admin"}
                {lastUpdatedLabel ? ` • ${lastUpdatedLabel}` : ""}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadOwnerData()}
              disabled={loading}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              title="Refresh live balances & orders"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? "animate-spin" : ""}`}
              />
            </button>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white"
              title="Open Full Desktop ERP"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>ERP</span>
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="p-2 rounded-lg bg-white/10 hover:bg-rose-500/80 text-white cursor-pointer"
              title="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-3 pt-3 space-y-3">
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-800 font-medium">
            {error}
          </div>
        )}

        {/* ==================== TAB 1: MANUFACTURING HOME ==================== */}
        {activeTab === "home" && (
          <>
            {/* Delivery Deadline Alert Strip */}
            {schedulerAlerts &&
              (schedulerAlerts.overdueCount > 0 ||
                schedulerAlerts.dueIn3DaysNotReadyCount > 0 ||
                schedulerAlerts.urgentCount > 0) && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-1.5 shadow-2xs">
                  <div className="flex items-center justify-between text-xs font-extrabold text-amber-950">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="w-4 h-4 text-amber-700" />
                      Delivery Alerts
                    </span>
                    <Link
                      href="/scheduler"
                      className="text-[11px] font-bold text-amber-900 underline"
                    >
                      Scheduler →
                    </Link>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {schedulerAlerts.overdueCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300 font-bold">
                        {schedulerAlerts.overdueCount} Overdue
                      </span>
                    )}
                    {schedulerAlerts.dueIn3DaysNotReadyCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 border border-orange-300 font-bold">
                        {schedulerAlerts.dueIn3DaysNotReadyCount} Due ≤ 3 Days
                      </span>
                    )}
                    {schedulerAlerts.urgentCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white font-bold">
                        {schedulerAlerts.urgentCount} Urgent
                      </span>
                    )}
                  </div>
                </div>
              )}

            {summary ? (
              <>
                {/* Hero Card: Total Accounted Gold */}
                <div className="rounded-2xl bg-gradient-to-br from-[#0F3D2E] to-[#14533E] text-white p-4 shadow-sm">
                  <div className="text-[11px] uppercase tracking-wider font-semibold text-emerald-200">
                    Total Accounted Fine Gold
                  </div>
                  <div className="text-3xl font-extrabold font-mono tabular-nums mt-1">
                    {formatWeight3(summary.totals.totalAccountedGoldFine)} g
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 mt-3 pt-3 border-t border-white/15 text-xs">
                    <div>
                      <div className="text-[10px] text-emerald-200/90 uppercase">
                        Physical On Hand
                      </div>
                      <div className="font-mono font-bold text-sm">
                        {formatWeight3(summary.totals.physicalGoldFine)} g fine
                      </div>
                      <div className="text-[10px] font-mono text-emerald-100/80">
                        {formatWeight3(summary.totals.physicalGoldMixed)} g raw
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-emerald-200/90 uppercase">
                        Customer Advance
                      </div>
                      <div className="font-mono font-bold text-sm">
                        {formatWeight3(summary.totals.unusedCustomerGoldCredits)} g
                      </div>
                      <div className="text-[10px] text-emerald-100/80">
                        Fine credit held
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card 1: Gold in Locker (Admin Stock) */}
                <div className="rounded-xl bg-white border border-emerald-200 shadow-2xs overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowPurityStock((v) => !v)}
                    className="w-full p-3.5 text-left flex items-center justify-between gap-2 cursor-pointer active:bg-slate-50"
                  >
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-emerald-800">
                        <Vault className="w-3.5 h-3.5" />
                        Gold in Locker (Admin Stock)
                      </div>
                      <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                        {formatWeight3(summary.groupA_adminStock.totalFine)} g{" "}
                        <span className="text-xs font-semibold text-slate-500">
                          fine
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-600 mt-0.5">
                        {formatWeight3(summary.groupA_adminStock.mixedPhysical)} g mixed physical
                      </div>
                    </div>
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 shrink-0">
                      <span>Karat</span>
                      {showPurityStock ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </div>
                  </button>
                  {showPurityStock && (
                    <div className="px-3.5 pb-3 pt-2 border-t border-slate-100 bg-slate-50/70 space-y-1.5">
                      {summary.groupA_adminStock.byPurity.map((p) => (
                        <div
                          key={p.purityId}
                          className="flex items-center justify-between text-xs py-1 border-b border-slate-200/60 last:border-b-0"
                        >
                          <span className="font-semibold text-slate-800">
                            {p.displayLabel}
                          </span>
                          <span className="font-mono text-slate-700">
                            <strong>{formatWeight3(p.physicalWeight)}g</strong>{" "}
                            <span className="text-[11px] text-slate-500">
                              ({formatWeight3(p.fineWeight)}g fine)
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Card 2: Gold Due from Customers */}
                <div className="rounded-xl bg-white border border-blue-200 shadow-2xs overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowOpenBills((v) => !v)}
                    className="w-full p-3.5 text-left flex items-center justify-between gap-2 cursor-pointer active:bg-slate-50"
                  >
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-blue-800">
                        <Users className="w-3.5 h-3.5" />
                        Gold Due from Customers
                      </div>
                      <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                        {formatWeight3(summary.groupB_customerGoldOwed.totalFine)} g{" "}
                        <span className="text-xs font-semibold text-slate-500">
                          fine
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        Across {summary.groupB_customerGoldOwed.openBillCount} open bill(s)
                      </div>
                    </div>
                    <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 shrink-0">
                      <span>Bills</span>
                      {showOpenBills ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </div>
                  </button>
                  {showOpenBills && (
                    <div className="px-3.5 pb-3 pt-2 border-t border-slate-100 bg-slate-50/70 max-h-60 overflow-y-auto space-y-1">
                      {sortedOpenBills.length === 0 ? (
                        <div className="text-xs text-slate-500 py-1">
                          No unpaid bills.
                        </div>
                      ) : (
                        sortedOpenBills.slice(0, 30).map((b) => (
                          <div
                            key={b.billId}
                            className="flex items-center justify-between text-xs py-1 border-b border-slate-200/60 last:border-b-0"
                          >
                            <span className="font-mono font-semibold text-slate-800">
                              {b.billNumber}
                            </span>
                            <span
                              className={`font-mono font-bold ${
                                Number(b.outstandingFine) < 0
                                  ? "text-emerald-700"
                                  : "text-blue-900"
                              }`}
                            >
                              {formatWeight3(b.outstandingFine)} g fine
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Card 3: Production & Karigar Recovery */}
                <div className="rounded-xl bg-white border border-amber-300 shadow-2xs overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowProdBreakdown((v) => !v)}
                    className="w-full p-3.5 text-left cursor-pointer active:bg-slate-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-amber-900">
                          <Hammer className="w-3.5 h-3.5" />
                          Production &amp; Karigar Recovery
                        </div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                          {formatWeight3(summary.groupC_productionAndRecovery.totalFine)} g{" "}
                          <span className="text-xs font-semibold text-slate-500">
                            fine
                          </span>
                        </div>
                      </div>
                      <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-900 shrink-0">
                        <span>Details</span>
                        {showProdBreakdown ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 mt-2.5 pt-2.5 border-t border-slate-100 text-[11px]">
                      <div className="rounded-lg bg-amber-50/70 p-2">
                        <div className="text-[10px] font-semibold text-amber-900">
                          With Karigars
                        </div>
                        <div className="font-mono font-bold text-slate-900 mt-0.5">
                          {formatWeight3(summary.groupC_productionAndRecovery.wipFine)}g
                        </div>
                        <div className="text-[10px] font-mono text-slate-600">
                          {formatWeight3(summary.groupC_productionAndRecovery.wipPhysical)}g raw •{" "}
                          {summary.groupC_productionAndRecovery.wipOrders.length}
                        </div>
                      </div>
                      <div className="rounded-lg bg-emerald-50/70 p-2">
                        <div className="text-[10px] font-semibold text-emerald-900">
                          Finished Goods
                        </div>
                        <div className="font-mono font-bold text-slate-900 mt-0.5">
                          {formatWeight3(summary.groupC_productionAndRecovery.finishedGoodsFine)}g
                        </div>
                        <div className="text-[10px] font-mono text-slate-600">
                          {formatWeight3(summary.groupC_productionAndRecovery.finishedGoodsPhysical)}g raw •{" "}
                          {summary.groupC_productionAndRecovery.finishedGoodsOrders.length}
                        </div>
                      </div>
                      <div className="rounded-lg bg-rose-50/70 p-2">
                        <div className="text-[10px] font-semibold text-rose-900">
                          Karigar Loss
                        </div>
                        <div className="font-mono font-bold text-rose-900 mt-0.5">
                          {formatWeight3(summary.groupC_productionAndRecovery.outstandingLossFine)}g
                        </div>
                        <div className="text-[10px] text-slate-600">
                          {karigarLossSummary.length} karigar(s)
                        </div>
                      </div>
                    </div>
                  </button>

                  {showProdBreakdown && (
                    <div className="px-3.5 pb-3 pt-2 border-t border-slate-200 bg-slate-50 space-y-2.5">
                      <div className="flex gap-1.5">
                        {(
                          [
                            ["wip", `WIP Bags (${summary.groupC_productionAndRecovery.wipOrders.length})`],
                            ["karigar", `Losses (${karigarLossSummary.length})`],
                            ["fg", `Finished (${summary.groupC_productionAndRecovery.finishedGoodsOrders.length})`],
                          ] as const
                        ).map(([tId, tLabel]) => (
                          <button
                            key={tId}
                            type="button"
                            onClick={() => setProdSubTab(tId)}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer ${
                              prodSubTab === tId
                                ? "bg-amber-700 text-white border-amber-700"
                                : "bg-white text-slate-700 border-slate-300"
                            }`}
                          >
                            {tLabel}
                          </button>
                        ))}
                      </div>

                      {prodSubTab === "wip" && (
                        <>
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                            <input
                              type="search"
                              value={wipSearch}
                              onChange={(e) => setWipSearch(e.target.value)}
                              placeholder="Search bag #, item, or karigar..."
                              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div className="max-h-64 overflow-y-auto space-y-1.5">
                            {filteredWipOrders.slice(0, 40).map((w) => (
                              <div
                                key={w.orderId}
                                className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 truncate">
                                    #{w.bagNumber} • {w.orderName}
                                  </div>
                                  <div className="text-[11px] text-slate-600 truncate">
                                    {w.karigarName || "Unassigned"} •{" "}
                                    {w.stageType
                                      ? PROCESS_DISPLAY_LABELS[w.stageType as ProcessType] || w.stageType
                                      : "Pending"}
                                  </div>
                                </div>
                                <div className="text-right font-mono shrink-0">
                                  <div className="font-bold text-amber-900">
                                    {formatWeight3(w.custodyPhysical)} g
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {formatWeight3(w.custodyFine)} g fine
                                  </div>
                                </div>
                              </div>
                            ))}
                            {filteredWipOrders.length === 0 && (
                              <div className="text-xs text-slate-500 text-center py-3">
                                No matching WIP bags.
                              </div>
                            )}
                          </div>
                        </>
                      )}

                      {prodSubTab === "karigar" && (
                        <div className="space-y-1.5 max-h-64 overflow-y-auto">
                          {karigarLossSummary.map((k) => (
                            <div
                              key={k.karigarId}
                              className="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs"
                            >
                              <div>
                                <div className="font-bold text-slate-900">
                                  {k.karigarName}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {k.entries} process loss item(s)
                                </div>
                              </div>
                              <div className="font-mono font-bold text-rose-800">
                                {formatWeight3(k.totalFine)} g fine
                              </div>
                            </div>
                          ))}
                          {karigarLossSummary.length === 0 && (
                            <div className="text-xs text-slate-500 text-center py-3">
                              No unsettled karigar losses.
                            </div>
                          )}
                        </div>
                      )}

                      {prodSubTab === "fg" && (
                        <div className="space-y-1.5 max-h-64 overflow-y-auto">
                          {summary.groupC_productionAndRecovery.finishedGoodsOrders.map(
                            (fg) => (
                              <div
                                key={fg.orderId}
                                className="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-xs"
                              >
                                <div className="font-bold text-slate-900 truncate">
                                  #{fg.bagNumber} • {fg.orderName}
                                </div>
                                <div className="font-mono font-bold text-emerald-800 shrink-0">
                                  {formatWeight3(fg.netWeight)} g
                                </div>
                              </div>
                            )
                          )}
                          {summary.groupC_productionAndRecovery.finishedGoodsOrders
                            .length === 0 && (
                            <div className="text-xs text-slate-500 text-center py-3">
                              No finished goods awaiting delivery.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Card 4: Total Making Charge (Admin Internal) */}
                {adminMakingCharge && (
                  <div className="rounded-xl bg-white border border-amber-300 p-3.5 space-y-2.5 shadow-2xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-amber-800">
                          <TrendingUp className="w-3.5 h-3.5" />
                          Total Making Charge (Internal)
                        </div>
                        <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                          {formatWeight3(adminMakingCharge.totalRupees)} g
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {adminMakingCharge.billCount}{" "}
                          {adminMakingCharge.billCount === 1 ? "bill" : "bills"} •{" "}
                          {adminMakingCharge.filter === "all"
                            ? "All Dates"
                            : adminMakingCharge.fromDate === adminMakingCharge.toDate
                            ? adminMakingCharge.fromDate
                            : `${adminMakingCharge.fromDate} → ${adminMakingCharge.toDate}`}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={makingSheetId}
                        onChange={(e) => {
                          const nextSheet = e.target.value;
                          const nextFilter =
                            nextSheet !== "ALL" && makingFilter === "today"
                              ? "all"
                              : makingFilter;
                          setMakingSheetId(nextSheet);
                          setMakingFilter(nextFilter);
                          void loadOwnerData({
                            nextMakingSheetId: nextSheet,
                            nextMakingFilter: nextFilter,
                            quiet: true,
                          });
                        }}
                        className="px-2 py-1 text-[11px] font-semibold border border-amber-300 rounded-lg bg-amber-50 text-slate-900"
                      >
                        <option value="ALL">All Folders</option>
                        {folderSummaries.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.title}
                          </option>
                        ))}
                      </select>

                      {(
                        [
                          ["today", "Today"],
                          ["month", "Monthly"],
                          ["all", "All"],
                        ] as const
                      ).map(([fId, fLabel]) => (
                        <button
                          key={fId}
                          type="button"
                          onClick={() => {
                            setMakingFilter(fId);
                            void loadOwnerData({
                              nextMakingFilter: fId,
                              quiet: true,
                            });
                          }}
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border cursor-pointer ${
                            makingFilter === fId
                              ? "bg-amber-600 text-white border-amber-600"
                              : "bg-white text-slate-700 border-slate-300"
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
                            const nextM = e.target.value;
                            setMakingMonth(nextM);
                            void loadOwnerData({
                              nextMakingFilter: "month",
                              nextMakingMonth: nextM,
                              quiet: true,
                            });
                          }}
                          className="px-2 py-1 text-[11px] border border-slate-300 rounded-lg bg-white font-mono"
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* Card 5: Casting Loss */}
                {castingLoss && (
                  <div className="rounded-xl bg-white border border-orange-300 p-3.5 space-y-2 shadow-2xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-orange-800">
                          <Flame className="w-3.5 h-3.5" />
                          Casting Loss (Fine Converted)
                        </div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                          {formatWeight3(castingLoss.totalFineGrams)} g fine
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {castingLoss.entryCount}{" "}
                          {castingLoss.entryCount === 1 ? "entry" : "entries"} •{" "}
                          {castingLoss.fromDate === castingLoss.toDate
                            ? castingLoss.fromDate
                            : `${castingLoss.fromDate} → ${castingLoss.toDate}`}
                          {Number(castingLoss.allPendingFineGrams) > 0 && (
                            <span className="ml-1 font-semibold text-orange-800">
                              (Pending: {formatWeight3(castingLoss.allPendingFineGrams)}g)
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            ["today", "Today"],
                            ["month", "Month"],
                          ] as const
                        ).map(([cId, cLabel]) => (
                          <button
                            key={cId}
                            type="button"
                            onClick={() => {
                              setCastingFilter(cId);
                              void loadOwnerData({
                                nextCastingFilter: cId,
                                quiet: true,
                              });
                            }}
                            className={`px-2 py-1 text-[11px] font-bold rounded-lg border cursor-pointer ${
                              castingFilter === cId
                                ? "bg-orange-600 text-white border-orange-600"
                                : "bg-white text-slate-700 border-slate-300"
                            }`}
                          >
                            {cLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                    {castingFilter === "month" && (
                      <input
                        type="month"
                        value={castingMonth}
                        onChange={(e) => {
                          const nextCM = e.target.value;
                          setCastingMonth(nextCM);
                          void loadOwnerData({
                            nextCastingFilter: "month",
                            nextCastingMonth: nextCM,
                            quiet: true,
                          });
                        }}
                        className="px-2 py-1 text-[11px] border border-slate-300 rounded-lg bg-white font-mono"
                      />
                    )}
                  </div>
                )}

                {/* Card 6: Production Folders / Sheets */}
                {folderSummaries.length > 0 && (
                  <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-800">
                        <FolderOpen className="w-3.5 h-3.5 text-blue-700" />
                        Production Folders / Sheets
                      </div>
                    </div>
                    <div className="space-y-2">
                      {folderSummaries.map((f) => (
                        <div
                          key={f.id}
                          className={`rounded-lg border p-2.5 text-xs ${
                            f.id === "ACTIVE"
                              ? "bg-blue-50/70 border-blue-200"
                              : "bg-slate-50 border-slate-200"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 truncate">
                              {f.title}
                            </span>
                            <span className="text-[11px] text-slate-600 shrink-0">
                              {f.inProcessCount} Run • {f.completedCount} Done
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-700 mt-1">
                            <span>
                              Issued: {f.totalIssuedWeight}g • Loss: {f.totalLossWeight}g
                            </span>
                            {f.totalMakingCharge !== undefined && (
                              <span className="font-bold text-emerald-700">
                                Making: {formatWeight3(f.totalMakingCharge)}g
                              </span>
                            )}
                          </div>
                          {Number(f.wipFineWeight || 0) > 0 && (
                            <div className="text-[11px] font-mono font-semibold text-amber-900 mt-1">
                              With Karigars: {formatWeight3(f.wipFineWeight || 0)}g fine (
                              {formatWeight3(f.wipPhysicalWeight || 0)}g raw •{" "}
                              {f.wipBagCount ?? 0} bags)
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
                Loading workshop gold balances...
              </div>
            )}
          </>
        )}

        {/* ==================== TAB 2: CUSTOMER APP ORDERS (VIEW ONLY) ==================== */}
        {activeTab === "orders" && (
          <>
            <div className="flex items-center justify-between">
              <div className="text-xs font-extrabold text-slate-900">
                Customer App Orders
              </div>
              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold uppercase tracking-wide">
                View Only
              </span>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-2">
                <div className="text-lg font-extrabold font-mono text-amber-900">
                  {appOrdersData?.counts.awaitingApproval ?? 0}
                </div>
                <div className="text-[10px] font-semibold text-amber-800">
                  Pending
                </div>
              </div>
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-2">
                <div className="text-lg font-extrabold font-mono text-blue-900">
                  {appOrdersData?.counts.newToday ?? 0}
                </div>
                <div className="text-[10px] font-semibold text-blue-800">
                  Today
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2">
                <div className="text-lg font-extrabold font-mono text-emerald-900">
                  {
                    (appOrdersData?.requests ?? []).filter(
                      (r) => r.status === "APPROVED"
                    ).length
                  }
                </div>
                <div className="text-[10px] font-semibold text-emerald-800">
                  Approved
                </div>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-2">
                <div className="text-lg font-extrabold font-mono text-slate-900">
                  {(appOrdersData?.requests ?? []).length}
                </div>
                <div className="text-[10px] font-semibold text-slate-600">
                  Total
                </div>
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="search"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Search customer, request #, phone, design..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-xl shadow-2xs"
              />
            </div>

            {/* Scrollable Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  ["ALL", "All"],
                  ["AWAITING_APPROVAL", `Pending (${awaitingCount})`],
                  ["TODAY", "Today"],
                  ["APPROVED", "Approved"],
                  ["MORE_DETAILS_NEEDED", "More Details"],
                  ["DECLINED", "Declined"],
                ] as const
              ).map(([fId, fLabel]) => (
                <button
                  key={fId}
                  type="button"
                  onClick={() => setOrderFilter(fId)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap border cursor-pointer ${
                    orderFilter === fId
                      ? "bg-[#0F3D2E] text-white border-[#0F3D2E]"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  {fLabel}
                </button>
              ))}
            </div>

            {/* Mobile Order Cards */}
            {!appOrdersData ? (
              <div className="rounded-xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
                Loading customer app orders...
              </div>
            ) : filteredAppRequests.length === 0 ? (
              <div className="rounded-xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
                No customer orders match this filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredAppRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-2xl bg-white border border-slate-200 p-3.5 space-y-3 shadow-2xs"
                  >
                    {/* Header: Req # + Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-extrabold text-sm text-slate-900">
                            {req.requestNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${statusBadgeStyle(
                              req.status
                            )}`}
                          >
                            {formatStatusLabel(req.status)}
                          </span>
                          {req.hasPendingChangeReq && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-900 border border-orange-300">
                              Change Req
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold text-slate-800 mt-1">
                          {req.customer.name}{" "}
                          <span className="text-[11px] font-mono font-normal text-slate-500">
                            ({req.customer.customerCode})
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 mt-0.5">
                          <span>
                            Submitted: {formatKolkataDateDDMMYYYY(req.submittedAt)}
                          </span>
                          {(req.confirmedDeliveryDate ||
                            req.requestedDeliveryDate) && (
                            <span className="font-semibold text-blue-800">
                              Due:{" "}
                              {formatKolkataDateDDMMYYYY(
                                req.confirmedDeliveryDate ||
                                  req.requestedDeliveryDate!
                              )}
                            </span>
                          )}
                        </div>
                      </div>

                      {req.customer.phone && (
                        <a
                          href={`tel:${req.customer.phone}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold shrink-0"
                        >
                          <Phone className="w-3 h-3" />
                          <span>Call</span>
                        </a>
                      )}
                    </div>

                    {req.customerNote && (
                      <div className="rounded-lg bg-amber-50/70 border border-amber-200 px-2.5 py-1.5 text-xs text-amber-950">
                        <strong>Customer Note:</strong> {req.customerNote}
                      </div>
                    )}

                    {req.managerVisibleNote && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700">
                        <strong>Manager Note:</strong> {req.managerVisibleNote}
                      </div>
                    )}

                    {/* Line Items */}
                    <div className="space-y-2.5">
                      {req.items.map((it) => {
                        const photos = getItemPhotoUrls(it);
                        return (
                          <div
                            key={it.id}
                            className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 space-y-2"
                          >
                            <div className="flex gap-2.5">
                              {photos.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setZoomImageUrl(photos[0])}
                                  className="shrink-0 cursor-pointer"
                                >
                                  <img
                                    src={photos[0]}
                                    alt={it.designSnapshot?.name || "Design"}
                                    className="w-16 h-16 rounded-lg object-cover border border-slate-300 bg-white"
                                  />
                                </button>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-slate-900">
                                  {it.designSnapshot?.code
                                    ? `${it.designSnapshot.code} — `
                                    : ""}
                                  {it.designSnapshot?.name || "Custom Design"}
                                </div>
                                <div className="flex flex-wrap gap-1.5 mt-1 text-[11px] font-mono">
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-bold">
                                    Qty: {it.quantity}
                                  </span>
                                  {it.purityLabelSnapshot && (
                                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200">
                                      {it.purityLabelSnapshot}
                                    </span>
                                  )}
                                  {it.targetWeight && (
                                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200">
                                      Wt: {it.targetWeight}g
                                    </span>
                                  )}
                                  {it.size && (
                                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200">
                                      Size: {it.size}
                                    </span>
                                  )}
                                </div>
                                {it.bagLinks.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1.5">
                                    {it.bagLinks.map((bl) => (
                                      <span
                                        key={bl.id}
                                        className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-mono font-bold"
                                      >
                                        Bag #{bl.order.bagNumber} ({bl.order.status})
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            {photos.length > 1 && (
                              <div className="flex gap-1.5 overflow-x-auto pt-0.5">
                                {photos.map((url, pIdx) => (
                                  <button
                                    key={`${it.id}_p_${pIdx}`}
                                    type="button"
                                    onClick={() => setZoomImageUrl(url)}
                                    className="shrink-0 cursor-pointer"
                                  >
                                    <img
                                      src={url}
                                      alt={`Reference ${pIdx + 1}`}
                                      className="w-12 h-12 rounded-md object-cover border border-slate-300 bg-white"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}

                            {(it.requestedChanges || it.textInstructions) && (
                              <div className="text-[11px] text-slate-700 bg-white rounded-lg border border-slate-200 px-2 py-1.5 space-y-0.5">
                                {it.requestedChanges && (
                                  <div>
                                    <strong>Changes:</strong> {it.requestedChanges}
                                  </div>
                                )}
                                {it.textInstructions && (
                                  <div>
                                    <strong>Instructions:</strong>{" "}
                                    {it.textInstructions}
                                  </div>
                                )}
                              </div>
                            )}

                            {it.voiceAttachmentId && (
                              <div className="flex items-center gap-2 bg-white rounded-lg border border-slate-200 px-2 py-1.5">
                                <Volume2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                <audio
                                  controls
                                  preload="none"
                                  src={`/api/app-attachments/${it.voiceAttachmentId}`}
                                  className="w-full h-8"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Read-only Message Thread Toggle */}
                    {req.messages.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMsgsReqId((cur) =>
                              cur === req.id ? null : req.id
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>
                            {expandedMsgsReqId === req.id
                              ? "Hide Messages"
                              : `View Messages (${req.messages.length})`}
                          </span>
                        </button>
                        {expandedMsgsReqId === req.id && (
                          <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto bg-slate-50 rounded-xl p-2 border border-slate-200">
                            {req.messages.map((m) => (
                              <div
                                key={m.id}
                                className="text-[11px] bg-white rounded-lg px-2.5 py-1.5 border border-slate-200"
                              >
                                <div className="flex items-center justify-between text-[10px] text-slate-500 font-semibold">
                                  <span>
                                    {m.senderName} ({m.senderRole})
                                  </span>
                                  <span>
                                    {formatKolkataDateDDMMYYYY(m.createdAt)}
                                  </span>
                                </div>
                                <div className="text-slate-800 mt-0.5">
                                  {m.body}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {/* Photo Lightbox Modal */}
      {zoomImageUrl && (
        <div
          onClick={() => setZoomImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setZoomImageUrl(null)}
            className="fixed top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={zoomImageUrl}
            alt="Zoomed order reference"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-full rounded-xl object-contain bg-white"
          />
        </div>
      )}

      {/* Fixed Bottom Mobile App Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 shadow-lg">
        <div className="max-w-lg mx-auto grid grid-cols-3 h-16">
          <button
            type="button"
            onClick={() => setActiveTab("home")}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold cursor-pointer ${
              activeTab === "home"
                ? "text-[#0F3D2E] bg-emerald-50/70"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold cursor-pointer ${
              activeTab === "orders"
                ? "text-[#0F3D2E] bg-emerald-50/70"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <div className="relative">
              <ShoppingBag className="w-5 h-5" />
              {awaitingCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 px-1.5 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-rose-600 text-white text-[10px] font-mono font-bold">
                  {awaitingCount}
                </span>
              )}
            </div>
            <span>App Orders</span>
          </button>

          <Link
            href="/dashboard"
            className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-50"
          >
            <Monitor className="w-5 h-5" />
            <span>Full ERP</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}
