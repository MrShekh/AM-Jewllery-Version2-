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
    totalAdWeightGrams?: string;
    totalKlPieces: number;
    totalKlWeightGrams?: string;
  };
  karatWiseLoss: Array<{
    purityId: string;
    karatLabel: string;
    displayLabel: string;
    touchPercent: string;
    orderCount: number;
    rawLossWeight: string;
    fineLossWeight: string;
    adPieces?: number;
    adWeightGrams?: string;
    klPieces?: number;
    klWeightGrams?: string;
  }>;
  orders: Array<{
    orderProcessId: string;
    orderId: string;
    bagNumber: string;
    orderName: string;
    photoUrl?: string | null;
    customerId: string;
    customerName: string;
    purityId?: string;
    purityLabel: string;
    karatLabel: string;
    orderStatus: string;
    processType: ProcessType;
    processStatus: string;
    inWeight?: string;
    outWeight?: string;
    extraReturnedWeight?: string;
    custodyWeight: string;
    movedCustodyNote?: string | null;
    orderCurrentSheetLabel?: string;
    isCrossSheet?: boolean;
    rawLossWeight: string;
    fineLossWeight: string;
    adPieces: number;
    adWeightGrams?: string;
    klPieces: number;
    klWeightGrams?: string;
    visitDetails?: Array<{
      visitNumber: number;
      grossIn: string;
      grossOut: string;
      extraReturn: string;
      rawLoss: string;
      fineLoss: string;
    }>;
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
  const [karatFilter, setKaratFilter] = useState<string>("ALL");
  const [stoneFilter, setStoneFilter] = useState<
    "ALL" | "HAS_AD" | "HAS_KL" | "HAS_ANY_STONE" | "NO_STONE"
  >("ALL");
  const [processFilter, setProcessFilter] = useState<string>("ALL");
  const [orderViewTab, setOrderViewTab] = useState<"ACTIVE" | "PENDING" | "COMPLETED">("ACTIVE");
  const [orderSearch, setOrderSearch] = useState<string>("");
  const [showAllRecoveryRows, setShowAllRecoveryRows] = useState<boolean>(false);
  const [printModalOpen, setPrintModalOpen] = useState<boolean>(false);
  const [printScope, setPrintScope] = useState<
    "ALL_IN_SHEET" | "COMPLETED_ONLY" | "ACTIVE_ONLY"
  >("ALL_IN_SHEET");
  const [printKaratFilter, setPrintKaratFilter] = useState<string>("ALL");
  const [printStoneFilter, setPrintStoneFilter] = useState<
    "ALL" | "HAS_AD" | "HAS_KL" | "HAS_ANY_STONE" | "NO_STONE"
  >("ALL");
  const [printWithPhotos, setPrintWithPhotos] = useState<boolean>(true);
  const [printSortBy, setPrintSortBy] = useState<
    "BAG_ASC" | "LOSS_DESC" | "LATEST"
  >("BAG_ASC");
  const [printingSheet, setPrintingSheet] = useState<boolean>(false);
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

  const handlePrintKarigarSheet = async () => {
    if (!profile || printingSheet) return;
    setPrintingSheet(true);
    try {
      const esc = (v: unknown) =>
        String(v ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      const fmt3 = (v: unknown) => Number(v || 0).toFixed(3);

      const sheetTitle =
        sheetFilter === "ALL"
          ? "All Folders / Sheets"
          : sheetFilter === "ACTIVE"
          ? "Active Sheet (New Orders)"
          : profile.sheets?.find((s) => s.id === sheetFilter)?.title ||
            "Selected Folder";

      const filteredOrders = profile.orders.filter((o) => {
        if (printScope === "COMPLETED_ONLY" && o.processStatus !== "CLOSED") {
          return false;
        }
        if (printScope === "ACTIVE_ONLY" && o.processStatus === "CLOSED") {
          return false;
        }
        if (printKaratFilter !== "ALL") {
          const matchesId = o.purityId ? o.purityId === printKaratFilter : false;
          const matchesLabel = o.purityLabel === printKaratFilter;
          if (!matchesId && !matchesLabel) return false;
        }
        const hasAd = (o.adPieces || 0) > 0 || Number(o.adWeightGrams || 0) > 0;
        const hasKl = (o.klPieces || 0) > 0 || Number(o.klWeightGrams || 0) > 0;
        if (printStoneFilter === "HAS_AD" && !hasAd) return false;
        if (printStoneFilter === "HAS_KL" && !hasKl) return false;
        if (printStoneFilter === "HAS_ANY_STONE" && !hasAd && !hasKl) return false;
        if (printStoneFilter === "NO_STONE" && (hasAd || hasKl)) return false;
        return true;
      });

      const sortedOrders = [...filteredOrders].sort((a, b) => {
        if (printSortBy === "LOSS_DESC") {
          return Number(b.rawLossWeight || 0) - Number(a.rawLossWeight || 0);
        }
        if (printSortBy === "LATEST") {
          return (
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          );
        }
        const na = Number.parseInt(a.bagNumber, 10);
        const nb = Number.parseInt(b.bagNumber, 10);
        if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) {
          return na - nb;
        }
        return a.bagNumber.localeCompare(b.bagNumber);
      });

      const hasStones =
        profile.karigar.capabilities.includes("SETTING") ||
        sortedOrders.some(
          (o) =>
            o.adPieces > 0 ||
            Number(o.adWeightGrams || 0) > 0 ||
            o.klPieces > 0 ||
            Number(o.klWeightGrams || 0) > 0
        );

      let sumIn = 0;
      let sumOut = 0;
      let sumExtraRet = 0;
      let sumAdPcs = 0;
      let sumAdWt = 0;
      let sumKlPcs = 0;
      let sumKlWt = 0;
      let sumRawLoss = 0;
      let sumFineLoss = 0;

      const orderRowsHtml = sortedOrders
        .map((o, idx) => {
          const inWt = Number(o.inWeight || 0);
          const outWt = Number(o.outWeight || 0);
          const exRet = Number(o.extraReturnedWeight || 0);
          const adWt = Number(o.adWeightGrams || 0);
          const klWt = Number(o.klWeightGrams || 0);
          const rawL = Number(o.rawLossWeight || 0);
          const fineL = Number(o.fineLossWeight || 0);

          sumIn += inWt;
          sumOut += outWt;
          sumExtraRet += exRet;
          sumAdPcs += o.adPieces || 0;
          sumAdWt += adWt;
          sumKlPcs += o.klPieces || 0;
          sumKlWt += klWt;
          sumRawLoss += rawL;
          sumFineLoss += fineL;

          const statusTag =
            o.orderStatus === "CANCELLED"
              ? " <span style=\"color:#9a3412;font-size:9px;\">(Cancelled/Melted)</span>"
              : o.processStatus === "IN_PROGRESS"
              ? " <span style=\"color:#1d4ed8;font-size:9px;\">(Running)</span>"
              : o.processStatus === "PENDING"
              ? " <span style=\"color:#b45309;font-size:9px;\">(Pending)</span>"
              : "";

          const multiVisitNote =
            o.visitDetails && o.visitDetails.length > 1
              ? `<div style="font-size:8.5px;color:#475569;margin-top:2px;">${o.visitDetails
                  .map(
                    (vd) =>
                      `v${vd.visitNumber}: ${vd.grossIn}→${vd.grossOut} (L:${vd.rawLoss})`
                  )
                  .join(" • ")}</div>`
              : "";

          const photoCell = printWithPhotos
            ? `<td style="text-align:center;width:44px;padding:3px;">${
                o.photoUrl
                  ? `<img src="${esc(
                      o.photoUrl
                    )}" alt="" style="width:36px;height:36px;object-fit:cover;border:1px solid #cbd5e1;border-radius:2px;display:block;margin:0 auto;" />`
                  : `<span style="color:#94a3b8;font-size:9px;">—</span>`
              }</td>`
            : "";

          const adCell = hasStones
            ? `<td style="text-align:right;font-family:monospace;">${
                o.adPieces > 0 || adWt > 0
                  ? `${adWt.toFixed(3)}g<div style="font-size:9px;color:#1e40af;">${o.adPieces} pcs</div>`
                  : "—"
              }</td>`
            : "";

          const klCell = hasStones
            ? `<td style="text-align:right;font-family:monospace;">${
                o.klPieces > 0 || klWt > 0
                  ? `${klWt.toFixed(3)}g<div style="font-size:9px;color:#6b21a8;">${o.klPieces} pcs</div>`
                  : "—"
              }</td>`
            : "";

          return `<tr>
            <td style="text-align:center;color:#64748b;">${idx + 1}</td>
            <td style="font-family:monospace;font-weight:700;">#${esc(o.bagNumber)}</td>
            ${photoCell}
            <td>
              <div style="font-weight:600;color:#0f172a;">${esc(o.orderName)}${statusTag}</div>
              <div style="font-size:9px;color:#475569;">${esc(o.customerName)}</div>
              ${multiVisitNote}
            </td>
            <td>${esc(o.purityLabel)}</td>
            <td>${esc(PROCESS_DISPLAY_LABELS[o.processType] || o.processType)}</td>
            <td style="text-align:right;font-family:monospace;">${inWt.toFixed(3)}</td>
            <td style="text-align:right;font-family:monospace;">
              ${outWt > 0 ? outWt.toFixed(3) : "—"}
              ${
                exRet > 0
                  ? `<div style="font-size:8.5px;color:#047857;">+${exRet.toFixed(
                      3
                    )}g ex</div>`
                  : ""
              }
            </td>
            ${adCell}
            ${klCell}
            <td style="text-align:right;font-family:monospace;font-weight:700;color:#be123c;">${rawL.toFixed(
              3
            )}</td>
            <td style="text-align:right;font-family:monospace;font-weight:700;color:#92400e;">${fineL.toFixed(
              3
            )}</td>
          </tr>`;
        })
        .join("");

      // Build Karat-Wise Summary dynamically from filteredOrders so printed Karat-Wise table
      // matches the selected Karat / Stone / Scope filters 100% (including AD & KL weights + pieces!)
      const touchByPurity = new Map<string, string>();
      for (const k of profile.karatWiseLoss) {
        touchByPurity.set(k.purityId, k.touchPercent);
        touchByPurity.set(k.displayLabel, k.touchPercent);
      }
      const printKaratMap = new Map<
        string,
        {
          label: string;
          touch: string;
          orderIds: Set<string>;
          adPcs: number;
          adWt: number;
          klPcs: number;
          klWt: number;
          rawLoss: number;
          fineLoss: number;
        }
      >();
      for (const o of sortedOrders) {
        const key = o.purityId || o.purityLabel;
        if (!printKaratMap.has(key)) {
          printKaratMap.set(key, {
            label: o.purityLabel,
            touch: touchByPurity.get(key) || touchByPurity.get(o.purityLabel) || "—",
            orderIds: new Set<string>(),
            adPcs: 0,
            adWt: 0,
            klPcs: 0,
            klWt: 0,
            rawLoss: 0,
            fineLoss: 0,
          });
        }
        const entry = printKaratMap.get(key)!;
        entry.orderIds.add(o.orderId);
        entry.adPcs += o.adPieces || 0;
        entry.adWt += Number(o.adWeightGrams || 0);
        entry.klPcs += o.klPieces || 0;
        entry.klWt += Number(o.klWeightGrams || 0);
        entry.rawLoss += Number(o.rawLossWeight || 0);
        entry.fineLoss += Number(o.fineLossWeight || 0);
      }
      const printKaratRows = Array.from(printKaratMap.values());
      const karatRowsHtml = printKaratRows
        .map(
          (k) => `<tr>
            <td style="font-weight:600;">${esc(k.label)}</td>
            <td style="text-align:right;font-family:monospace;">${esc(k.touch)}${k.touch !== "—" ? "%" : ""}</td>
            <td style="text-align:right;font-family:monospace;">${k.orderIds.size}</td>
            ${
              hasStones
                ? `<td style="text-align:right;font-family:monospace;color:#1e40af;">${
                    k.adPcs > 0 || k.adWt > 0
                      ? `${k.adWt.toFixed(3)}g <span style="font-size:9px;">(${k.adPcs} pcs)</span>`
                      : "—"
                  }</td>
                  <td style="text-align:right;font-family:monospace;color:#6b21a8;">${
                    k.klPcs > 0 || k.klWt > 0
                      ? `${k.klWt.toFixed(3)}g <span style="font-size:9px;">(${k.klPcs} pcs)</span>`
                      : "—"
                  }</td>`
                : ""
            }
            <td style="text-align:right;font-family:monospace;color:#be123c;font-weight:600;">${k.rawLoss.toFixed(3)} g</td>
            <td style="text-align:right;font-family:monospace;color:#92400e;font-weight:700;">${k.fineLoss.toFixed(3)} g</td>
          </tr>`
        )
        .join("");

      const printKaratLabel =
        printKaratFilter === "ALL"
          ? "All Karats"
          : profile.karatWiseLoss.find((k) => k.purityId === printKaratFilter)
              ?.displayLabel || printKaratFilter;
      const printStoneLabel =
        printStoneFilter === "HAS_AD"
          ? "AD Stones Only"
          : printStoneFilter === "HAS_KL"
          ? "KL Stones Only"
          : printStoneFilter === "HAS_ANY_STONE"
          ? "AD or KL Stones"
          : printStoneFilter === "NO_STONE"
          ? "No Stones"
          : "All";

      const totalSettledFine = (
        Number(profile.summary.recoveredFineWeight || 0) +
        Number(profile.summary.writtenOffFineWeight || 0) +
        Number(profile.summary.makingDeductedFineWeight || 0)
      ).toFixed(3);

      const printedAtIst = new Date().toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });

      const scopeLabel =
        printScope === "COMPLETED_ONLY"
          ? "Completed Work Only"
          : printScope === "ACTIVE_ONLY"
          ? "Active / Pending Only"
          : "All Orders in Selected Sheet";

      const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Karigar Verification — ${esc(profile.karigar.name)} (${esc(sheetTitle)})</title>
  <style>
    @page { size: A4 ${printWithPhotos || hasStones ? "landscape" : "portrait"}; margin: 9mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 0; font-size: 10.5px; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
    .kpis { display: grid; grid-template-columns: repeat(${hasStones ? 6 : 5}, 1fr); gap: 6px; margin-bottom: 10px; }
    .kpi { border: 1px solid #cbd5e1; padding: 6px 8px; border-radius: 3px; background: #f8fafc; }
    .kpi-label { font-size: 8.5px; text-transform: uppercase; font-weight: 700; color: #475569; }
    .kpi-val { font-size: 13px; font-weight: 700; font-family: monospace; margin-top: 2px; }
    .kpi-sub { font-size: 8.5px; color: #64748b; margin-top: 2px; }
    h3 { font-size: 11px; text-transform: uppercase; margin: 10px 0 4px; color: #1e293b; letter-spacing: 0.03em; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; vertical-align: middle; }
    th { background: #f1f5f9; font-size: 9.5px; text-transform: uppercase; color: #334155; }
    tr { page-break-inside: avoid; }
    tfoot td { background: #f1f5f9; font-weight: 700; border-top: 2px solid #64748b; }
    .signs { display: flex; justify-content: space-between; margin-top: 22px; padding-top: 8px; page-break-inside: avoid; }
    .sign-box { width: 220px; text-align: center; border-top: 1px solid #334155; padding-top: 4px; font-size: 10px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <div style="font-size:15px;font-weight:700;">AM Jewellery — Karigar Work &amp; Loss Verification Sheet</div>
      <div style="margin-top:3px;font-size:11.5px;">
        <strong>Karigar:</strong> ${esc(profile.karigar.name)} (${esc(profile.karigar.karigarCode)})
        ${profile.karigar.phone ? ` &nbsp;•&nbsp; <strong>Phone:</strong> ${esc(profile.karigar.phone)}` : ""}
        &nbsp;•&nbsp; <strong>Folder:</strong> ${esc(sheetTitle)}
      </div>
    </div>
    <div style="text-align:right;font-size:9.5px;color:#475569;">
      <div><strong>Filter:</strong> ${esc(scopeLabel)} • ${esc(printKaratLabel)}${hasStones && printStoneFilter !== "ALL" ? ` • ${esc(printStoneLabel)}` : ""} (${sortedOrders.length} rows)</div>
      <div><strong>Printed:</strong> ${esc(printedAtIst)}</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">Orders in Sheet</div>
      <div class="kpi-val">${profile.summary.totalOrders}</div>
      <div class="kpi-sub">Printed rows: ${sortedOrders.length}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Total Loss (Raw)</div>
      <div class="kpi-val" style="color:#be123c;">${fmt3(profile.summary.totalRawLossWeight)} g</div>
      <div class="kpi-sub">All processes in sheet</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Total Loss (Pure Fine)</div>
      <div class="kpi-val" style="color:#92400e;">${fmt3(profile.summary.totalFineLossWeight)} g</div>
      <div class="kpi-sub">Gold Rec: ${fmt3(profile.summary.recoveredFineWeight)} g</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Credit / Lock-Fitting</div>
      <div class="kpi-val" style="color:#047857;">${totalSettledFine} g</div>
      <div class="kpi-sub">LF Credit: ${fmt3(profile.summary.writtenOffFineWeight)} g</div>
    </div>
    <div class="kpi" style="background:#fffbeb;border-color:#f59e0b;">
      <div class="kpi-label" style="color:#92400e;">Net Fine To Recover</div>
      <div class="kpi-val" style="color:#b45309;">${fmt3(profile.summary.pendingRecoverableFine)} g</div>
      <div class="kpi-sub">${sheetFilter !== "ALL" && profile.summary.overallPendingRecoverableFine ? `All Folders Due: ${fmt3(profile.summary.overallPendingRecoverableFine)} g` : "Payable fine balance"}</div>
    </div>
    ${
      hasStones
        ? `<div class="kpi">
            <div class="kpi-label">Setting Stones (AD / KL)</div>
            <div class="kpi-val" style="font-size:11px;color:#1e40af;">AD: ${sumAdWt.toFixed(3)}g (${sumAdPcs} pcs)</div>
            <div class="kpi-sub" style="color:#6b21a8;font-weight:700;">KL: ${sumKlWt.toFixed(3)}g (${sumKlPcs} pcs)</div>
          </div>`
        : ""
    }
  </div>

  <h3>Karat-Wise Order Loss${hasStones ? " &amp; Setting Stones (AD / KL)" : ""} Summary (${esc(sheetTitle)}${printKaratFilter !== "ALL" ? ` • ${esc(printKaratLabel)}` : ""})</h3>
  <table>
    <thead>
      <tr>
        <th style="text-align:left;">Karat / Purity</th>
        <th style="text-align:right;">Touch %</th>
        <th style="text-align:right;">Total Orders</th>
        ${
          hasStones
            ? `<th style="text-align:right;">AD (Wt / Pcs)</th><th style="text-align:right;">KL (Wt / Pcs)</th>`
            : ""
        }
        <th style="text-align:right;">Raw Metal Loss (g)</th>
        <th style="text-align:right;">Fine Equivalent Loss (g)</th>
      </tr>
    </thead>
    <tbody>
      ${
        karatRowsHtml ||
        `<tr><td colspan="${hasStones ? 7 : 5}" style="text-align:center;color:#64748b;">No orders matching selected filters in this folder.</td></tr>`
      }
    </tbody>
    <tfoot>
      <tr>
        <td colspan="2" style="text-align:right;">TOTAL:</td>
        <td style="text-align:right;font-family:monospace;">${new Set(sortedOrders.map((o) => o.orderId)).size}</td>
        ${
          hasStones
            ? `<td style="text-align:right;font-family:monospace;color:#1e40af;">${sumAdWt.toFixed(3)}g (${sumAdPcs} pcs)</td>
               <td style="text-align:right;font-family:monospace;color:#6b21a8;">${sumKlWt.toFixed(3)}g (${sumKlPcs} pcs)</td>`
            : ""
        }
        <td style="text-align:right;font-family:monospace;color:#be123c;">${sumRawLoss.toFixed(3)} g</td>
        <td style="text-align:right;font-family:monospace;color:#92400e;">${sumFineLoss.toFixed(3)} g</td>
      </tr>
    </tfoot>
  </table>

  <h3>Order-Wise Work &amp; Loss Breakdown (${sortedOrders.length} Entries)</h3>
  <table>
    <thead>
      <tr>
        <th style="width:28px;">Sr</th>
        <th style="text-align:left;width:54px;">Bag #</th>
        ${printWithPhotos ? `<th style="width:44px;">Photo</th>` : ""}
        <th style="text-align:left;">Order &amp; Customer</th>
        <th style="text-align:left;width:68px;">Karat</th>
        <th style="text-align:left;width:76px;">Process</th>
        <th style="text-align:right;width:62px;">IN (g)</th>
        <th style="text-align:right;width:64px;">OUT (g)</th>
        ${
          hasStones
            ? `<th style="text-align:right;width:68px;">AD (Wt/Pcs)</th><th style="text-align:right;width:68px;">KL (Wt/Pcs)</th>`
            : ""
        }
        <th style="text-align:right;width:64px;">Loss (g)</th>
        <th style="text-align:right;width:68px;">Fine Loss</th>
      </tr>
    </thead>
    <tbody>
      ${
        orderRowsHtml ||
        `<tr><td colspan="${(printWithPhotos ? 10 : 9) + (hasStones ? 2 : 0)}" style="text-align:center;color:#64748b;padding:12px;">No order entries for this selection.</td></tr>`
      }
    </tbody>
    ${
      sortedOrders.length > 0
        ? `<tfoot>
            <tr>
              <td colspan="${printWithPhotos ? 6 : 5}" style="text-align:right;">TOTAL (${sortedOrders.length} rows):</td>
              <td style="text-align:right;font-family:monospace;">${sumIn.toFixed(3)} g</td>
              <td style="text-align:right;font-family:monospace;">${sumOut.toFixed(3)} g${
                sumExtraRet > 0
                  ? `<div style="font-size:8.5px;color:#047857;">+${sumExtraRet.toFixed(
                      3
                    )}g ex</div>`
                  : ""
              }</td>
              ${
                hasStones
                  ? `<td style="text-align:right;font-family:monospace;color:#1e40af;">${sumAdWt.toFixed(
                      3
                    )}g<div style="font-size:9px;">${sumAdPcs} pcs</div></td><td style="text-align:right;font-family:monospace;color:#6b21a8;">${sumKlWt.toFixed(
                      3
                    )}g<div style="font-size:9px;">${sumKlPcs} pcs</div></td>`
                  : ""
              }
              <td style="text-align:right;font-family:monospace;color:#be123c;">${sumRawLoss.toFixed(
                3
              )} g</td>
              <td style="text-align:right;font-family:monospace;color:#92400e;">${sumFineLoss.toFixed(
                3
              )} g</td>
            </tr>
          </tfoot>`
        : ""
    }
  </table>

  <div class="signs">
    <div class="sign-box">Karigar Verified &amp; Signed (${esc(profile.karigar.name)})</div>
    <div class="sign-box">Manager / Owner Signature</div>
  </div>
</body>
</html>`;

      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      document.body.appendChild(iframe);

      const doc = iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        iframe.remove();
        setPrintingSheet(false);
        return;
      }

      doc.open();
      doc.write(html);
      doc.close();

      await new Promise<void>((resolve) => {
        const imgs = Array.from(doc.querySelectorAll("img"));
        if (imgs.length === 0) {
          setTimeout(resolve, 120);
          return;
        }
        let pending = imgs.length;
        const timeout = setTimeout(resolve, 2500);
        const doneOne = () => {
          pending -= 1;
          if (pending <= 0) {
            clearTimeout(timeout);
            setTimeout(resolve, 100);
          }
        };
        for (const img of imgs) {
          if (img.complete) {
            doneOne();
          } else {
            img.addEventListener("load", doneOne, { once: true });
            img.addEventListener("error", doneOne, { once: true });
          }
        }
      });

      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => {
        iframe.remove();
      }, 2000);
      setPrintModalOpen(false);
    } finally {
      setPrintingSheet(false);
    }
  };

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
              <button
                type="button"
                onClick={() => {
                  setPrintKaratFilter(karatFilter);
                  setPrintStoneFilter(stoneFilter);
                  setPrintModalOpen(true);
                }}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-xs cursor-pointer"
              >
                Print Verification Sheet
              </button>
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
                          6. Setting Stones (AD / KL)
                        </div>
                        <div className="mt-1 text-sm font-bold font-mono text-blue-800">
                          AD: {profile.summary.totalAdPieces} pcs
                          {Number(profile.summary.totalAdWeightGrams || 0) > 0 && (
                            <span className="text-[11px] font-normal text-slate-600">
                              {" "}
                              ({fmt3(profile.summary.totalAdWeightGrams)}g)
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold font-mono text-purple-800 mt-0.5">
                          KL: {profile.summary.totalKlPieces} pcs
                          {Number(profile.summary.totalKlWeightGrams || 0) > 0 && (
                            <span className="text-[11px] font-normal text-slate-600">
                              {" "}
                              ({fmt3(profile.summary.totalKlWeightGrams)}g)
                            </span>
                          )}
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

            {/* Karat-Wise Order Loss & Setting Stone Breakdown */}
            {(() => {
              const showKaratStones =
                profile.karigar.capabilities.includes("SETTING") ||
                profile.summary.totalAdPieces > 0 ||
                profile.summary.totalKlPieces > 0 ||
                Number(profile.summary.totalAdWeightGrams || 0) > 0 ||
                Number(profile.summary.totalKlWeightGrams || 0) > 0;
              const sumOrders = profile.karatWiseLoss.reduce((s, r) => s + r.orderCount, 0);
              const sumAdPcs = profile.karatWiseLoss.reduce((s, r) => s + (r.adPieces || 0), 0);
              const sumAdWt = profile.karatWiseLoss.reduce((s, r) => s + Number(r.adWeightGrams || 0), 0);
              const sumKlPcs = profile.karatWiseLoss.reduce((s, r) => s + (r.klPieces || 0), 0);
              const sumKlWt = profile.karatWiseLoss.reduce((s, r) => s + Number(r.klWeightGrams || 0), 0);
              const sumRaw = profile.karatWiseLoss.reduce((s, r) => s + Number(r.rawLossWeight || 0), 0);
              const sumFine = profile.karatWiseLoss.reduce((s, r) => s + Number(r.fineLossWeight || 0), 0);
              return (
                <div className="bg-white border border-slate-200 rounded-xs p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      Karat-Wise Order Loss{showKaratStones ? " & Setting Stones (AD / KL)" : ""} Breakdown
                    </h2>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span>Click any karat row to filter orders below</span>
                      {karatFilter !== "ALL" && (
                        <button
                          type="button"
                          onClick={() => setKaratFilter("ALL")}
                          className="px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded-xs hover:bg-blue-100 cursor-pointer"
                        >
                          Clear Karat Filter
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 rounded-xs">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                          <th className="p-2 text-left font-semibold">Karat / Purity</th>
                          <th className="p-2 text-right font-semibold">Touch %</th>
                          <th className="p-2 text-right font-semibold">Total Orders</th>
                          {showKaratStones && (
                            <>
                              <th className="p-2 text-right font-semibold text-blue-900">AD (Wt / Pcs)</th>
                              <th className="p-2 text-right font-semibold text-purple-900">KL (Wt / Pcs)</th>
                            </>
                          )}
                          <th className="p-2 text-right font-semibold">Raw Metal Loss (g)</th>
                          <th className="p-2 text-right font-semibold">Fine Equivalent Loss (g)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {profile.karatWiseLoss.length === 0 ? (
                          <tr>
                            <td colSpan={showKaratStones ? 7 : 5} className="p-4 text-center text-slate-500">
                              No orders or process loss recorded for this karigar yet.
                            </td>
                          </tr>
                        ) : (
                          profile.karatWiseLoss.map((row) => {
                            const isSelected = karatFilter === row.purityId;
                            const rowAdPcs = row.adPieces || 0;
                            const rowAdWt = Number(row.adWeightGrams || 0);
                            const rowKlPcs = row.klPieces || 0;
                            const rowKlWt = Number(row.klWeightGrams || 0);
                            return (
                              <tr
                                key={row.purityId}
                                onClick={() =>
                                  setKaratFilter((prev) =>
                                    prev === row.purityId ? "ALL" : row.purityId
                                  )
                                }
                                className={`border-b border-slate-100 cursor-pointer transition-colors ${
                                  isSelected
                                    ? "bg-blue-50 hover:bg-blue-100/70"
                                    : "hover:bg-slate-50"
                                }`}
                                title="Click to filter Karigar Work & Orders table to this karat"
                              >
                                <td className="p-2 font-semibold text-slate-900">
                                  {row.displayLabel}
                                  {isSelected && (
                                    <span className="ml-2 px-1.5 py-0.5 text-[10px] font-semibold bg-blue-700 text-white rounded-xs">
                                      Filtered
                                    </span>
                                  )}
                                </td>
                                <td className="p-2 text-right font-mono text-slate-700">
                                  {row.touchPercent}%
                                </td>
                                <td className="p-2 text-right font-mono font-semibold text-slate-900">
                                  {row.orderCount}
                                </td>
                                {showKaratStones && (
                                  <>
                                    <td className="p-2 text-right font-mono text-blue-800">
                                      {rowAdPcs > 0 || rowAdWt > 0 ? (
                                        <span>
                                          <strong>{rowAdWt.toFixed(3)} g</strong>{" "}
                                          <span className="text-[10px] text-slate-600">
                                            ({rowAdPcs} pcs)
                                          </span>
                                        </span>
                                      ) : (
                                        "—"
                                      )}
                                    </td>
                                    <td className="p-2 text-right font-mono text-purple-800">
                                      {rowKlPcs > 0 || rowKlWt > 0 ? (
                                        <span>
                                          <strong>{rowKlWt.toFixed(3)} g</strong>{" "}
                                          <span className="text-[10px] text-slate-600">
                                            ({rowKlPcs} pcs)
                                          </span>
                                        </span>
                                      ) : (
                                        "—"
                                      )}
                                    </td>
                                  </>
                                )}
                                <td className="p-2 text-right font-mono font-semibold text-rose-700">
                                  {row.rawLossWeight} g
                                </td>
                                <td className="p-2 text-right font-mono font-semibold text-amber-800">
                                  {row.fineLossWeight} g
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                      {profile.karatWiseLoss.length > 0 && (
                        <tfoot>
                          <tr className="bg-slate-100 border-t border-slate-300 font-bold text-xs">
                            <td colSpan={2} className="p-2 text-right text-slate-700">
                              TOTAL:
                            </td>
                            <td className="p-2 text-right font-mono text-slate-900">
                              {sumOrders}
                            </td>
                            {showKaratStones && (
                              <>
                                <td className="p-2 text-right font-mono text-blue-800">
                                  {sumAdWt.toFixed(3)} g{" "}
                                  <span className="text-[10px] font-semibold">({sumAdPcs} pcs)</span>
                                </td>
                                <td className="p-2 text-right font-mono text-purple-800">
                                  {sumKlWt.toFixed(3)} g{" "}
                                  <span className="text-[10px] font-semibold">({sumKlPcs} pcs)</span>
                                </td>
                              </>
                            )}
                            <td className="p-2 text-right font-mono text-rose-700">
                              {sumRaw.toFixed(3)} g
                            </td>
                            <td className="p-2 text-right font-mono text-amber-800">
                              {sumFine.toFixed(3)} g
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* Orders & Process Work History — Defaults to Active / Going On Only */}
            {(() => {
              const selectedSheetLabel =
                sheetFilter === "ALL"
                  ? "All Folders"
                  : sheetFilter === "ACTIVE"
                  ? "Active Sheet"
                  : profile.sheets?.find((s) => s.id === sheetFilter)?.title ||
                    "Selected Folder";
              const showStoneFilter =
                profile.karigar.capabilities.includes("SETTING") ||
                profile.summary.totalAdPieces > 0 ||
                profile.summary.totalKlPieces > 0 ||
                Number(profile.summary.totalAdWeightGrams || 0) > 0 ||
                Number(profile.summary.totalKlWeightGrams || 0) > 0;
              const distinctProcesses = Array.from(
                new Set(profile.orders.map((o) => o.processType))
              );
              const matchesExtraFilters = (o: KarigarProfileResponse["orders"][number]) => {
                if (karatFilter !== "ALL") {
                  const matchesId = o.purityId ? o.purityId === karatFilter : false;
                  const matchesLabel = o.purityLabel === karatFilter;
                  if (!matchesId && !matchesLabel) return false;
                }
                if (processFilter !== "ALL" && o.processType !== processFilter) {
                  return false;
                }
                const hasAd = (o.adPieces || 0) > 0 || Number(o.adWeightGrams || 0) > 0;
                const hasKl = (o.klPieces || 0) > 0 || Number(o.klWeightGrams || 0) > 0;
                if (stoneFilter === "HAS_AD" && !hasAd) return false;
                if (stoneFilter === "HAS_KL" && !hasKl) return false;
                if (stoneFilter === "HAS_ANY_STONE" && !hasAd && !hasKl) return false;
                if (stoneFilter === "NO_STONE" && (hasAd || hasKl)) return false;
                return true;
              };
              const preFiltered = profile.orders.filter(matchesExtraFilters);
              const activeList = preFiltered.filter(
                (o) => o.processStatus === "IN_PROGRESS"
              );
              const pendingList = preFiltered.filter(
                (o) => o.processStatus === "PENDING"
              );
              const closedList = preFiltered.filter(
                (o) => o.processStatus === "CLOSED"
              );
              const baseList =
                orderViewTab === "ACTIVE"
                  ? activeList
                  : orderViewTab === "PENDING"
                  ? pendingList
                  : closedList;
              const q = orderSearch.trim().replace(/^#/, "").toLowerCase();
              const searchPool = q ? preFiltered : baseList;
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
              const tabCustodyTotal = visibleOrders.reduce(
                (s, o) => s + Number(o.custodyWeight || 0),
                0
              );
              const tabAdTotal = visibleOrders.reduce((s, o) => s + o.adPieces, 0);
              const tabAdWtTotal = visibleOrders.reduce(
                (s, o) => s + Number(o.adWeightGrams || 0),
                0
              );
              const tabKlTotal = visibleOrders.reduce((s, o) => s + o.klPieces, 0);
              const tabKlWtTotal = visibleOrders.reduce(
                (s, o) => s + Number(o.klWeightGrams || 0),
                0
              );
              const tabRawLossTotal = visibleOrders.reduce(
                (s, o) => s + Number(o.rawLossWeight || 0),
                0
              );
              const tabFineLossTotal = visibleOrders.reduce(
                (s, o) => s + Number(o.fineLossWeight || 0),
                0
              );
              const hasActiveFilters =
                karatFilter !== "ALL" ||
                stoneFilter !== "ALL" ||
                processFilter !== "ALL" ||
                orderSearch.trim() !== "";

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
                      {profile.karatWiseLoss.length > 0 && (
                        <select
                          value={karatFilter}
                          onChange={(e) => setKaratFilter(e.target.value)}
                          className="px-2 py-1 text-xs border border-slate-300 rounded-xs bg-white font-medium"
                          title="Filter orders by Karat / Purity"
                        >
                          <option value="ALL">All Karats</option>
                          {profile.karatWiseLoss.map((k) => (
                            <option key={k.purityId} value={k.purityId}>
                              {k.displayLabel} ({k.orderCount})
                            </option>
                          ))}
                        </select>
                      )}
                      {showStoneFilter && (
                        <select
                          value={stoneFilter}
                          onChange={(e) =>
                            setStoneFilter(
                              e.target.value as
                                | "ALL"
                                | "HAS_AD"
                                | "HAS_KL"
                                | "HAS_ANY_STONE"
                                | "NO_STONE"
                            )
                          }
                          className="px-2 py-1 text-xs border border-slate-300 rounded-xs bg-white font-medium"
                          title="Filter orders by AD / KL Setting Stones"
                        >
                          <option value="ALL">All Stones</option>
                          <option value="HAS_AD">Has AD Only</option>
                          <option value="HAS_KL">Has KL Only</option>
                          <option value="HAS_ANY_STONE">Has AD or KL</option>
                          <option value="NO_STONE">No Stones</option>
                        </select>
                      )}
                      {distinctProcesses.length > 1 && (
                        <select
                          value={processFilter}
                          onChange={(e) => setProcessFilter(e.target.value)}
                          className="px-2 py-1 text-xs border border-slate-300 rounded-xs bg-white font-medium"
                          title="Filter by Process"
                        >
                          <option value="ALL">All Processes</option>
                          {distinctProcesses.map((pt) => (
                            <option key={pt} value={pt}>
                              {PROCESS_DISPLAY_LABELS[pt] || pt}
                            </option>
                          ))}
                        </select>
                      )}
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
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded-xs bg-white min-w-[190px]"
                      />
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={() => {
                            setKaratFilter("ALL");
                            setStoneFilter("ALL");
                            setProcessFilter("ALL");
                            setOrderSearch("");
                          }}
                          className="px-2 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xs cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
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
                                {o.adPieces > 0 || Number(o.adWeightGrams || 0) > 0 ? (
                                  <div>
                                    <span>{o.adPieces} pcs</span>
                                    {Number(o.adWeightGrams || 0) > 0 && (
                                      <div className="text-[10px] text-slate-500">
                                        {Number(o.adWeightGrams).toFixed(3)}g
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td className="p-2 text-right font-mono text-purple-800">
                                {o.klPieces > 0 || Number(o.klWeightGrams || 0) > 0 ? (
                                  <div>
                                    <span>{o.klPieces} pcs</span>
                                    {Number(o.klWeightGrams || 0) > 0 && (
                                      <div className="text-[10px] text-slate-500">
                                        {Number(o.klWeightGrams).toFixed(3)}g
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  "—"
                                )}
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
                            <td colSpan={6} className="p-2 text-right text-slate-700">
                              Shown Totals ({visibleOrders.length} rows):
                            </td>
                            <td className="p-2 text-right font-mono text-slate-800">
                              {tabCustodyTotal.toFixed(3)} g
                            </td>
                            <td className="p-2 text-right font-mono text-blue-800">
                              <div>{tabAdTotal} pcs</div>
                              {tabAdWtTotal > 0 && (
                                <div className="text-[10px] font-normal text-slate-600">
                                  {tabAdWtTotal.toFixed(3)} g
                                </div>
                              )}
                            </td>
                            <td className="p-2 text-right font-mono text-purple-800">
                              <div>{tabKlTotal} pcs</div>
                              {tabKlWtTotal > 0 && (
                                <div className="text-[10px] font-normal text-slate-600">
                                  {tabKlWtTotal.toFixed(3)} g
                                </div>
                              )}
                            </td>
                            <td className="p-2 text-right font-mono text-rose-700">
                              {tabRawLossTotal.toFixed(3)} g
                            </td>
                            <td className="p-2 text-right font-mono text-amber-800">
                              {tabFineLossTotal.toFixed(3)} g
                            </td>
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

      {printModalOpen && profile && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => !printingSheet && setPrintModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-300 rounded-xs shadow-xl max-w-md w-full p-4 space-y-3 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-bold text-slate-900">
                Print Karigar Verification Sheet
              </h3>
              <button
                type="button"
                disabled={printingSheet}
                onClick={() => setPrintModalOpen(false)}
                className="px-2 py-0.5 border border-slate-300 rounded-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xs space-y-0.5 text-[11px]">
              <div>
                <strong>Karigar:</strong> {profile.karigar.name} ({profile.karigar.karigarCode})
              </div>
              <div>
                <strong>Selected Sheet:</strong>{" "}
                {sheetFilter === "ALL"
                  ? "All Folders / Sheets"
                  : sheetFilter === "ACTIVE"
                  ? "Active Sheet (New Orders)"
                  : profile.sheets?.find((s) => s.id === sheetFilter)?.title || "Selected Folder"}
              </div>
              <div>
                <strong>Total Loss:</strong>{" "}
                <span className="font-mono font-bold text-rose-700">
                  {Number(profile.summary.totalRawLossWeight || 0).toFixed(3)} g raw
                </span>{" "}
                ({" "}
                <span className="font-mono font-bold text-amber-800">
                  {Number(profile.summary.totalFineLossWeight || 0).toFixed(3)} g fine
                </span>
                )
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Which Orders to Include?
                </label>
                <select
                  value={printScope}
                  onChange={(e) =>
                    setPrintScope(
                      e.target.value as "ALL_IN_SHEET" | "COMPLETED_ONLY" | "ACTIVE_ONLY"
                    )
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white"
                >
                  <option value="ALL_IN_SHEET">
                    All Orders in Selected Sheet ({profile.orders.length} rows)
                  </option>
                  <option value="COMPLETED_ONLY">
                    Completed Work Only (
                    {profile.orders.filter((o) => o.processStatus === "CLOSED").length} rows)
                  </option>
                  <option value="ACTIVE_ONLY">
                    Active / Pending Only (
                    {profile.orders.filter((o) => o.processStatus !== "CLOSED").length} rows)
                  </option>
                </select>
              </div>

              {profile.karatWiseLoss.length > 0 && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Filter by Karat / Purity
                  </label>
                  <select
                    value={printKaratFilter}
                    onChange={(e) => setPrintKaratFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white"
                  >
                    <option value="ALL">All Karats ({profile.karatWiseLoss.length})</option>
                    {profile.karatWiseLoss.map((k) => (
                      <option key={k.purityId} value={k.purityId}>
                        {k.displayLabel} ({k.orderCount} orders
                        {(k.adPieces || 0) > 0 || (k.klPieces || 0) > 0
                          ? ` • AD ${Number(k.adWeightGrams || 0).toFixed(3)}g/${k.adPieces || 0}p, KL ${Number(k.klWeightGrams || 0).toFixed(3)}g/${k.klPieces || 0}p`
                          : ""}
                        )
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(profile.karigar.capabilities.includes("SETTING") ||
                profile.summary.totalAdPieces > 0 ||
                profile.summary.totalKlPieces > 0) && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Filter by Setting Stones (AD / KL)
                  </label>
                  <select
                    value={printStoneFilter}
                    onChange={(e) =>
                      setPrintStoneFilter(
                        e.target.value as
                          | "ALL"
                          | "HAS_AD"
                          | "HAS_KL"
                          | "HAS_ANY_STONE"
                          | "NO_STONE"
                      )
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white"
                  >
                    <option value="ALL">All Orders</option>
                    <option value="HAS_AD">Orders with AD Stones Only</option>
                    <option value="HAS_KL">Orders with KL Stones Only</option>
                    <option value="HAS_ANY_STONE">Orders with AD or KL Stones</option>
                    <option value="NO_STONE">Orders with No Stones</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Sort Orders By
                </label>
                <select
                  value={printSortBy}
                  onChange={(e) =>
                    setPrintSortBy(e.target.value as "BAG_ASC" | "LOSS_DESC" | "LATEST")
                  }
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white"
                >
                  <option value="BAG_ASC">Bag Number (Smallest → Largest)</option>
                  <option value="LOSS_DESC">Highest Loss First</option>
                  <option value="LATEST">Most Recently Updated</option>
                </select>
              </div>

              <label className="flex items-center gap-2 p-2 border border-slate-200 rounded-xs bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printWithPhotos}
                  onChange={(e) => setPrintWithPhotos(e.target.checked)}
                />
                <span className="font-medium text-slate-800">
                  Include Order Photos (thumbnails alongside Bag #)
                </span>
              </label>

              <div className="text-[11px] text-slate-500">
                Includes Karat-Wise Summary, IN (g), OUT (g), Raw &amp; Fine Loss (g),{" "}
                {profile.karigar.capabilities.includes("SETTING") ||
                profile.summary.totalAdPieces > 0 ||
                profile.summary.totalKlPieces > 0
                  ? "AD & KL Weights + Pieces, "
                  : ""}
                and Verification Signature lines.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={printingSheet}
                onClick={() => setPrintModalOpen(false)}
                className="px-3 py-1.5 border border-slate-300 rounded-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={printingSheet}
                onClick={() => void handlePrintKarigarSheet()}
                className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xs cursor-pointer disabled:opacity-60"
              >
                {printingSheet ? "Preparing Photos & Print..." : "Print Sheet"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
