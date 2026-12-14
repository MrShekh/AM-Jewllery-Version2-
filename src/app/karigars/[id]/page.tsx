"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AppShell, AppShellUser } from "@/components/AppShell";
import { PROCESS_DISPLAY_LABELS, ProcessType } from "@/lib/domain/types";
import { fetchActorCached, getCachedActor } from "@/lib/client-cache";

interface KarigarProfileResponse {
  ok: boolean;
  karigar: {
    id: string;
    karigarCode: string;
    name: string;
    phone: string | null;
    specializationNotes: string | null;
    isActive: boolean;
    capabilities: ProcessType[];
    defaultForProcesses: ProcessType[];
  };
  summary: {
    totalOrders: number;
    activeOrders: number;
    inProgressOrders?: number;
    pendingHandoffOrders?: number;
    totalRawLossWeight: string;
    totalFineLossWeight: string;
    currentCustodyWeight: string;
    inProgressCustodyWeight?: string;
    pendingHandoffCustodyWeight?: string;
    overallCustodyWeight?: string;
    pendingRecoverableFine: string;
    overallPendingRecoverableFine?: string;
    recoveredFineWeight: string;
    writtenOffFineWeight: string;
    makingDeductedFineWeight: string;
    unallocatedAdvanceFine: string;
    totalAdPieces: number;
    totalKlPieces: number;
  };
  karatWiseLoss: Array<{
    purityId: string;
    karatLabel: string;
    displayLabel: string;
    touchPercent: string;
    orderCount: number;
    rawLossWeight: string;
    fineLossWeight: string;
  }>;
  orders: Array<{
    orderProcessId: string;
    orderId: string;
    bagNumber: string;
    orderName: string;
    customerId: string;
    customerName: string;
    purityLabel: string;
    karatLabel: string;
    orderStatus: string;
    processType: ProcessType;
    processStatus: string;
    custodyWeight: string;
    movedCustodyNote?: string | null;
    orderCurrentSheetLabel?: string;
    isCrossSheet?: boolean;
    rawLossWeight: string;
    fineLossWeight: string;
    adPieces: number;
    klPieces: number;
    updatedAt: string;
  }>;
  recovery: {
    eligibleLosses: Array<{
      id: string;
      bagNumber: string;
      orderName: string;
      processType: ProcessType;
      purityDisplay?: string;
      touchPercent?: string;
      businessDate: string;
      rawMetalLossWeight?: string;
      rawLossWeight?: string;
      fineEquivalentLossWeight?: string;
      originalFineLoss?: string;
      recoveredFineWeight?: string;
      recoveredFine?: string;
      writtenOffFineWeight?: string;
      writtenOffFine?: string;
      makingDeductedFineWeight?: string;
      makingAllowedFine?: string;
      remainingPendingFineWeight?: string;
      outstandingFine?: string;
      settlementStatus: string;
    }>;
    receipts: Array<{
      id: string;
      receiptNumber: string;
      businessDate: string;
      receiptMode: string;
      totalPhysicalWeight: string;
      totalFineWeight: string;
      allocatedFineWeight: string;
      unallocatedFineWeight: string;
      status: string;
    }>;
  };
  sheets?: Array<{ id: string; sheetNumber: number; title: string }>;
  error?: string;
}

export default function KarigarProfilePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const karigarId = params?.id;

  const [actor, setActor] = useState<AppShellUser | null>(() => getCachedActor());
  const [profile, setProfile] = useState<KarigarProfileResponse | null>(null);
  const [sheetFilter, setSheetFilter] = useState<string>("ALL");
  const [orderViewTab, setOrderViewTab] = useState<"ACTIVE" | "PENDING" | "COMPLETED">("ACTIVE");
  const [orderSearch, setOrderSearch] = useState<string>("");
  const [showAllRecoveryRows, setShowAllRecoveryRows] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    if (!karigarId) return;
    setLoading(true);
    setError(null);
    try {
      const resolvedActor = await fetchActorCached();
      if (!resolvedActor) {
        router.push(`/login?redirect=/karigars/${karigarId}`);
        return;
      }
      setActor(resolvedActor);

      const res = await fetch(
        `/api/karigars?karigarId=${encodeURIComponent(karigarId)}${
          sheetFilter !== "ALL"
            ? `&sheetId=${encodeURIComponent(sheetFilter)}`
            : ""
        }`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as KarigarProfileResponse;
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to load karigar profile");
      } else {
        setProfile(data);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load karigar profile"
      );
    } finally {
      setLoading(false);
    }
  }, [karigarId, sheetFilter, router]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  if (!actor) {
    return <div className="p-6 text-xs text-slate-600">Loading karigar profile...</div>;
  }

  return (
    <AppShell actor={actor}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Link
                href="/directory?tab=karigars"
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                &larr; Karigars
              </Link>
              <span className="text-slate-300">/</span>
              <h1 className="text-base font-bold text-slate-900">
                {profile?.karigar.name || "Karigar Profile"}
              </h1>
              {profile?.karigar.karigarCode && (
                <span className="px-2 py-0.5 text-[11px] font-mono font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded-xs">
                  {profile.karigar.karigarCode}
                </span>
              )}
              {profile && (
                <span
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded-xs border ${
                    profile.karigar.isActive
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : "bg-slate-100 text-slate-600 border-slate-300"
                  }`}
                >
                  {profile.karigar.isActive ? "Active" : "Inactive"}
                </span>
              )}
            </div>
            {profile && (
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span>Phone: {profile.karigar.phone || "-"}</span>
                <span>•</span>
                <div className="flex flex-wrap items-center gap-1">
                  <span>Capabilities:</span>
                  {profile.karigar.capabilities.map((cap) => {
                    const isDef = profile.karigar.defaultForProcesses.includes(cap);
                    return (
                      <span
                        key={cap}
                        className={`px-1.5 py-0.5 text-[10px] font-medium border rounded-xs ${
                          isDef
                            ? "bg-amber-50 border-amber-300 text-amber-900"
                            : "bg-slate-100 border-slate-300 text-slate-700"
                        }`}
                      >
                        {PROCESS_DISPLAY_LABELS[cap]}
                        {isDef ? " ★" : ""}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {profile && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={sheetFilter}
                onChange={(e) => setSheetFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white font-medium"
              >
                <option value="ALL">All Folders / Sheets</option>
                <option value="ACTIVE">Active Sheet (New Orders)</option>
                {(profile.sheets || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    Folder: {s.title}
                  </option>
                ))}
              </select>
              {profile.summary.overallPendingRecoverableFine &&
                sheetFilter !== "ALL" && (
                  <span className="px-2 py-1 rounded bg-amber-50 border border-amber-200 text-amber-900 font-mono text-[11px]">
                    Overall Due (All Folders): {profile.summary.overallPendingRecoverableFine}g
                  </span>
                )}
              <Link
                href={`/recovery?karigarId=${profile.karigar.id}`}
                className="px-3 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-xs"
              >
                Open Recovery &amp; Settlement
              </Link>
            </div>
          )}
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-300 text-red-800 text-xs rounded-xs">
            {error}
          </div>
        )}

        {loading && !profile ? (
          <div className="p-6 bg-white border border-slate-200 rounded-xs text-xs text-slate-500">
            Loading karigar orders, loss breakdown, and recovery ledger...
          </div>
        ) : profile ? (
          <>
            {/* KPI Summary Cards — Clear Workshop Language */}
            {(() => {
              const fmt3 = (v: string | number | undefined | null) =>
                Number(v || 0).toFixed(3);
              const showStones =
                profile.summary.totalAdPieces > 0 ||
                profile.summary.totalKlPieces > 0 ||
                profile.karigar.capabilities.includes("SETTING");
              const totalSettledFine = fmt3(
                Number(profile.summary.recoveredFineWeight || 0) +
                  Number(profile.summary.writtenOffFineWeight || 0) +
                  Number(profile.summary.makingDeductedFineWeight || 0)
              );
              const inProgressOrdersCount =
                profile.summary.inProgressOrders ?? profile.summary.activeOrders;
              const pendingHandoffCount =
                profile.summary.pendingHandoffOrders ?? 0;
              const inProgressCust = Number(
                profile.summary.inProgressCustodyWeight ??
                  profile.summary.currentCustodyWeight ??
                  0
              );
              const pendingHandoffCust = Number(
                profile.summary.pendingHandoffCustodyWeight ?? 0
              );
              const advFineNum = Number(
                profile.summary.unallocatedAdvanceFine || 0
              );
              return (
                <div className="space-y-2.5">
                  <div
                    className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 ${
                      showStones ? "xl:grid-cols-6" : ""
                    }`}
                  >
                    <div className="bg-white border border-slate-200 rounded-xs p-3">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                        1. Active Orders (Going On)
                      </div>
                      <div className="mt-1 text-xl font-bold font-mono text-slate-900">
                        {inProgressOrdersCount}
                      </div>
                      <div className="text-[11px] text-blue-700 font-medium mt-0.5">
                        Worked in folder: {profile.summary.totalOrders}
                        {pendingHandoffCount > 0
                          ? ` • +${pendingHandoffCount} waiting next stage`
                          : ""}
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xs p-3">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                        2. Gold In Hand ({profile.karigar.name})
                      </div>
                      <div className="mt-1 text-xl font-bold font-mono text-slate-900">
                        {fmt3(inProgressCust)} g
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 space-y-0.5">
                        {pendingHandoffCust > 0 ? (
                          <div>
                            In-Hand: {fmt3(inProgressCust)}g • Waiting Handoff:{" "}
                            {fmt3(pendingHandoffCust)}g (Total:{" "}
                            {fmt3(profile.summary.currentCustodyWeight)}g)
                          </div>
                        ) : (
                          <div>
                            Unreturned active gold with {profile.karigar.name}
                          </div>
                        )}
                        {sheetFilter !== "ALL" && (
                          <div className="text-slate-600 font-medium">
                            All Folders Total:{" "}
                            {fmt3(
                              profile.summary.overallCustodyWeight ??
                                profile.summary.currentCustodyWeight
                            )}{" "}
                            g
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="bg-white border border-rose-200 bg-rose-50/30 rounded-xs p-3">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-rose-800">
                        3. Total Loss ({profile.karigar.name})
                      </div>
                      <div className="mt-1 text-xl font-bold font-mono text-rose-700">
                        {fmt3(profile.summary.totalRawLossWeight)} g{" "}
                        <span className="text-xs font-normal text-slate-500">raw</span>
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono mt-0.5">
                        Pure Fine: <strong>{fmt3(profile.summary.totalFineLossWeight)} g</strong>
                      </div>
                    </div>

                    <div className="bg-white border border-emerald-200 bg-emerald-50/30 rounded-xs p-3">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                        4. Recovered / Adjusted (Fine)
                      </div>
                      <div className="mt-1 text-xl font-bold font-mono text-emerald-700">
                        {totalSettledFine} g
                      </div>
                      <div className="text-[10px] text-slate-600 font-mono mt-0.5">
                        Gold Rec: {fmt3(profile.summary.recoveredFineWeight)}g • Lock-Fitting Credit:{" "}
                        {fmt3(profile.summary.writtenOffFineWeight)}g • Making:{" "}
                        {fmt3(profile.summary.makingDeductedFineWeight)}g
                      </div>
                    </div>

                    <div className="bg-white border border-amber-300 bg-amber-50/40 rounded-xs p-3">
                      <div className="text-[11px] font-bold uppercase tracking-wide text-amber-900">
                        5. Net Fine To Recover
                      </div>
                      <div className="mt-1 text-xl font-bold font-mono text-amber-700">
                        {fmt3(profile.summary.pendingRecoverableFine)} g
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono mt-0.5">
                        Still due from {profile.karigar.name}
                        {advFineNum > 0 ? ` • Adv: ${fmt3(advFineNum)}g` : ""}
                        {sheetFilter !== "ALL" &&
                          profile.summary.overallPendingRecoverableFine &&
                          ` • All Folders Due: ${fmt3(
                            profile.summary.overallPendingRecoverableFine
                          )}g`}
                      </div>
                    </div>

                    {showStones && (
                      <div className="bg-white border border-slate-200 rounded-xs p-3">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                          6. Setting Stones (Pcs)
                        </div>
                        <div className="mt-1 text-base font-bold font-mono text-blue-800">
                          AD: {profile.summary.totalAdPieces}
                        </div>
                        <div className="text-xs font-bold font-mono text-purple-800 mt-0.5">
                          KL: {profile.summary.totalKlPieces}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xs text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>How {profile.karigar.name}&apos;s Balance Works:</strong> Total Fine Loss (
                      <span className="font-mono text-rose-700">
                        {fmt3(profile.summary.totalFineLossWeight)} g
                      </span>
                      ) − Gold Recovered &amp; Lock-Fitting Credit (
                      <span className="font-mono text-emerald-700">
                        {totalSettledFine} g
                      </span>
                      ) ={" "}
                      <strong className="font-mono text-amber-800">
                        {fmt3(profile.summary.pendingRecoverableFine)} g
                      </strong>{" "}
                      still to recover.
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* Karat-Wise Order Loss Breakdown */}
            <div className="bg-white border border-slate-200 rounded-xs p-4 space-y-3">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
                Karat-Wise Order Loss Breakdown
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xs">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                      <th className="p-2 text-left font-semibold">Karat / Purity</th>
                      <th className="p-2 text-right font-semibold">Touch %</th>
                      <th className="p-2 text-right font-semibold">Total Orders</th>
                      <th className="p-2 text-right font-semibold">Raw Metal Loss (g)</th>
                      <th className="p-2 text-right font-semibold">Fine Equivalent Loss (g)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.karatWiseLoss.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-4 text-center text-slate-500">
                          No orders or process loss recorded for this karigar yet.
                        </td>
                      </tr>
                    ) : (
                      profile.karatWiseLoss.map((row) => (
                        <tr
                          key={row.purityId}
                          className="border-b border-slate-100 hover:bg-slate-50"
                        >
                          <td className="p-2 font-semibold text-slate-900">
                            {row.displayLabel}
                          </td>
                          <td className="p-2 text-right font-mono text-slate-700">
                            {row.touchPercent}%
                          </td>
                          <td className="p-2 text-right font-mono font-semibold text-slate-900">
                            {row.orderCount}
                          </td>
                          <td className="p-2 text-right font-mono font-semibold text-rose-700">
                            {row.rawLossWeight} g
                          </td>
                          <td className="p-2 text-right font-mono font-semibold text-amber-800">
                            {row.fineLossWeight} g
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Orders & Process Work History — Defaults to Active / Going On Only */}
            {(() => {
              const selectedSheetLabel =
                sheetFilter === "ALL"
                  ? "All Folders"
                  : sheetFilter === "ACTIVE"
                  ? "Active Sheet"
                  : profile.sheets?.find((s) => s.id === sheetFilter)?.title ||
                    "Selected Folder";
              const activeList = profile.orders.filter(
                (o) => o.processStatus === "IN_PROGRESS"
              );
              const pendingList = profile.orders.filter(
                (o) => o.processStatus === "PENDING"
              );
              const closedList = profile.orders.filter(
                (o) => o.processStatus === "CLOSED"
              );
              const baseList =
                orderViewTab === "ACTIVE"
                  ? activeList
                  : orderViewTab === "PENDING"
                  ? pendingList
                  : closedList;
              const q = orderSearch.trim().replace(/^#/, "").toLowerCase();
              const searchPool = q ? profile.orders : baseList;
              const visibleOrders = q
                ? searchPool.filter(
                    (o) =>
                      o.bagNumber.toLowerCase().includes(q) ||
                      o.orderName.toLowerCase().includes(q) ||
                      o.customerName.toLowerCase().includes(q) ||
                      o.purityLabel.toLowerCase().includes(q) ||
                      PROCESS_DISPLAY_LABELS[o.processType].toLowerCase().includes(q)
                  )
                : baseList;
              const tabAdTotal = visibleOrders.reduce((s, o) => s + o.adPieces, 0);
              const tabKlTotal = visibleOrders.reduce((s, o) => s + o.klPieces, 0);

              return (
                <div className="bg-white border border-slate-200 rounded-xs p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900">
                        Karigar Work &amp; Orders
                      </h2>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setOrderViewTab("ACTIVE")}
                          className={`px-2.5 py-1 rounded-xs font-semibold border cursor-pointer ${
                            orderViewTab === "ACTIVE"
                              ? "bg-blue-700 text-white border-blue-700"
                              : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                          }`}
                        >
                          Active / Going On ({activeList.length})
                        </button>
                        {pendingList.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setOrderViewTab("PENDING")}
                            className={`px-2.5 py-1 rounded-xs font-semibold border cursor-pointer ${
                              orderViewTab === "PENDING"
                                ? "bg-amber-600 text-white border-amber-600"
                                : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                            }`}
                          >
                            Waiting Next Stage ({pendingList.length})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setOrderViewTab("COMPLETED")}
                          className={`px-2.5 py-1 rounded-xs font-semibold border cursor-pointer ${
                            orderViewTab === "COMPLETED"
                              ? "bg-slate-800 text-white border-slate-800"
                              : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                          }`}
                        >
                          Completed History ({closedList.length})
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {q && (
                        <span className="px-2 py-0.5 text-[11px] font-medium bg-blue-50 text-blue-800 border border-blue-200 rounded-xs">
                          Searching all tabs ({visibleOrders.length} match
                          {visibleOrders.length === 1 ? "" : "es"} in{" "}
                          {selectedSheetLabel})
                        </span>
                      )}
                      <input
                        type="text"
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        placeholder="Search Bag #, order, customer..."
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded-xs bg-white min-w-[210px]"
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 rounded-xs">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                          <th className="p-2 text-left font-semibold">Bag #</th>
                          <th className="p-2 text-left font-semibold">Order Name</th>
                          <th className="p-2 text-left font-semibold">Customer</th>
                          <th className="p-2 text-left font-semibold">Karat</th>
                          <th className="p-2 text-left font-semibold">Process</th>
                          <th className="p-2 text-left font-semibold">Status</th>
                          <th className="p-2 text-right font-semibold">Custody (g)</th>
                          <th className="p-2 text-right font-semibold">AD Pcs</th>
                          <th className="p-2 text-right font-semibold">KL Pcs</th>
                          <th className="p-2 text-right font-semibold">Loss (g)</th>
                          <th className="p-2 text-right font-semibold">Fine Loss (g)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleOrders.length === 0 ? (
                          <tr>
                            <td colSpan={11} className="p-4 text-center text-slate-500">
                              {q
                                ? `No orders matching "${orderSearch}" across any tab in ${selectedSheetLabel}.`
                                : orderViewTab === "ACTIVE"
                                ? `No active orders currently running with ${profile.karigar.name}${
                                    sheetFilter !== "ALL" ? " in this folder" : ""
                                  }.`
                                : orderViewTab === "PENDING"
                                ? `No bags waiting for next stage under ${profile.karigar.name}.`
                                : `No completed order processes found for ${profile.karigar.name}.`}
                            </td>
                          </tr>
                        ) : (
                          visibleOrders.map((o) => (
                            <tr
                              key={o.orderProcessId}
                              className="border-b border-slate-100 hover:bg-slate-50"
                            >
                              <td className="p-2 font-mono font-bold text-blue-800">
                                <Link
                                  href={`/production-register?order=${o.orderId}`}
                                  className="hover:underline"
                                >
                                  #{o.bagNumber}
                                </Link>
                              </td>
                              <td className="p-2 font-semibold text-slate-900">
                                {o.orderName}
                              </td>
                              <td className="p-2 text-slate-700">
                                <Link
                                  href={`/customers/${o.customerId}`}
                                  className="text-blue-700 hover:underline"
                                >
                                  {o.customerName}
                                </Link>
                              </td>
                              <td className="p-2 text-slate-700">{o.purityLabel}</td>
                              <td className="p-2 font-medium text-slate-800">
                                {PROCESS_DISPLAY_LABELS[o.processType]}
                              </td>
                              <td className="p-2">
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded-xs ${
                                    o.processStatus === "IN_PROGRESS"
                                      ? "bg-blue-50 text-blue-800 border-blue-200"
                                      : o.processStatus === "PENDING"
                                      ? "bg-amber-50 text-amber-800 border-amber-200"
                                      : "bg-slate-100 text-slate-700 border-slate-300"
                                  }`}
                                >
                                  {o.processStatus === "IN_PROGRESS"
                                    ? "GOING ON"
                                    : o.processStatus === "PENDING"
                                    ? "WAITING NEXT STAGE"
                                    : "COMPLETED"}
                                </span>
                                {o.isCrossSheet && (
                                  <div className="text-[10px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xs px-1.5 py-0.5 mt-1 inline-block">
                                    {Number(o.rawLossWeight || 0) > 0
                                      ? `Loss in ${selectedSheetLabel} • ${
                                          o.processStatus === "CLOSED"
                                            ? "In"
                                            : "Active in"
                                        } ${o.orderCurrentSheetLabel || "another sheet"}`
                                      : `Currently in ${
                                          o.orderCurrentSheetLabel || "another sheet"
                                        }`}
                                  </div>
                                )}
                              </td>
                              <td className="p-2 text-right font-mono text-slate-700">
                                <div>{o.custodyWeight}</div>
                                {o.movedCustodyNote && (
                                  <div className="text-[10px] font-sans text-blue-700 bg-blue-50 border border-blue-200 rounded-xs px-1 py-0 mt-0.5 inline-block">
                                    {o.movedCustodyNote}
                                  </div>
                                )}
                              </td>
                              <td className="p-2 text-right font-mono text-blue-800">
                                {o.adPieces > 0 ? o.adPieces : "—"}
                              </td>
                              <td className="p-2 text-right font-mono text-purple-800">
                                {o.klPieces > 0 ? o.klPieces : "—"}
                              </td>
                              <td className="p-2 text-right font-mono text-rose-700">
                                {o.rawLossWeight}
                              </td>
                              <td className="p-2 text-right font-mono font-semibold text-amber-800">
                                {o.fineLossWeight}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {visibleOrders.length > 0 && (
                        <tfoot>
                          <tr className="bg-slate-100 border-t border-slate-300 font-bold text-xs">
                            <td colSpan={7} className="p-2 text-right text-slate-700">
                              Shown Setting Pieces:
                            </td>
                            <td className="p-2 text-right font-mono text-blue-800">
                              {tabAdTotal}
                            </td>
                            <td className="p-2 text-right font-mono text-purple-800">
                              {tabKlTotal}
                            </td>
                            <td colSpan={2} />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* Recovery & Loss Settlement Ledger */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xs p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h2 className="text-sm font-bold text-slate-900">
                    Loss Recovery Status ({profile.recovery.eligibleLosses.length})
                  </h2>
                  <Link
                    href={`/recovery?karigarId=${profile.karigar.id}`}
                    className="text-xs font-semibold text-amber-700 hover:underline"
                  >
                    Settle Loss &rarr;
                  </Link>
                </div>
                <div className="overflow-x-auto border border-slate-200 rounded-xs">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                        <th className="p-2 text-left font-semibold">Bag / Process</th>
                        <th className="p-2 text-right font-semibold">Fine Loss</th>
                        <th className="p-2 text-right font-semibold">Recovered</th>
                        <th className="p-2 text-right font-semibold">Pending</th>
                        <th className="p-2 text-left font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {profile.recovery.eligibleLosses.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-4 text-center text-slate-500">
                            No eligible loss records yet.
                          </td>
                        </tr>
                      ) : (
                        (showAllRecoveryRows
                          ? profile.recovery.eligibleLosses
                          : profile.recovery.eligibleLosses.slice(0, 50)
                        ).map((l) => {
                          const fineLoss =
                            l.originalFineLoss ?? l.fineEquivalentLossWeight ?? "0";
                          const recFine =
                            l.recoveredFine ?? l.recoveredFineWeight ?? "0";
                          const woFine = Number(
                            l.writtenOffFine ?? l.writtenOffFineWeight ?? 0
                          );
                          const settledTotal = Number(recFine) + woFine;
                          const pendingFine =
                            l.outstandingFine ?? l.remainingPendingFineWeight ?? "0";
                          const touchLabel =
                            l.purityDisplay ||
                            (l.touchPercent ? `${l.touchPercent}%` : "-");
                          return (
                            <tr
                              key={l.id}
                              className="border-b border-slate-100 hover:bg-slate-50"
                            >
                              <td className="p-2">
                                <div className="font-mono font-bold text-slate-900">
                                  #{l.bagNumber} • {l.orderName}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {PROCESS_DISPLAY_LABELS[l.processType]} ({touchLabel})
                                </div>
                              </td>
                              <td className="p-2 text-right font-mono">
                                {Number(fineLoss).toFixed(3)} g
                              </td>
                              <td className="p-2 text-right font-mono text-emerald-700">
                                {settledTotal.toFixed(3)} g
                                {woFine > 0 ? (
                                  <div className="text-[9px] text-slate-500">
                                    (Credit: {woFine.toFixed(3)}g)
                                  </div>
                                ) : null}
                              </td>
                              <td className="p-2 text-right font-mono font-semibold text-amber-800">
                                {Number(pendingFine).toFixed(3)} g
                              </td>
                              <td className="p-2">
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-slate-100 border border-slate-300 rounded-xs">
                                  {l.settlementStatus}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {profile.recovery.eligibleLosses.length > 50 && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAllRecoveryRows((v) => !v)}
                      className="px-3 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xs cursor-pointer"
                    >
                      {showAllRecoveryRows
                        ? "Show first 50 rows"
                        : `Show all ${profile.recovery.eligibleLosses.length} rows`}
                    </button>
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xs p-4 space-y-3">
                <h2 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-2">
                  Recovery Receipts ({profile.recovery.receipts.length})
                </h2>
                <div className="overflow-x-auto border border-slate-200 rounded-xs">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                        <th className="p-2 text-left font-semibold">Receipt #</th>
                        <th className="p-2 text-left font-semibold">Date</th>
                        <th className="p-2 text-right font-semibold">Physical (g)</th>
                        <th className="p-2 text-right font-semibold">Fine (g)</th>
                        <th className="p-2 text-right font-semibold">Unallocated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {profile.recovery.receipts.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-4 text-center text-slate-500">
                            No recovery receipts recorded yet.
                          </td>
                        </tr>
                      ) : (
                        profile.recovery.receipts.map((r) => (
                          <tr
                            key={r.id}
                            className="border-b border-slate-100 hover:bg-slate-50"
                          >
                            <td className="p-2 font-mono font-semibold text-slate-900">
                              {r.receiptNumber}
                            </td>
                            <td className="p-2 text-slate-600">{r.businessDate}</td>
                            <td className="p-2 text-right font-mono">
                              {r.totalPhysicalWeight} g
                            </td>
                            <td className="p-2 text-right font-mono text-emerald-700 font-semibold">
                              {r.totalFineWeight} g
                            </td>
                            <td className="p-2 text-right font-mono text-amber-700">
                              {r.unallocatedFineWeight} g
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
