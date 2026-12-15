"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell, AppShellUser } from "@/components/AppShell";
import { SearchableSelect } from "@/components/SearchableSelect";
import { smartFilterAndRank } from "@/lib/smart-search";
import { Printer, Plus, Trash2, CheckCircle2, AlertTriangle, Share2, Download, FileText } from "lucide-react";
import { jsPDF } from "jspdf";
import html2canvas from "html2canvas";
import {
  fetchActorCached,
  fetchCachedJson,
  getCachedActor,
  getCachedJson,
} from "@/lib/client-cache";
import { formatWeight3 } from "@/lib/decimal";
import { getTodayBusinessDateString } from "@/lib/date-and-export";
import { safeParseJsonResponse } from "@/lib/image-upload";
import { buildWhatsAppSendUrl } from "@/lib/whatsapp-link";

interface CustomerSummary {
  customerId: string;
  customerCode: string;
  name: string;
  phone: string | null;
  fineOwed: string;
  fineAdvance: string;
  inrOwed: string;
  inrAdvance: string;
}

interface OrderRow {
  id: string;
  bagNumber: string;
  orderName: string;
  photoUrl: string | null;
  customerId: string;
  customerName: string;
  purityId: string;
  purityLabel: string;
  touchPercent: string;
  status: string;
  billingStatus: string;
  deliveryStatus: string;
  completedAt: string | null;
  grossWeight: string;
  stoneWeight: string;
  netWeight: string;
  isCustomerRepair?: boolean;
  customerRepairInWeight?: string;
  eligibility: "ELIGIBLE" | "INELIGIBLE";
  ineligibleReason: string;
}

interface BillRow {
  id: string;
  billNumber: string;
  billDate: string;
  billType: "ORDER_DELIVERY" | "MANUAL_COMMERCIAL";
  status: "DRAFT" | "POSTED" | "CANCELLED";
  deliveryStatus: string;
  settlementStatus: string;
  customerId: string;
  customerName: string;
  totalFineGold: string;
  totalCashRupees: string;
  deliveredFineMetal: string;
  commercialMakingFine: string;
  finePaid: string;
  fineOutstanding: string;
  inrPaid: string;
  inrOutstanding: string;
  historicalFineBalance: string;
  historicalInrBalance: string;
  creditNoteNumber: string | null;
  cancellationReason: string | null;
  previewHtml: string | null;
  notes: string | null;
  adminMakingChargeRupees?: number;
  lines?: Array<{
    id: string;
    lineType: "ORDER_LINE" | "MANUAL_SERVICE";
    orderId: string | null;
    bagNumberSnapshot: string | null;
    orderNameSnapshot: string | null;
    photoUrlSnapshot?: string | null;
    description: string;
    grossWeight: string;
    stoneWeight: string;
    adKlWeight?: string;
    netWeight: string;
    touchSnapshot: string;
    chargeableWeight: string;
    billingBasis: "NET_METAL" | "GROSS_WEIGHT" | "MANUAL";
    makingPercentagePoints: string;
    extraFineCharge: string;
    fineDiscount: string;
    makingCharges: string;
    stoneChargeRupees: string;
    rupeeDiscount: string;
    adjustmentReason: string | null;
  }>;
}

interface GoldReceiptRow {
  id: string;
  receiptNumber: string;
  customerId: string;
  customerName: string;
  businessDate: string;
  totalGrossWeight: string;
  totalFineWeight: string;
  unallocatedFineWeight: string;
  status: string;
  referenceNumber: string | null;
  lines: Array<{
    id: string;
    purityLabel: string;
    grossWeight: string;
    touchPercent: string;
    fineWeight: string;
  }>;
}

interface CashReceiptRow {
  id: string;
  receiptNumber: string;
  customerId: string;
  customerName: string;
  businessDate: string;
  amountRupees: string;
  unallocatedRupees: string;
  paymentMode: string;
  status: string;
  referenceNumber: string | null;
}

interface TemplateConfig {
  id: string;
  name: string;
  businessName: string;
  contactInfo: string;
  logoUrl: string | null;
  headerText: string | null;
  footerText: string | null;
  signatureUrl: string | null;
  showPhotoColumn: boolean;
  visibleColumns: Record<string, boolean>;
  columnLabels: Record<string, string>;
  notesAndTerms: string | null;
  fontSizePx: number;
  paperSize: "A4" | "A5";
}

interface PurityOption {
  id: string;
  code: string;
  displayLabel: string;
  touchPercent: string;
}

interface OrderLineDraft {
  orderId: string;
  finishWeight: string;
  netWeight: string;
  baseWeightOption: "pure_gold" | "with_stones";
  settingGhotWeight: string;
  customStoneWeight: string;
  customAdWeight: string;
  customMeenaWeight: string;
  billingBasis: "NET_METAL" | "GROSS_WEIGHT" | "MANUAL";
  manualChargeableWeight: string;
  makingPercentagePoints: string;
  extraFineCharge: string;
  fineDiscount: string;
  makingChargesRupees: string;
  stoneChargeRupees: string;
  rupeeDiscount: string;
  adjustmentReason: string;
  deductExtraFromAdminStock?: boolean;
}

const WASTAGE_PRESET_OPTIONS = [
  "0",
  "1",
  "1.5",
  "2",
  "2.5",
  "3",
  "3.5",
  "4",
  "4.5",
  "5",
  "5.5",
  "6",
  "6.5",
  "7",
  "7.5",
  "8",
  "8.5",
  "9",
  "9.5",
  "10",
];

interface ManualLineDraft {
  lineType: "MANUAL_SERVICE" | "MANUAL_FINE_CHARGE" | "MANUAL_STONE_INR" | "MANUAL_DISCOUNT";
  description: string;
  photoUrl?: string | null;
  touchPercent?: string;
  grossWeight?: string;
  settingGhotWeight?: string;
  stoneWeight?: string;
  adWeight?: string;
  netWeight?: string;
  makingPercentagePoints?: string;
  extraFineCharge: string;
  fineDiscount: string;
  makingChargesRupees: string;
  stoneChargeRupees: string;
  rupeeDiscount: string;
  adjustmentReason: string;
  isRepairing?: boolean;
  repairInWeight?: string;
  repairOutWeight?: string;
  repairMakingFine?: string;
}

function BillingWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCustomerId = searchParams.get("customerId") || "";
  const initialOrderIdsParam = searchParams.get("orderIds") || "";
  const initialEditBillId = searchParams.get("editBillId") || "";
  const initialTab = (searchParams.get("tab") as "new-bill" | "bills" | "collections" | "templates") || "new-bill";

  const [actor, setActor] = useState<AppShellUser | null>(() => getCachedActor());
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"new-bill" | "bills" | "collections" | "templates">(initialTab);
  const [customerId, setCustomerId] = useState(initialCustomerId);

  const [customerSummaries, setCustomerSummaries] = useState<CustomerSummary[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [bills, setBills] = useState<BillRow[]>([]);
  const [goldReceipts, setGoldReceipts] = useState<GoldReceiptRow[]>([]);
  const [cashReceipts, setCashReceipts] = useState<CashReceiptRow[]>([]);
  const [templates, setTemplates] = useState<TemplateConfig[]>([]);
  const [purities, setPurities] = useState<PurityOption[]>([]);

  // New Bill State
  const [billType, setBillType] = useState<"ORDER_DELIVERY" | "MANUAL_COMMERCIAL">("ORDER_DELIVERY");
  const [billDate, setBillDate] = useState(getTodayBusinessDateString());
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [billNotes, setBillNotes] = useState("");
  const [adminMakingCharge, setAdminMakingCharge] = useState("");
  const [additionalRupees, setAdditionalRupees] = useState("");
  const [additionalRupeesNote, setAdditionalRupeesNote] = useState("Additional Charges");
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [editingBillNumber, setEditingBillNumber] = useState<string | null>(null);
  const [applyFineAdvance, setApplyFineAdvance] = useState(true);
  const [applyInrAdvance, setApplyInrAdvance] = useState(true);
  const [draftId, setDraftId] = useState<string | undefined>(undefined);
  const [livePreviewHtml, setLivePreviewHtml] = useState<string | null>(null);

  const [selectedOrderLines, setSelectedOrderLines] = useState<Record<string, OrderLineDraft>>({});
  const [orderSearch, setOrderSearch] = useState("");
  const [orderFilterMode, setOrderFilterMode] = useState<"ELIGIBLE" | "ALL">("ELIGIBLE");
  const [manualLines, setManualLines] = useState<ManualLineDraft[]>([
    {
      lineType: "MANUAL_SERVICE",
      description: "",
      extraFineCharge: "0",
      fineDiscount: "0",
      makingChargesRupees: "0",
      stoneChargeRupees: "0",
      rupeeDiscount: "0",
      adjustmentReason: "",
    },
  ]);

  // Modal Preview for Posted Bills
  const [inspectBill, setInspectBill] = useState<BillRow | null>(null);
  const [loadingInspectPreview, setLoadingInspectPreview] = useState(false);

  // Collections State (Customers Give Fine Gold Only — Section 2)
  const [fineReceiptConvention, setFineReceiptConvention] = useState<{
    mode: "UNCONFIGURED" | "FINE_EQUIVALENT" | "PHYSICAL_AT_CONFIGURED_TOUCH";
    configuredTouch: string | null;
    finePurityId: string;
    finePurityCode: string;
    finePurityLabel: string;
    destinationAccountCode: string;
    destinationAccountName: string;
  } | null>(null);
  const [goldAmountReceived, setGoldAmountReceived] = useState("");
  const [goldDate, setGoldDate] = useState(getTodayBusinessDateString());
  const [goldRef, setGoldRef] = useState("");
  const [goldNotes, setGoldNotes] = useState("");
  const [goldAllocMode, setGoldAllocMode] = useState<"OLDEST_FIRST" | "NONE">("OLDEST_FIRST");
  const [goldLines, setGoldLines] = useState<Array<{ purityId: string; grossWeight: string; touchPercent: string }>>([
    { purityId: "", grossWeight: "", touchPercent: "" },
  ]);

  const [cashDate, setCashDate] = useState(getTodayBusinessDateString());
  const [cashAmount, setCashAmount] = useState("");
  const [cashMode, setCashMode] = useState("CASH");
  const [cashRef, setCashRef] = useState("");
  const [cashNotes, setCashNotes] = useState("");
  const [cashAllocMode, setCashAllocMode] = useState<"OLDEST_FIRST" | "NONE">("OLDEST_FIRST");

  // Template Editor State
  const [tplId, setTplId] = useState<string>("");
  const [tplName, setTplName] = useState("AM Jwellers Custom");
  const [tplBizName, setTplBizName] = useState("AM Jwellers");
  const [tplContact, setTplContact] = useState("Shekh Nayem • Patavadi Chowk • Phone: 9907047429");
  const [tplLogoUrl, setTplLogoUrl] = useState("");
  const [tplHeaderText, setTplHeaderText] = useState("");
  const [tplFooterText, setTplFooterText] = useState("Thank you for your business!");
  const [tplSigUrl, setTplSigUrl] = useState("");
  const [tplShowPhoto, setTplShowPhoto] = useState(false);
  const [tplFontSize, setTplFontSize] = useState(12);
  const [tplPaperSize, setTplPaperSize] = useState<"A4" | "A5">("A4");
  const [tplNotesTerms, setTplNotesTerms] = useState("");
  const [tplIsDefault, setTplIsDefault] = useState(true);
  const [tplVisibleCols, setTplVisibleCols] = useState<string[]>([
    "description",
    "purity",
    "netWeight",
    "making",
    "fineTotal",
    "cashTotal",
  ]);

  // Allocations, Consolidated Statement & WhatsApp Share State
  const [allocations, setAllocations] = useState<Array<{
    id: string;
    customerId: string;
    billId: string;
    goldReceiptId: string | null;
    cashReceiptId: string | null;
    allocatedFineWeight: string;
    allocatedRupees: string;
    status: string;
    businessDate: string;
  }>>([]);
  const [manualAllocBillId, setManualAllocBillId] = useState("");
  const [manualAllocReceiptKey, setManualAllocReceiptKey] = useState("");
  const [manualAllocAmount, setManualAllocAmount] = useState("");
  const [consolidatedStmt, setConsolidatedStmt] = useState<{
    customer: { name: string; phone: string | null; address: string | null };
    bills: Array<{
      id: string;
      billNumber: string;
      billDate: string;
      totalFineGold: string;
      outstandingFine: string;
      totalCashRupees: string;
      outstandingInr: string;
      settlementStatus: string;
    }>;
    totals: {
      totalBilledFine: string;
      netOutstandingFine: string;
      unallocatedGoldCredit: string;
      totalBilledInr: string;
      netOutstandingInr: string;
      unallocatedCashCredit: string;
    };
  } | null>(null);
  const [shareModalBill, setShareModalBill] = useState<BillRow | null>(null);
  const [shareTokenInfo, setShareTokenInfo] = useState<{
    id: string;
    token: string;
    url: string;
  } | null>(null);
  const [shareStatusNote, setShareStatusNote] = useState<string | null>(null);
  const [waState, setWaState] = useState<{
    status: "disconnected" | "connecting" | "qr" | "connected";
    isReady: boolean;
    qrDataUrl: string | null;
    connectedUser: string | null;
    lastError: string | null;
  }>({
    status: "disconnected",
    isReady: false,
    qrDataUrl: null,
    connectedUser: null,
    lastError: null,
  });
  const [waQrModalOpen, setWaQrModalOpen] = useState(false);
  const [sendingWaBillId, setSendingWaBillId] = useState<string | null>(null);
  const [waFallbackLink, setWaFallbackLink] = useState<{
    url: string;
    label: string;
  } | null>(null);
  const [pendingWaBill, setPendingWaBill] = useState<BillRow | null>(null);

  const refreshWaStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp");
      if (res.ok) {
        const data = await safeParseJsonResponse<typeof waState>(res);
        setWaState(data);
        return data;
      }
    } catch {
      // ignore network error
    }
    return null;
  }, []);

  const hasAutoSelectedCustomerRef = React.useRef(false);
  const skipNextReloadRef = React.useRef(false);
  const hasAutoEditedBillRef = React.useRef(false);

  useEffect(() => {
    void refreshWaStatus();
  }, [refreshWaStatus]);

  const loadWorkspace = useCallback(
    async (force = false) => {
      if (skipNextReloadRef.current && !force) {
        skipNextReloadRef.current = false;
        return;
      }
      const q = customerId ? `?customerId=${encodeURIComponent(customerId)}` : "";
      const url = `/api/billing${q}`;
      const cached = getCachedJson<Record<string, unknown>>(url);
      if (!cached || force) setLoading(true);
      try {
        const [resolvedActor, data] = await Promise.all([
          fetchActorCached(),
          fetchCachedJson<{
            error?: string;
            customerSummaries?: CustomerSummary[];
            orders?: OrderRow[];
            bills?: BillRow[];
            goldReceipts?: GoldReceiptRow[];
            cashReceipts?: CashReceiptRow[];
            allocations?: Array<{
              id: string;
              customerId: string;
              billId: string;
              goldReceiptId: string | null;
              cashReceiptId: string | null;
              allocatedFineWeight: string;
              allocatedRupees: string;
              status: string;
              businessDate: string;
            }>;
            templates?: TemplateConfig[];
            purities?: PurityOption[];
            fineReceiptConvention?: {
              mode: "UNCONFIGURED" | "FINE_EQUIVALENT" | "PHYSICAL_AT_CONFIGURED_TOUCH";
              configuredTouch: string | null;
              finePurityId: string;
              finePurityCode: string;
              finePurityLabel: string;
              destinationAccountCode: string;
              destinationAccountName: string;
            };
          }>(url, { force }),
        ]);

        if (!resolvedActor) {
          router.replace("/login?redirect=/billing");
          return;
        }
        setActor(resolvedActor);
        if (data.error) throw new Error(data.error);

        setCustomerSummaries(data.customerSummaries || []);
        setOrders(data.orders || []);
        setBills(data.bills || []);
        setGoldReceipts(data.goldReceipts || []);
        setCashReceipts(data.cashReceipts || []);
        setAllocations(data.allocations || []);
        setTemplates(data.templates || []);
        setPurities(data.purities || []);
        if (data.fineReceiptConvention) {
          setFineReceiptConvention(data.fineReceiptConvention);
        }

        if (
          !hasAutoSelectedCustomerRef.current &&
          !customerId &&
          data.customerSummaries &&
          data.customerSummaries.length > 0
        ) {
          hasAutoSelectedCustomerRef.current = true;
          skipNextReloadRef.current = true;
          setCustomerId(data.customerSummaries[0].customerId);
        } else {
          hasAutoSelectedCustomerRef.current = true;
        }
        if (data.purities && data.purities.length > 0 && goldLines[0]?.purityId === "") {
          setGoldLines([
            {
              purityId: data.purities[0].id,
              grossWeight: "",
              touchPercent: Number(data.purities[0].touchPercent).toString(),
            },
          ]);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to load billing");
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customerId, router]
  );

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const [customAdvanceGoldUsed, setCustomAdvanceGoldUsed] = useState("0");
  const [advanceManuallyEdited, setAdvanceManuallyEdited] = useState(false);
  const [makingChargeManuallyEdited, setMakingChargeManuallyEdited] =
    useState(false);

  // Pre-select orders passed via ?orderIds=...
  useEffect(() => {
    if (!initialOrderIdsParam || orders.length === 0) return;
    const ids = initialOrderIdsParam.split(",").filter(Boolean);
    const next: Record<string, OrderLineDraft> = {};
    for (const id of ids) {
      const ord = orders.find((o) => o.id === id && o.eligibility === "ELIGIBLE");
      if (ord) {
        next[id] = {
          orderId: id,
          finishWeight: ord.grossWeight,
          netWeight: ord.netWeight,
          baseWeightOption: "pure_gold",
          settingGhotWeight: "0",
          customStoneWeight: "0",
          customAdWeight: "0",
          customMeenaWeight: "0",
          billingBasis: "MANUAL",
          manualChargeableWeight: ord.netWeight,
          makingPercentagePoints: ord.isCustomerRepair ? "0" : "4",
          extraFineCharge: "0",
          fineDiscount: "0",
          makingChargesRupees: "0",
          stoneChargeRupees: "0",
          rupeeDiscount: "0",
          adjustmentReason: "",
          deductExtraFromAdminStock: false,
        };
      }
    }
    if (Object.keys(next).length > 0) {
      setSelectedOrderLines(next);
    }
  }, [initialOrderIdsParam, orders]);

  const activeCustomer = useMemo(
    () => customerSummaries.find((c) => c.customerId === customerId) || null,
    [customerSummaries, customerId]
  );

  const toggleOrderSelection = (ord: OrderRow) => {
    if (ord.eligibility !== "ELIGIBLE") return;
    setSelectedOrderLines((prev) => {
      const next = { ...prev };
      if (next[ord.id]) {
        delete next[ord.id];
      } else {
        next[ord.id] = {
          orderId: ord.id,
          finishWeight: ord.grossWeight,
          netWeight: ord.netWeight,
          baseWeightOption: "pure_gold",
          settingGhotWeight: "0",
          customStoneWeight: "0",
          customAdWeight: "0",
          customMeenaWeight: "0",
          billingBasis: "MANUAL",
          manualChargeableWeight: ord.netWeight,
          makingPercentagePoints: ord.isCustomerRepair ? "0" : "4",
          extraFineCharge: "0",
          fineDiscount: "0",
          makingChargesRupees: "0",
          stoneChargeRupees: "0",
          rupeeDiscount: "0",
          adjustmentReason: "",
          deductExtraFromAdminStock: false,
        };
      }
      return next;
    });
  };

  const updateOrderLine = (orderId: string, patch: Partial<OrderLineDraft>) => {
    setSelectedOrderLines((prev) => ({
      ...prev,
      [orderId]: { ...prev[orderId], ...patch },
    }));
  };

  // Live numerical preview of selected lines (Exact V1 Formula)
  const draftTotals = useMemo(() => {
    let fineTotal = 0;
    let inrTotal = 0;
    let deliveredFine = 0;

    if (billType === "ORDER_DELIVERY") {
      for (const draft of Object.values(selectedOrderLines)) {
        const ord = orders.find((o) => o.id === draft.orderId);
        if (!ord) continue;
        const origNet = Number(ord.netWeight || 0);
        const touch = Number(ord.touchPercent || 0);
        const baseWt =
          draft.baseWeightOption === "with_stones"
            ? Number(draft.finishWeight || 0)
            : Number(draft.netWeight || 0);
        const settingGhot = Math.max(0, Number(draft.settingGhotWeight || 0));
        const customStone = Number(draft.customStoneWeight || 0);
        const customAd = Number(draft.customAdWeight || 0);
        const customMeena = Number(draft.customMeenaWeight || 0);
        const finalBillingWt = Math.max(
          0,
          baseWt + settingGhot + customStone + customAd + customMeena
        );
        const pts = Number(draft.makingPercentagePoints || 0);
        const custRepairIn =
          ord.isCustomerRepair && Number(ord.customerRepairInWeight || 0) > 0
            ? Number(ord.customerRepairInWeight || 0)
            : 0;
        const isCustRepair = custRepairIn > 0;
        const lineFine = isCustRepair
          ? ((finalBillingWt - custRepairIn) * touch) / 100 +
            (finalBillingWt * pts) / 100 +
            Number(draft.extraFineCharge || 0) -
            Number(draft.fineDiscount || 0)
          : (finalBillingWt * (touch + pts)) / 100 +
            Number(draft.extraFineCharge || 0) -
            Number(draft.fineDiscount || 0);
        const lineInr =
          Number(draft.makingChargesRupees || 0) +
          Number(draft.stoneChargeRupees || 0) -
          Number(draft.rupeeDiscount || 0);

        const extraOverOrder = Math.max(
          0,
          Number((Number(draft.netWeight || 0) - origNet).toFixed(3))
        );
        const extraDeducted = draft.deductExtraFromAdminStock ? extraOverOrder : 0;
        fineTotal += lineFine;
        inrTotal += lineInr;
        deliveredFine +=
          ((origNet - custRepairIn + extraDeducted) * touch) / 100;
      }
    } else {
      for (const ml of manualLines) {
        if (ml.isRepairing) {
          const inWt = Number(ml.repairInWeight || 0);
          const outWt = Number(ml.repairOutWeight || 0);
          const diff = outWt - inWt;
          const touch = Number(ml.touchPercent || 100);
          const ghot = Math.max(0, Number(ml.settingGhotWeight || 0));
          const ghotFine = touch > 0 ? (ghot * touch) / 100 : ghot;
          const metalFine = touch > 0 ? (diff * touch) / 100 : diff;
          const mkFine = Math.max(0, Number(ml.repairMakingFine || 0));
          fineTotal +=
            metalFine +
            ghotFine +
            mkFine +
            Number(ml.extraFineCharge || 0) -
            Number(ml.fineDiscount || 0);
          deliveredFine += metalFine;
        } else {
          const net = Number(ml.netWeight || 0);
          const touch = Number(ml.touchPercent || 0);
          const waste = Number(ml.makingPercentagePoints || 0);
          const weightFine =
            net > 0 && touch > 0 ? (net * (touch + waste)) / 100 : 0;
          fineTotal +=
            weightFine +
            Number(ml.extraFineCharge || 0) -
            Number(ml.fineDiscount || 0);
        }
        inrTotal +=
          Number(ml.makingChargesRupees || 0) +
          Number(ml.stoneChargeRupees || 0) -
          Number(ml.rupeeDiscount || 0);
      }
    }

    inrTotal += Math.max(0, Number(additionalRupees || 0));

    const availAdv = Number(activeCustomer?.fineAdvance || 0);
    const advUsed = applyFineAdvance
      ? Math.min(availAdv, Math.max(0, Number(customAdvanceGoldUsed || 0)))
      : 0;
    const netCustomerOwesFine = Math.max(0, fineTotal - advUsed);
    const editingBill = editingBillId
      ? bills.find((b) => b.id === editingBillId) || null
      : null;
    const pastJamaFine = Math.max(
      0,
      Number(activeCustomer?.fineOwed || 0) -
        Number(editingBill?.fineOutstanding || 0)
    );
    const pastInrOwed = Math.max(
      0,
      Number(activeCustomer?.inrOwed || 0) -
        Number(editingBill?.inrOutstanding || 0)
    );
    const inrAdvAvail = Number(activeCustomer?.inrAdvance || 0);
    const inrAdvUsed = applyInrAdvance
      ? Math.min(inrAdvAvail, Math.max(0, inrTotal))
      : 0;
    const netCustomerOwesInr = Math.max(0, inrTotal - inrAdvUsed);

    return {
      fineTotal,
      inrTotal,
      deliveredFine,
      makingDiff: fineTotal - deliveredFine,
      availAdv,
      advUsed,
      netCustomerOwesFine,
      pastJamaFine,
      pastInrOwed,
      inrAdvAvail,
      inrAdvUsed,
      netCustomerOwesInr,
      grandTotalFineWithPast: netCustomerOwesFine + pastJamaFine,
      grandTotalInrWithPast: netCustomerOwesInr + pastInrOwed,
    };
  }, [
    billType,
    selectedOrderLines,
    manualLines,
    orders,
    activeCustomer,
    applyFineAdvance,
    applyInrAdvance,
    customAdvanceGoldUsed,
    additionalRupees,
    editingBillId,
    bills,
  ]);

  // Reset manual advance & making charge overrides whenever customer changes
  useEffect(() => {
    setAdvanceManuallyEdited(false);
    setMakingChargeManuallyEdited(false);
  }, [customerId]);

  // Auto-fill Admin Internal Making Charge (g) = Billed Fine - Delivered Pure Gold unless manually overridden
  useEffect(() => {
    if (makingChargeManuallyEdited) return;
    const autoMaking = Math.max(0, draftTotals.makingDiff);
    setAdminMakingCharge(autoMaking > 0 ? formatWeight3(autoMaking) : "");
  }, [makingChargeManuallyEdited, draftTotals.makingDiff]);

  // Auto-fill Advance Gold to Use with min(availableAdvance, billFineTotal) unless manually overridden
  useEffect(() => {
    if (editingBillId) return;
    if (!applyFineAdvance) {
      setCustomAdvanceGoldUsed("0");
      return;
    }
    if (!advanceManuallyEdited) {
      const suggested = Math.min(
        draftTotals.availAdv,
        Math.max(0, draftTotals.fineTotal)
      );
      setCustomAdvanceGoldUsed(suggested > 0 ? formatWeight3(suggested) : "0");
    }
  }, [
    editingBillId,
    applyFineAdvance,
    advanceManuallyEdited,
    draftTotals.availAdv,
    draftTotals.fineTotal,
  ]);

  const startEditPostedBill = (b: BillRow) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setEditingBillId(b.id);
    setEditingBillNumber(b.billNumber);
    setDraftId(undefined);
    setCustomerId(b.customerId);
    setBillDate(b.billDate);
    setBillType(b.billType);
    setBillNotes(b.notes || "");
    setMakingChargeManuallyEdited(false);
    setAdminMakingCharge(
      b.adminMakingChargeRupees && b.adminMakingChargeRupees > 0
        ? String(b.adminMakingChargeRupees)
        : ""
    );

    if (b.billType === "ORDER_DELIVERY") {
      const nextOrders: Record<string, OrderLineDraft> = {};
      let extraInr = 0;
      let extraDesc = "Additional Charges";
      for (const l of b.lines || []) {
        if (l.lineType === "ORDER_LINE" && l.orderId) {
          const ord = orders.find((o) => o.id === l.orderId);
          const grossWt = ord?.grossWeight ?? l.grossWeight;
          const netWt = ord?.netWeight ?? l.netWeight;
          const extraStockMatch = (l.adjustmentReason || "").match(
            /Extra Admin Stock:\s*-?([0-9.]+)\s*g/i
          );
          const extraStockVal = extraStockMatch ? Number(extraStockMatch[1]) : 0;
          const origGrossNum = Number(grossWt || 0);
          const origStoneNum = Math.max(0, origGrossNum - Number(netWt || 0));
          const savedBaseWt = Number(l.grossWeight || 0);
          const isWithStones =
            savedBaseWt > 0 &&
            origStoneNum > 0.002 &&
            (Math.abs(savedBaseWt - origGrossNum) < 0.002 ||
              (extraStockVal > 0 &&
                Math.abs(savedBaseWt - (origGrossNum + extraStockVal)) < 0.002));
          const restoredNetWt =
            savedBaseWt > 0
              ? isWithStones
                ? Math.max(0, savedBaseWt - origStoneNum).toFixed(3)
                : savedBaseWt.toFixed(3)
              : netWt;
          const restoredFinishWt =
            savedBaseWt > 0
              ? isWithStones
                ? savedBaseWt.toFixed(3)
                : (savedBaseWt + origStoneNum).toFixed(3)
              : grossWt;
          const ghotMatch = (l.adjustmentReason || "").match(/Setting Ghot:\s*\+?([0-9.]+)\s*g/i);
          const parsedGhot = ghotMatch ? ghotMatch[1] : "0";
          const meenaMatch = (l.adjustmentReason || "").match(/Meena:\s*([+-]?[0-9.]+)\s*g/i);
          const parsedMeena = meenaMatch ? meenaMatch[1] : "0";
          nextOrders[l.orderId] = {
            orderId: l.orderId,
            finishWeight: restoredFinishWt,
            netWeight: restoredNetWt,
            baseWeightOption: isWithStones ? "with_stones" : "pure_gold",
            settingGhotWeight: parsedGhot,
            customStoneWeight: Number(l.stoneWeight || 0) === 0 ? "0" : l.stoneWeight,
            customAdWeight: Number(l.adKlWeight || 0) === 0 ? "0" : String(l.adKlWeight || "0"),
            customMeenaWeight: parsedMeena,
            billingBasis: "MANUAL",
            manualChargeableWeight: l.chargeableWeight,
            makingPercentagePoints: String(Number(l.makingPercentagePoints || 0)),
            extraFineCharge: l.extraFineCharge,
            fineDiscount: l.fineDiscount,
            makingChargesRupees: String(Number(l.makingCharges || 0)),
            stoneChargeRupees: String(Number(l.stoneChargeRupees || 0)),
            rupeeDiscount: String(Number(l.rupeeDiscount || 0)),
            deductExtraFromAdminStock: extraStockVal > 0,
            adjustmentReason: (l.adjustmentReason || "")
              .replace(/\|?\s*Extra Admin Stock:\s*-?[0-9.]+\s*g/gi, "")
              .replace(
                /\|?\s*Repair:\s*In\s*[0-9.]+\s*g\s*->\s*Out\s*[0-9.]+\s*g\s*\(Diff\s*[+-]?[0-9.]+\s*g\)/gi,
                ""
              )
              .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
              .trim(),
          };
        } else if (l.lineType === "MANUAL_SERVICE") {
          extraInr += Number(l.makingCharges || 0);
          if (l.description) extraDesc = l.description;
        }
      }
      setSelectedOrderLines(nextOrders);
      setAdditionalRupees(extraInr > 0 ? extraInr.toFixed(2) : "");
      setAdditionalRupeesNote(extraDesc);
    } else {
      const mLines: ManualLineDraft[] = (b.lines || []).map((l) => ({
        lineType: "MANUAL_SERVICE",
        description: l.description,
        photoUrl: l.photoUrlSnapshot || null,
        touchPercent: Number(l.touchSnapshot || 0) > 0 ? String(Number(l.touchSnapshot)) : "",
        grossWeight: Number(l.grossWeight || 0) > 0 ? String(l.grossWeight) : "",
        stoneWeight: Number(l.stoneWeight || 0) > 0 ? String(l.stoneWeight) : "",
        adWeight: Number(l.adKlWeight || 0) > 0 ? String(l.adKlWeight) : "",
        netWeight: Number(l.netWeight || 0) > 0 ? String(l.netWeight) : "",
        makingPercentagePoints:
          Number(l.makingPercentagePoints || 0) > 0
            ? String(Number(l.makingPercentagePoints))
            : "",
        extraFineCharge: l.extraFineCharge,
        fineDiscount: l.fineDiscount,
        makingChargesRupees: l.makingCharges,
        stoneChargeRupees: l.stoneChargeRupees,
        rupeeDiscount: l.rupeeDiscount,
        adjustmentReason: l.adjustmentReason || "",
      }));
      setManualLines(mLines.length > 0 ? mLines : manualLines);
      setAdditionalRupees("");
    }
    setActiveTab("new-bill");
  };

  useEffect(() => {
    if (!initialEditBillId || hasAutoEditedBillRef.current || bills.length === 0) return;
    const found = bills.find((b) => b.id === initialEditBillId && b.status === "POSTED");
    if (found) {
      hasAutoEditedBillRef.current = true;
      startEditPostedBill(found);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEditBillId, bills]);

  const handleBillSubmit = async (
    action: "SAVE_DRAFT" | "POST_BILL_AND_DELIVER" | "EDIT_POSTED_BILL"
  ) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const baseLines: unknown[] =
        billType === "ORDER_DELIVERY"
          ? Object.values(selectedOrderLines).map((draft) => {
              const baseWt =
                draft.baseWeightOption === "with_stones"
                  ? Number(draft.finishWeight || 0)
                  : Number(draft.netWeight || 0);
              const settingGhot = Math.max(0, Number(draft.settingGhotWeight || 0));
              const customStone = Number(draft.customStoneWeight || 0);
              const customAd = Number(draft.customAdWeight || 0);
              const customMeena = Number(draft.customMeenaWeight || 0);
              const finalBillingWt = Math.max(
                0,
                baseWt + settingGhot + customStone + customAd + customMeena
              );
              const ord = orders.find((o) => o.id === draft.orderId);
              const origNet = Number(ord?.netWeight || 0);
              const editedNet = Number(draft.netWeight || 0);
              const extraOverOrder = Math.max(
                0,
                Number((editedNet - origNet).toFixed(3))
              );
              const cleanedReason = (draft.adjustmentReason || "")
                .replace(/\|?\s*Setting Ghot:\s*\+?[0-9.]+\s*g/gi, "")
                .replace(/\|?\s*Meena:\s*[+-]?[0-9.]+\s*g/gi, "")
                .replace(/\|?\s*Extra Admin Stock:\s*-?[0-9.]+\s*g/gi, "")
                .replace(
                  /\|?\s*Repair:\s*In\s*[0-9.]+\s*g\s*->\s*Out\s*[0-9.]+\s*g\s*\(Diff\s*[+-]?[0-9.]+\s*g\)/gi,
                  ""
                )
                .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
                .trim();
              const reasonParts = [
                ...(cleanedReason ? [cleanedReason] : []),
                ...(settingGhot > 0 ? [`Setting Ghot: +${settingGhot.toFixed(3)}g`] : []),
                ...(customMeena !== 0
                  ? [`Meena: ${customMeena > 0 ? "+" : ""}${customMeena.toFixed(3)}g`]
                  : []),
              ];
              const combinedReason = reasonParts.join(" | ");
              const shouldDeductExtra =
                Boolean(draft.deductExtraFromAdminStock) && extraOverOrder > 0;
              return {
                ...draft,
                billingBasis: "MANUAL" as const,
                manualChargeableWeight: finalBillingWt.toFixed(3),
                customGrossWeight: baseWt.toFixed(3),
                customStoneWeight: customStone.toFixed(3),
                customAdWeight: customAd.toFixed(3),
                customNetWeight: finalBillingWt.toFixed(3),
                deductExtraFromAdminStock: shouldDeductExtra,
                extraAdminStockWeight: shouldDeductExtra
                  ? extraOverOrder.toFixed(3)
                  : "0",
                adjustmentReason: combinedReason,
              };
            })
          : manualLines.map((ml) => {
              const ghot = Math.max(0, Number(ml.settingGhotWeight || 0));
              const cleanedReason = (ml.adjustmentReason || "")
                .replace(/\|?\s*Setting Ghot:\s*\+?[0-9.]+\s*g/gi, "")
                .trim();
              const combinedReason =
                ghot > 0
                  ? cleanedReason
                    ? `${cleanedReason} | Setting Ghot: +${ghot.toFixed(3)}g`
                    : `Setting Ghot: +${ghot.toFixed(3)}g`
                  : cleanedReason;
              if (ml.isRepairing && ghot > 0) {
                const tPct = Number(ml.touchPercent || 100);
                const ghotFine = tPct > 0 ? (ghot * tPct) / 100 : ghot;
                return {
                  ...ml,
                  extraFineCharge: (
                    Number(ml.extraFineCharge || 0) + ghotFine
                  ).toFixed(4),
                  adjustmentReason: combinedReason,
                };
              }
              return {
                ...ml,
                adjustmentReason: combinedReason,
              };
            });

      if (billType === "ORDER_DELIVERY" && Number(additionalRupees || 0) > 0) {
        baseLines.push({
          lineType: "MANUAL_SERVICE",
          description: additionalRupeesNote.trim() || "Additional Charges",
          extraFineCharge: "0",
          fineDiscount: "0",
          makingChargesRupees: Number(additionalRupees).toFixed(2),
          stoneChargeRupees: "0",
          rupeeDiscount: "0",
        });
      }

      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          billId: action === "EDIT_POSTED_BILL" ? editingBillId : undefined,
          draftId: action === "EDIT_POSTED_BILL" ? undefined : draftId,
          customerId,
          billDate,
          billType,
          templateId: selectedTemplateId || undefined,
          notes: billNotes,
          adminMakingChargeRupees: Number(adminMakingCharge || 0),
          applyFineAdvance: applyFineAdvance && draftTotals.advUsed > 0,
          customAdvanceFineAmount:
            applyFineAdvance && draftTotals.advUsed > 0
              ? Math.min(draftTotals.availAdv, draftTotals.advUsed).toFixed(6)
              : "0",
          applyInrAdvance,
          lines: baseLines,
          idempotencyKey: `bill_${action}_${Date.now()}`,
        }),
      });
      const data = await safeParseJsonResponse<{
        error?: string;
        previewHtml?: string;
        billId?: string;
        billNumber?: string;
        totalFineGold?: string;
        totalCashRupees?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || "Billing action failed");

      setLivePreviewHtml(data.previewHtml || null);
      if (action === "SAVE_DRAFT") {
        setDraftId(data.billId);
        setSuccessMsg(`Saved draft ${data.billNumber}`);
      } else if (action === "EDIT_POSTED_BILL") {
        setEditingBillId(null);
        setEditingBillNumber(null);
        setSelectedOrderLines({});
        setAdminMakingCharge("");
        setAdditionalRupees("");
        setSuccessMsg(
          `Updated Bill ${data.billNumber} (${formatWeight3(data.totalFineGold)}g fine, ₹${data.totalCashRupees})`
        );
      } else {
        setDraftId(undefined);
        setSelectedOrderLines({});
        setAdminMakingCharge("");
        setAdditionalRupees("");
        setSuccessMsg(
          `Posted & Delivered Bill ${data.billNumber} (${formatWeight3(data.totalFineGold)}g fine, ₹${data.totalCashRupees})`
        );
      }
      await loadWorkspace(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Action failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordGoldReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RECEIVE_FINE_GOLD",
          customerId,
          amountReceived: goldAmountReceived,
          businessDate: goldDate,
          referenceNumber: goldRef,
          notes: goldNotes,
          allocationMode: goldAllocMode,
          idempotencyKey: `cgr_${Date.now()}`,
        }),
      });
      const data = await safeParseJsonResponse<{
        error?: string;
        receiptNumber?: string;
        totalFineWeight?: string;
        unallocatedFineWeight?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || "Failed to record fine gold receipt");
      setSuccessMsg(
        `Confirmed ${data.receiptNumber}: Credited ${data.totalFineWeight}g fine (unallocated advance: ${data.unallocatedFineWeight}g)`
      );
      setGoldAmountReceived("");
      setGoldRef("");
      setGoldNotes("");
      await loadWorkspace(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to record fine gold");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordCashReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RECORD_CASH_RECEIPT",
          customerId,
          businessDate: cashDate,
          amountRupees: cashAmount,
          paymentMode: cashMode,
          referenceNumber: cashRef,
          notes: cashNotes,
          allocationMode: cashAllocMode,
          idempotencyKey: `ccr_${Date.now()}`,
        }),
      });
      const data = await safeParseJsonResponse<{
        error?: string;
        receiptNumber?: string;
        amountRupees?: string;
        unallocatedRupees?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || "Failed to record cash receipt");
      setSuccessMsg(
        `Recorded ${data.receiptNumber}: ₹${data.amountRupees} (unallocated: ₹${data.unallocatedRupees})`
      );
      setCashAmount("");
      setCashRef("");
      setCashNotes("");
      await loadWorkspace(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to record cash");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelBill = async (bill: BillRow) => {
    const reason = window.prompt(
      `Cancel Bill ${bill.billNumber}? This creates a commercial credit note and releases paid allocations to customer credit without restoring delivered jewellery. Enter reason:`
    );
    if (!reason) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CANCEL_BILL",
          billId: bill.id,
          reason,
        }),
      });
      const data = await safeParseJsonResponse<{
        error?: string;
        creditNoteNumber?: string;
        releasedAllocations?: number;
      }>(res);
      if (!res.ok) throw new Error(data.error || "Cancellation failed");
      setSuccessMsg(
        `Bill ${bill.billNumber} cancelled (${data.creditNoteNumber}). Released ${data.releasedAllocations} allocation(s) to customer credit.`
      );
      await loadWorkspace(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Cancel failed");
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SAVE_TEMPLATE",
          template: {
            id: tplId || undefined,
            name: tplName,
            businessName: tplBizName,
            contactInfo: tplContact,
            logoUrl: tplLogoUrl || null,
            headerText: tplHeaderText || null,
            footerText: tplFooterText || null,
            signatureUrl: tplSigUrl || null,
            showPhotoColumn: tplShowPhoto,
            visibleColumns: tplVisibleCols,
            fontSizePx: tplFontSize,
            paperSize: tplPaperSize,
            notesAndTerms: tplNotesTerms || null,
            isDefault: tplIsDefault,
          },
        }),
      });
      const data = await safeParseJsonResponse<{
        error?: string;
        previewHtml?: string;
        billId?: string;
        billNumber?: string;
        totalFineGold?: string;
        totalCashRupees?: string;
      }>(res);
      if (!res.ok) throw new Error(data.error || "Failed to save template");
      setSuccessMsg("Saved bill template");
      await loadWorkspace(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save template failed");
    }
  };

  const ensureBillPreviewHtml = async (b: BillRow): Promise<BillRow> => {
    if (b.previewHtml) return b;
    try {
      const res = await fetch(
        `/api/billing?previewBillId=${encodeURIComponent(b.id)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (res.ok && data?.ok && data.previewHtml) {
        const html = String(data.previewHtml);
        setBills((prev) =>
          prev.map((row) =>
            row.id === b.id ? { ...row, previewHtml: html } : row
          )
        );
        return { ...b, previewHtml: html };
      }
    } catch {
      // fall back to summary PDF if preview fetch fails
    }
    return b;
  };

  const openInspectBill = async (b: BillRow) => {
    setInspectBill(b);
    if (b.previewHtml) return;
    setLoadingInspectPreview(true);
    try {
      const loaded = await ensureBillPreviewHtml(b);
      setInspectBill((curr) => (curr?.id === loaded.id ? loaded : curr));
    } finally {
      setLoadingInspectPreview(false);
    }
  };

  const renderBillToCanvas = async (b: BillRow): Promise<HTMLCanvasElement | null> => {
    if (typeof document === "undefined") return null;
    const readyBill = await ensureBillPreviewHtml(b);
    if (!readyBill.previewHtml) return null;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.left = "-9999px";
    iframe.style.top = "0";
    iframe.style.width = "800px";
    iframe.style.height = "1200px";
    iframe.style.border = "0";
    document.body.appendChild(iframe);

    try {
      const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!iframeDoc) return null;
      iframeDoc.open();
      iframeDoc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <base href="${window.location.origin}/" />
  <style>
    *, *::before, *::after {
      box-sizing: border-box;
      border-color: #e2e8f0;
      outline-color: transparent;
    }
    html, body {
      margin: 0;
      padding: 0;
      background-color: #ffffff;
      color: #0f172a;
      font-family: Arial, sans-serif;
    }
  </style>
</head>
<body>
  <div id="invoice-root" style="display:inline-block;background:#ffffff;">${readyBill.previewHtml}</div>
</body>
</html>`);
      iframeDoc.close();

      const rootEl = iframeDoc.getElementById("invoice-root") as HTMLElement;
      const imgs = Array.from(rootEl.querySelectorAll("img"));
      await Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((resolve) => {
              if (img.complete && img.naturalHeight !== 0) {
                resolve();
                return;
              }
              img.onload = () => resolve();
              img.onerror = () => resolve();
            })
        )
      );

      const targetEl = (rootEl.firstElementChild as HTMLElement) || rootEl;
      return await html2canvas(targetEl, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: "#ffffff",
        windowWidth: 800,
      });
    } finally {
      document.body.removeChild(iframe);
    }
  };

  const buildBillPdfBlob = async (b: BillRow): Promise<Blob> => {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const canvas = await renderBillToCanvas(b);
    if (canvas) {
      const imgData = canvas.toDataURL("image/png");
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 24;
      const usableWidth = pageWidth - margin * 2;
      const renderedHeight = (canvas.height * usableWidth) / canvas.width;
      doc.addImage(imgData, "PNG", margin, margin, usableWidth, renderedHeight);
      return doc.output("blob");
    }

    doc.setFontSize(15);
    doc.text(`AM Jewellery — Bill ${b.billNumber}`, 40, 50);
    doc.setFontSize(10);
    doc.text(`Date: ${b.billDate}   Status: ${b.status}   Settlement: ${b.settlementStatus}`, 40, 72);
    doc.text(`Customer: ${b.customerName}`, 40, 90);
    doc.text(`Total Fine Gold Charge: ${b.totalFineGold} g fine`, 40, 118);
    doc.text(`Total Cash / Making Charge: INR ${b.totalCashRupees}`, 40, 136);
    doc.text(`Outstanding Fine: ${b.fineOutstanding} g   Outstanding INR: ${b.inrOutstanding}`, 40, 154);
    if (b.creditNoteNumber) {
      doc.text(`Credit Note: ${b.creditNoteNumber}`, 40, 174);
    }
    return doc.output("blob");
  };

  const handleDownloadBillPdf = async (b: BillRow) => {
    const blob = await buildBillPdfBlob(b);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${b.billNumber}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        const idx = result.indexOf(",");
        resolve(idx >= 0 ? result.slice(idx + 1) : result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

  const sendBillDirectlyToCustomerWhatsApp = useCallback(
    async (b: BillRow) => {
      setErrorMsg(null);
      setSuccessMsg(null);
      setWaFallbackLink(null);

      const cust = customerSummaries.find(
        (c) =>
          c.customerId === b.customerId ||
          c.name.toLowerCase() === b.customerName.toLowerCase()
      );
      const rawPhone = (cust?.phone || "").replace(/[^0-9]/g, "");
      if (!rawPhone || rawPhone.length < 10) {
        setErrorMsg(
          `Customer "${b.customerName}" does not have a valid 10-digit WhatsApp phone number saved in Customers & Karigars.`
        );
        return;
      }

      const waDigits = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
      // Open synchronously on click WITHOUT noopener,noreferrer so we can assign waWin.location.href after creating the share link
      const waWin = window.open("about:blank", "_blank");

      // Create a public shareable bill link (which includes Print / Save PDF)
      let shareUrl: string | null = null;
      try {
        const tokenRes = await fetch("/api/billing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "CREATE_SHARE_TOKEN", billId: b.id }),
        });
        if (tokenRes.ok) {
          const tokenData = await tokenRes.json().catch(() => null);
          if (tokenData?.shareToken?.url) {
            shareUrl = String(tokenData.shareToken.url);
          }
        }
      } catch {
        // Non-fatal: still send WhatsApp summary even if share token request fails
      }

      const baseLines = [
        `*AM Jewellery — Bill ${b.billNumber}* (${b.billDate})`,
        `Customer: ${b.customerName}`,
        `Total Fine Gold: ${formatWeight3(b.totalFineGold)} g`,
        ...(Number(b.fineOutstanding || 0) > 0
          ? [`Pending Fine Gold: ${formatWeight3(b.fineOutstanding)} g`]
          : []),
        ...(Number(b.totalCashRupees || 0) > 0
          ? [`Cash / Making: ₹${Number(b.totalCashRupees).toFixed(2)}`]
          : []),
        ...(shareUrl ? [`View / Download Bill PDF: ${shareUrl}`] : []),
      ];
      const waUrl = buildWhatsAppSendUrl(rawPhone, baseLines.join("\n"));

      if (waWin && !waWin.closed) {
        waWin.location.href = waUrl;
      }
      setWaFallbackLink({
        url: waUrl,
        label: `Open WhatsApp Chat for ${b.customerName} (${waDigits}) →`,
      });

      // Download the PDF locally AND copy the rendered bill image to clipboard so the user can Ctrl+V paste or attach the PDF in Chrome WhatsApp Web
      let copiedImageToClipboard = false;
      try {
        const canvas = await renderBillToCanvas(b);
        if (canvas && navigator.clipboard && typeof ClipboardItem !== "undefined") {
          const pngBlob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((blob) => resolve(blob), "image/png")
          );
          if (pngBlob) {
            await navigator.clipboard.write([
              new ClipboardItem({ "image/png": pngBlob }),
            ]);
            copiedImageToClipboard = true;
          }
        }
      } catch {
        // Clipboard image copy may be blocked if focus moved to WhatsApp tab; PDF download still runs
      }

      try {
        await handleDownloadBillPdf(b);
      } catch {
        // Non-fatal
      }

      setSuccessMsg(
        waWin
          ? `Opened WhatsApp Web for ${b.customerName} (${waDigits}) with the Bill Link${copiedImageToClipboard ? " and copied Bill image to clipboard (press Ctrl+V in WhatsApp to attach, or attach the downloaded PDF)" : ` and downloaded ${b.billNumber}.pdf`}. Press Enter in WhatsApp Web to send!`
          : `Popup blocked by browser — click the green "Open WhatsApp Chat" button below to open ${b.customerName}'s chat.`
      );
      setShareModalBill(null);
    },
    [customerSummaries, handleDownloadBillPdf, renderBillToCanvas]
  );

  // Poll WhatsApp status while QR modal is open or connecting, and auto-send pending bill once connected
  useEffect(() => {
    if (!waQrModalOpen && waState.status !== "connecting" && waState.status !== "qr") {
      return;
    }
    const timer = setInterval(async () => {
      const latest = await refreshWaStatus();
      if (latest?.isReady) {
        setWaQrModalOpen(false);
        if (pendingWaBill) {
          const billToSend = pendingWaBill;
          setPendingWaBill(null);
          void sendBillDirectlyToCustomerWhatsApp(billToSend);
        }
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [waQrModalOpen, waState.status, pendingWaBill, refreshWaStatus, sendBillDirectlyToCustomerWhatsApp]);

  const handleOpenWhatsAppShare = async (b: BillRow) => {
    setErrorMsg(null);
    setShareStatusNote(null);
    await sendBillDirectlyToCustomerWhatsApp(b);
  };

  const handleNativeFileShare = async () => {
    if (!shareModalBill) return;
    await sendBillDirectlyToCustomerWhatsApp(shareModalBill);
  };

  const handleManualAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualAllocBillId || !manualAllocReceiptKey || !manualAllocAmount) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    const [kind, rId] = manualAllocReceiptKey.split(":");
    const res = await fetch("/api/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "ALLOCATE_PAYMENT",
        customerId,
        allocations: [
          kind === "GOLD"
            ? { billId: manualAllocBillId, goldReceiptId: rId, allocatedFineWeight: manualAllocAmount }
            : { billId: manualAllocBillId, cashReceiptId: rId, allocatedRupees: manualAllocAmount },
        ],
        idempotencyKey: `ui_alloc_${Date.now()}`,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || "Allocation failed");
    } else {
      setManualAllocAmount("");
      setSuccessMsg("Allocated payment to bill.");
      await loadWorkspace(true);
    }
  };

  const handleUndoAllocation = async (allocationId: string) => {
    const reason = window.prompt("Reason for undoing allocation:");
    if (!reason) return;
    const res = await fetch("/api/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "UNDO_ALLOCATION", allocationId, reason }),
    });
    const data = await res.json();
    if (!res.ok) setErrorMsg(data.error || "Undo failed");
    else {
      setSuccessMsg("Allocation undone.");
      await loadWorkspace(true);
    }
  };

  const handleReverseGoldReceipt = async (receiptId: string) => {
    const reason = window.prompt("Reason for reversing Gold Receipt:");
    if (!reason) return;
    const res = await fetch("/api/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "REVERSE_GOLD_RECEIPT", receiptId, reason }),
    });
    const data = await res.json();
    if (!res.ok) setErrorMsg(data.error || "Reversal failed");
    else {
      setSuccessMsg("Gold receipt reversed.");
      await loadWorkspace(true);
    }
  };

  const handleReverseCashReceipt = async (receiptId: string) => {
    const reason = window.prompt("Reason for reversing Cash Receipt:");
    if (!reason) return;
    const res = await fetch("/api/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "REVERSE_CASH_RECEIPT", receiptId, reason }),
    });
    const data = await res.json();
    if (!res.ok) setErrorMsg(data.error || "Reversal failed");
    else {
      setSuccessMsg("Cash receipt reversed.");
      await loadWorkspace(true);
    }
  };

  const handleOpenConsolidatedStatement = async () => {
    if (!customerId) return;
    setErrorMsg(null);
    const res = await fetch("/api/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CONSOLIDATED_STATEMENT", customerId }),
    });
    const data = await res.json();
    if (!res.ok) setErrorMsg(data.error || "Failed to load statement");
    else setConsolidatedStmt(data.statement);
  };

  if (!actor) {
    return <div className="p-6 text-xs text-slate-600">Loading billing workspace...</div>;
  }

  return (
    <AppShell actor={actor}>
      <div className="p-4 space-y-4 max-w-[1440px] mx-auto print:hidden">
        {/* Header & Customer Selector */}
        <div className="bg-white border border-slate-300 rounded-xs p-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Billing &amp; Customer Settlement
            </h1>
            <p className="text-[11px] text-slate-600">
              Fine gold and INR balances are tracked separately. Posting delivers finished goods; production and karigar recovery remain independent.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={async () => {
                setWaQrModalOpen(true);
                if (!waState.isReady) {
                  const res = await fetch("/api/whatsapp", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "CONNECT" }),
                  });
                  if (res.ok) setWaState(await res.json());
                } else {
                  await refreshWaStatus();
                }
              }}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-xs border flex items-center gap-1.5 cursor-pointer ${
                waState.isReady
                  ? "bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                  : "bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100"
              }`}
              title="Link your WhatsApp once to send Bill PDFs directly to customer numbers"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  waState.isReady ? "bg-emerald-600" : "bg-amber-500 animate-pulse"
                }`}
              />
              {waState.isReady
                ? `WhatsApp PDF Sender: Connected${waState.connectedUser ? ` (${waState.connectedUser})` : ""}`
                : "Link WhatsApp (Direct PDF Sender)"}
            </button>
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-slate-700">Customer:</label>
              <div className="min-w-[240px]">
                <SearchableSelect
                  value={customerId}
                  onChange={(val) => {
                    setCustomerId(val);
                    setSelectedOrderLines({});
                    setDraftId(undefined);
                  }}
                  emptyOptionLabel="-- All Customers --"
                  searchPlaceholder="Type customer name or code (e.g. suvam)..."
                  options={customerSummaries.map((c) => ({
                    value: c.customerId,
                    label: c.name,
                    sublabel: c.customerCode,
                    searchText: c.phone || "",
                  }))}
                />
              </div>
              {customerId && (
                <Link
                  href={`/customers/${customerId}`}
                  className="px-2.5 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-xs"
                >
                  Customer Profile →
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Customer Balance Strip */}
        {activeCustomer && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-300 rounded-xs p-2.5">
              <div className="text-[11px] text-slate-500 font-semibold">Fine Gold Owed</div>
              <div className="text-base font-bold font-mono tabular-nums text-red-700">
                {formatWeight3(activeCustomer.fineOwed)} g
              </div>
            </div>
            <div className="bg-white border border-slate-300 rounded-xs p-2.5">
              <div className="text-[11px] text-slate-500 font-semibold">Fine Gold Advance / Credit</div>
              <div className="text-base font-bold font-mono tabular-nums text-emerald-700">
                {formatWeight3(activeCustomer.fineAdvance)} g
              </div>
            </div>
            <div className="bg-white border border-slate-300 rounded-xs p-2.5">
              <div className="text-[11px] text-slate-500 font-semibold">INR Owed</div>
              <div className="text-base font-bold font-mono tabular-nums text-red-700">
                ₹{Number(activeCustomer.inrOwed).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-white border border-slate-300 rounded-xs p-2.5">
              <div className="text-[11px] text-slate-500 font-semibold">INR Advance / Credit</div>
              <div className="text-base font-bold font-mono tabular-nums text-emerald-700">
                ₹{Number(activeCustomer.inrAdvance).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="bg-red-50 border border-red-300 text-red-800 px-3 py-2 rounded-xs text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="bg-emerald-50 border border-emerald-300 text-emerald-800 px-3 py-2 rounded-xs text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-slate-300">
          {(
            [
              ["new-bill", "Create Bill & Deliver"],
              ["bills", `Bills & History (${bills.length})`],
              ["collections", "Receive Gold & Cash"],
              ["templates", "Bill Templates"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`px-3 py-2 text-xs font-semibold border-t border-l border-r rounded-t-xs cursor-pointer ${
                activeTab === id
                  ? "bg-white border-slate-300 text-blue-700 -mb-px pb-2.5"
                  : "bg-slate-100 border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* TAB 1: CREATE BILL & DELIVER */}
        {activeTab === "new-bill" && (
          <div className="space-y-4">
            <div className="bg-white border border-slate-300 rounded-xs p-3 flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Bill Type:</span>
                <select
                  value={
                    billType === "MANUAL_COMMERCIAL" &&
                    manualLines.some((m) => m.isRepairing)
                      ? "REPAIRING"
                      : billType
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "REPAIRING") {
                      setBillType("MANUAL_COMMERCIAL");
                      if (!manualLines.some((m) => m.isRepairing)) {
                        setManualLines([
                          {
                            lineType: "MANUAL_FINE_CHARGE",
                            description: "Repairing",
                            isRepairing: true,
                            touchPercent: "100",
                            repairInWeight: "",
                            repairOutWeight: "",
                            repairMakingFine: "",
                            extraFineCharge: "0",
                            fineDiscount: "0",
                            makingChargesRupees: "0",
                            stoneChargeRupees: "0",
                            rupeeDiscount: "0",
                            adjustmentReason: "",
                          },
                        ]);
                      }
                    } else {
                      setBillType(val as "ORDER_DELIVERY" | "MANUAL_COMMERCIAL");
                      if (
                        val === "MANUAL_COMMERCIAL" &&
                        manualLines.length === 1 &&
                        manualLines[0].isRepairing &&
                        !manualLines[0].repairInWeight &&
                        !manualLines[0].repairOutWeight
                      ) {
                        setManualLines([
                          {
                            lineType: "MANUAL_SERVICE",
                            description: "",
                            extraFineCharge: "0",
                            fineDiscount: "0",
                            makingChargesRupees: "0",
                            stoneChargeRupees: "0",
                            rupeeDiscount: "0",
                            adjustmentReason: "",
                          },
                        ]);
                      }
                    }
                  }}
                  className="px-2 py-1 border border-slate-300 rounded-xs"
                >
                  <option value="ORDER_DELIVERY">Completed Orders Delivery Bill</option>
                  <option value="REPAIRING">Repairing Bill (Weight In / Out &amp; Making)</option>
                  <option value="MANUAL_COMMERCIAL">Direct / Manual Bill</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Bill Date:</span>
                <input
                  type="date"
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  className="px-2 py-1 border border-slate-300 rounded-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Template:</span>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  className="px-2 py-1 border border-slate-300 rounded-xs"
                >
                  <option value="">Default (V1 Classic)</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-3 ml-auto">
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyFineAdvance}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setApplyFineAdvance(checked);
                      if (checked) {
                        setAdvanceManuallyEdited(false);
                      }
                    }}
                  />
                  <span>Apply Fine Advance</span>
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyInrAdvance}
                    onChange={(e) => setApplyInrAdvance(e.target.checked)}
                  />
                  <span>Apply INR Advance</span>
                </label>
              </div>
            </div>

            {billType === "ORDER_DELIVERY" ? (() => {
              const eligibleOrders = orders.filter((o) => o.eligibility === "ELIGIBLE");
              const q = orderSearch.trim();
              const baseList = orderFilterMode === "ELIGIBLE" ? eligibleOrders : orders;
              const filteredOrders = q
                ? smartFilterAndRank(baseList, q, (o) => [
                    { text: o.bagNumber, weight: 1.5 },
                    { text: o.orderName, weight: 1.3 },
                    { text: o.purityLabel, weight: 0.9 },
                  ])
                : baseList;
              const selectedCount = Object.keys(selectedOrderLines).length;

              return (
              <div className="bg-white border border-slate-300 rounded-xs overflow-hidden">
                <div className="p-2.5 bg-slate-100 border-b border-slate-300 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      1. Select Completed Orders ({customerId ? activeCustomer?.name : "Select a customer above"})
                    </span>
                    <div className="inline-flex rounded-xs border border-slate-300 overflow-hidden text-[11px]">
                      <button
                        type="button"
                        onClick={() => setOrderFilterMode("ELIGIBLE")}
                        className={`px-2 py-0.5 font-semibold cursor-pointer ${
                          orderFilterMode === "ELIGIBLE"
                            ? "bg-emerald-700 text-white"
                            : "bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        Ready to Bill ({eligibleOrders.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrderFilterMode("ALL")}
                        className={`px-2 py-0.5 font-semibold border-l border-slate-300 cursor-pointer ${
                          orderFilterMode === "ALL"
                            ? "bg-slate-800 text-white"
                            : "bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        All Orders ({orders.length})
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      data-page-search="true"
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="Search Bag # or Name..."
                      className="px-2 py-1 text-xs bg-white border border-slate-300 rounded-xs w-44"
                    />
                    {eligibleOrders.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allSelected = eligibleOrders.every((o) => Boolean(selectedOrderLines[o.id]));
                          if (allSelected) {
                            setSelectedOrderLines({});
                          } else {
                            for (const o of eligibleOrders) {
                              if (!selectedOrderLines[o.id]) toggleOrderSelection(o);
                            }
                          }
                        }}
                        className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xs cursor-pointer"
                      >
                        {eligibleOrders.every((o) => Boolean(selectedOrderLines[o.id]))
                          ? "Clear All"
                          : `Select All Ready (${eligibleOrders.length})`}
                      </button>
                    )}
                    {selectedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          document
                            .getElementById("billing-summary-section")
                            ?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }}
                        className="px-2.5 py-1 text-[11px] font-bold bg-indigo-700 hover:bg-indigo-800 text-white rounded-xs cursor-pointer"
                      >
                        {selectedCount} Selected • Jump to Summary ↓
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-[340px] overflow-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50 shadow-2xs">
                    <tr className="bg-slate-50 border-b border-slate-300 text-slate-700">
                      <th className="p-2 text-center w-8">Sel</th>
                      <th className="p-2 text-left">Bag #</th>
                      <th className="p-2 text-left">Photo</th>
                      <th className="p-2 text-left">Order Name</th>
                      <th className="p-2 text-left">Completed</th>
                      <th className="p-2 text-right">Gross (g)</th>
                      <th className="p-2 text-right">Stone (g)</th>
                      <th className="p-2 text-right">Net Metal (g)</th>
                      <th className="p-2 text-right">Touch</th>
                      <th className="p-2 text-left">Eligibility</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="p-4 text-center text-slate-500">
                          {orders.length === 0
                            ? "No orders found for this customer."
                            : orderFilterMode === "ELIGIBLE" && eligibleOrders.length === 0
                            ? "No ready-to-bill orders. Click 'All Orders' to inspect previous orders."
                            : "No orders match your search."}
                        </td>
                      </tr>
                    ) : (
                      filteredOrders.map((ord) => {
                        const checked = Boolean(selectedOrderLines[ord.id]);
                        return (
                          <tr
                            key={ord.id}
                            className={`border-b border-slate-200 ${
                              ord.eligibility !== "ELIGIBLE" ? "bg-slate-50 text-slate-400" : "hover:bg-blue-50/40"
                            }`}
                          >
                            <td className="p-2 text-center">
                              <input
                                type="checkbox"
                                disabled={ord.eligibility !== "ELIGIBLE"}
                                checked={checked}
                                onChange={() => toggleOrderSelection(ord)}
                              />
                            </td>
                            <td className="p-2 font-mono font-semibold text-slate-800">
                              #{ord.bagNumber}
                            </td>
                            <td className="p-2">
                              {ord.photoUrl ? (
                                <img
                                  src={ord.photoUrl}
                                  alt={ord.orderName}
                                  className="w-7 h-7 object-cover border border-slate-300 rounded-xs"
                                />
                              ) : (
                                <span className="text-[10px] text-slate-400">—</span>
                              )}
                            </td>
                            <td className="p-2 font-semibold">{ord.orderName}</td>
                            <td className="p-2 font-mono text-[11px]">
                              {ord.completedAt ? ord.completedAt.slice(0, 10) : "—"}
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums">{ord.grossWeight}</td>
                            <td className="p-2 text-right font-mono tabular-nums">{ord.stoneWeight}</td>
                            <td className="p-2 text-right font-mono tabular-nums font-semibold">
                              {ord.netWeight}
                            </td>
                            <td className="p-2 text-right font-mono">{ord.touchPercent}%</td>
                            <td className="p-2">
                              <span
                                className={`px-1.5 py-0.5 text-[10px] font-semibold rounded-xs border ${
                                  ord.eligibility === "ELIGIBLE"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                                    : "bg-slate-100 text-slate-600 border-slate-300"
                                }`}
                              >
                                {ord.ineligibleReason}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                </div>
              </div>
              );
            })() : (
              <div className="bg-white border border-slate-300 rounded-xs p-3 space-y-2">
                <div className="flex justify-between items-center gap-2 flex-wrap">
                  <div className="text-xs font-bold text-slate-800">
                    Direct / Repairing Bill Lines
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setManualLines((p) => [
                          ...p,
                          {
                            lineType: "MANUAL_FINE_CHARGE",
                            description: "Repairing",
                            isRepairing: true,
                            touchPercent: "100",
                            repairInWeight: "",
                            repairOutWeight: "",
                            repairMakingFine: "",
                            extraFineCharge: "0",
                            fineDiscount: "0",
                            makingChargesRupees: "0",
                            stoneChargeRupees: "0",
                            rupeeDiscount: "0",
                            adjustmentReason: "",
                          },
                        ])
                      }
                      className="px-2.5 py-1 text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 rounded-xs flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Repairing Item
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setManualLines((p) => [
                          ...p,
                          {
                            lineType: "MANUAL_SERVICE",
                            description: "",
                            extraFineCharge: "0",
                            fineDiscount: "0",
                            makingChargesRupees: "0",
                            stoneChargeRupees: "0",
                            rupeeDiscount: "0",
                            adjustmentReason: "",
                          },
                        ])
                      }
                      className="px-2 py-1 text-xs bg-slate-100 border border-slate-300 rounded-xs flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Line
                    </button>
                  </div>
                </div>
                {manualLines.map((ml, idx) => {
                  const hasWeights =
                    Number(ml.touchPercent || 0) > 0 ||
                    Number(ml.grossWeight || 0) > 0 ||
                    Number(ml.netWeight || 0) > 0;
                  return (
                  <div key={idx} className="space-y-2 border-t border-slate-200 pt-2 text-xs">
                    <div className="grid grid-cols-12 gap-2 items-center">
                      <select
                        value={ml.lineType}
                        onChange={(e) => {
                          const copy = [...manualLines];
                          copy[idx].lineType = e.target.value as ManualLineDraft["lineType"];
                          setManualLines(copy);
                        }}
                        className="col-span-2 px-1.5 py-1 border border-slate-300 rounded-xs"
                      >
                        <option value="MANUAL_SERVICE">Direct / Service</option>
                        <option value="MANUAL_FINE_CHARGE">Fine Charge (g)</option>
                        <option value="MANUAL_STONE_INR">Stone (INR)</option>
                        <option value="MANUAL_DISCOUNT">Discount</option>
                      </select>
                      <input
                        type="text"
                        placeholder="Item / Description"
                        value={ml.description}
                        onChange={(e) => {
                          const copy = [...manualLines];
                          copy[idx].description = e.target.value;
                          setManualLines(copy);
                        }}
                        className="col-span-3 px-2 py-1 border border-slate-300 rounded-xs font-medium"
                      />
                      <input
                        type="number"
                        step="0.001"
                        placeholder="Fine +g"
                        value={ml.extraFineCharge}
                        onChange={(e) => {
                          const copy = [...manualLines];
                          copy[idx].extraFineCharge = e.target.value;
                          setManualLines(copy);
                        }}
                        className="col-span-1 px-1.5 py-1 border border-slate-300 rounded-xs font-mono"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="INR +"
                        value={ml.makingChargesRupees}
                        onChange={(e) => {
                          const copy = [...manualLines];
                          copy[idx].makingChargesRupees = e.target.value;
                          setManualLines(copy);
                        }}
                        className="col-span-2 px-1.5 py-1 border border-slate-300 rounded-xs font-mono"
                      />
                      <input
                        type="text"
                        placeholder="Reason (required for discounts)"
                        value={ml.adjustmentReason}
                        onChange={(e) => {
                          const copy = [...manualLines];
                          copy[idx].adjustmentReason = e.target.value;
                          setManualLines(copy);
                        }}
                        className="col-span-3 px-2 py-1 border border-slate-300 rounded-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setManualLines((p) => p.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-600 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {ml.isRepairing ? (
                      (() => {
                        const inW = Number(ml.repairInWeight || 0);
                        const outW = Number(ml.repairOutWeight || 0);
                        const diffW = outW - inW;
                        const tPct = Number(ml.touchPercent || 100);
                        const ghotW = Math.max(0, Number(ml.settingGhotWeight || 0));
                        const ghotFine = tPct > 0 ? (ghotW * tPct) / 100 : ghotW;
                        const metalFine = tPct > 0 ? (diffW * tPct) / 100 : diffW;
                        const mkFine = Math.max(0, Number(ml.repairMakingFine || 0));
                        const netRepairFine = metalFine + ghotFine + mkFine;
                        return (
                          <div className="bg-amber-50/50 p-2.5 rounded-xs border border-amber-200 space-y-2">
                            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-700">
                                  Touch % (100 = Direct Fine)
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={ml.touchPercent ?? "100"}
                                  onChange={(e) => {
                                    const copy = [...manualLines];
                                    copy[idx].touchPercent = e.target.value;
                                    setManualLines(copy);
                                  }}
                                  className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-700">
                                  Weight In (g)
                                </label>
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  placeholder="30.000"
                                  value={ml.repairInWeight || ""}
                                  onChange={(e) => {
                                    const copy = [...manualLines];
                                    copy[idx].repairInWeight = e.target.value;
                                    setManualLines(copy);
                                  }}
                                  className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-700">
                                  Weight Out (g)
                                </label>
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  placeholder="29.500 / 30.500"
                                  value={ml.repairOutWeight || ""}
                                  onChange={(e) => {
                                    const copy = [...manualLines];
                                    copy[idx].repairOutWeight = e.target.value;
                                    setManualLines(copy);
                                  }}
                                  className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-indigo-800">
                                  + Setting Ghot (g)
                                </label>
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  placeholder="0.000"
                                  value={ml.settingGhotWeight || ""}
                                  onChange={(e) => {
                                    const copy = [...manualLines];
                                    const raw = e.target.value;
                                    copy[idx].settingGhotWeight = Number(raw) < 0 ? "0" : raw;
                                    setManualLines(copy);
                                  }}
                                  className="w-full px-1.5 py-1 border border-indigo-300 rounded-xs font-mono bg-indigo-50/30"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-700">
                                  Making Charge (Fine g, opt.)
                                </label>
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  placeholder="0.050"
                                  value={ml.repairMakingFine || ""}
                                  onChange={(e) => {
                                    const copy = [...manualLines];
                                    copy[idx].repairMakingFine = e.target.value;
                                    setManualLines(copy);
                                  }}
                                  className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                                />
                              </div>
                              <div className="flex flex-col justify-end text-[11px] font-mono">
                                <span className="text-slate-500 text-[10px] font-sans">
                                  Net Bill (Fine):
                                </span>
                                <span
                                  className={`font-bold ${
                                    netRepairFine < 0
                                      ? "text-emerald-700"
                                      : "text-amber-900"
                                  }`}
                                >
                                  {netRepairFine >= 0 ? "+" : ""}
                                  {netRepairFine.toFixed(3)} g
                                </span>
                              </div>
                            </div>
                            <div className="text-[11px] text-slate-600">
                              {diffW < 0 ? (
                                <span>
                                  Repairing Loss:{" "}
                                  <strong className="font-mono text-red-700">
                                    {diffW.toFixed(3)}g
                                  </strong>{" "}
                                  ({metalFine.toFixed(3)}g fine)
                                  {mkFine > 0
                                    ? ` + Making +${mkFine.toFixed(3)}g fine`
                                    : ""}{" "}
                                  → Customer credit/reduction{" "}
                                  <strong className="font-mono">
                                    {netRepairFine.toFixed(3)}g
                                  </strong>{" "}
                                  (Admin locker stock unchanged)
                                </span>
                              ) : diffW > 0 ? (
                                <span>
                                  Extra Metal Added:{" "}
                                  <strong className="font-mono text-blue-700">
                                    +{diffW.toFixed(3)}g
                                  </strong>{" "}
                                  (+{metalFine.toFixed(3)}g fine, deducts from{" "}
                                  {tPct}% Admin Locker)
                                  {mkFine > 0
                                    ? ` + Making +${mkFine.toFixed(3)}g fine`
                                    : ""}{" "}
                                  → Customer owes{" "}
                                  <strong className="font-mono">
                                    +{netRepairFine.toFixed(3)}g
                                  </strong>
                                </span>
                              ) : (
                                <span>
                                  No weight change (0.000g)
                                  {mkFine > 0
                                    ? ` + Making +${mkFine.toFixed(3)}g fine`
                                    : ""}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                    (hasWeights || billType === "MANUAL_COMMERCIAL") && (
                      <div className="grid grid-cols-2 sm:grid-cols-7 gap-2 bg-slate-50 p-2 rounded-xs border border-slate-200">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600">Touch %</label>
                          <input
                            type="number"
                            step="0.01"
                            value={ml.touchPercent || ""}
                            onChange={(e) => {
                              const copy = [...manualLines];
                              copy[idx].touchPercent = e.target.value;
                              setManualLines(copy);
                            }}
                            placeholder="92"
                            className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600">Gross Wt (g)</label>
                          <input
                            type="number"
                            step="0.001"
                            value={ml.grossWeight || ""}
                            onChange={(e) => {
                              const copy = [...manualLines];
                              copy[idx].grossWeight = e.target.value;
                              const g = Number(e.target.value || 0);
                              const ghot = Math.max(0, Number(copy[idx].settingGhotWeight || 0));
                              const s = Number(copy[idx].stoneWeight || 0);
                              const a = Number(copy[idx].adWeight || 0);
                              copy[idx].netWeight = Math.max(0, g + ghot - s - a).toFixed(3);
                              setManualLines(copy);
                            }}
                            className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-indigo-800">+ Setting Ghot (g)</label>
                          <input
                            type="number"
                            step="0.001"
                            min="0"
                            placeholder="0"
                            value={ml.settingGhotWeight || ""}
                            onChange={(e) => {
                              const copy = [...manualLines];
                              const raw = e.target.value;
                              const ghot = Math.max(0, Number(raw || 0));
                              copy[idx].settingGhotWeight = Number(raw) < 0 ? "0" : raw;
                              const g = Number(copy[idx].grossWeight || 0);
                              const s = Number(copy[idx].stoneWeight || 0);
                              const a = Number(copy[idx].adWeight || 0);
                              copy[idx].netWeight = Math.max(0, g + ghot - s - a).toFixed(3);
                              setManualLines(copy);
                            }}
                            className="w-full px-1.5 py-1 border border-indigo-300 rounded-xs font-mono bg-indigo-50/30"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600">Stone Wt (g)</label>
                          <input
                            type="number"
                            step="0.001"
                            value={ml.stoneWeight || ""}
                            onChange={(e) => {
                              const copy = [...manualLines];
                              copy[idx].stoneWeight = e.target.value;
                              const g = Number(copy[idx].grossWeight || 0);
                              const ghot = Math.max(0, Number(copy[idx].settingGhotWeight || 0));
                              const s = Number(e.target.value || 0);
                              const a = Number(copy[idx].adWeight || 0);
                              copy[idx].netWeight = Math.max(0, g + ghot - s - a).toFixed(3);
                              setManualLines(copy);
                            }}
                            className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600">AD Wt (g)</label>
                          <input
                            type="number"
                            step="0.001"
                            value={ml.adWeight || ""}
                            onChange={(e) => {
                              const copy = [...manualLines];
                              copy[idx].adWeight = e.target.value;
                              const g = Number(copy[idx].grossWeight || 0);
                              const ghot = Math.max(0, Number(copy[idx].settingGhotWeight || 0));
                              const s = Number(copy[idx].stoneWeight || 0);
                              const a = Number(e.target.value || 0);
                              copy[idx].netWeight = Math.max(0, g + ghot - s - a).toFixed(3);
                              setManualLines(copy);
                            }}
                            className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600">Net Wt (g)</label>
                          <input
                            type="number"
                            step="0.001"
                            value={ml.netWeight || ""}
                            onChange={(e) => {
                              const copy = [...manualLines];
                              copy[idx].netWeight = e.target.value;
                              setManualLines(copy);
                            }}
                            className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600">Wastage %</label>
                          <input
                            type="number"
                            step="0.1"
                            value={ml.makingPercentagePoints || ""}
                            onChange={(e) => {
                              const copy = [...manualLines];
                              copy[idx].makingPercentagePoints = e.target.value;
                              setManualLines(copy);
                            }}
                            className="w-full px-1.5 py-1 border border-slate-300 rounded-xs font-mono bg-white"
                          />
                        </div>
                      </div>
                    ))
                    }
                  </div>
                );
                })}
              </div>
            )}

            {/* V1-Faithful Horizontal Quick-Entry Table & Live Preview with Order Photos */}
            {billType === "ORDER_DELIVERY" && Object.keys(selectedOrderLines).length > 0 && (
              <div className="space-y-4">
                {/* Step 2: Horizontal Quick-Entry Table for Selected Orders */}
                <div className="bg-white border border-slate-300 rounded-xs shadow-xs overflow-hidden">
                  <div className="bg-slate-100 border-b border-slate-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-slate-800">
                        2. Configure Selected Orders — Horizontal Quick Entry ({Object.keys(selectedOrderLines).length}{" "}
                        selected)
                      </span>
                      <span className="ml-2 text-[11px] text-slate-600">
                        Edit weights, base mode, stone/AD adjustments, wastage %, and rupees side-by-side in one row per order
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-blue-700">
                      Formula: Gross Billing Wt = Selected Base Wt + Setting Ghot (+) + Custom Stone + Custom AD • Fine Gold = Gross × (Touch% + Wastage%)
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-300 text-slate-700">
                          <th className="py-2 px-2.5 text-left font-bold whitespace-nowrap">Order & Photo</th>
                          <th className="py-2 px-2 text-left font-bold whitespace-nowrap">Base Weight Mode</th>
                          <th className="py-2 px-2 text-right font-bold whitespace-nowrap">Finish Wt (g)</th>
                          <th className="py-2 px-2 text-right font-bold whitespace-nowrap">Net Gold Wt (g)</th>
                          <th className="py-2 px-2 text-right font-bold whitespace-nowrap text-indigo-800">+ Setting Ghot (g)</th>
                          <th className="py-2 px-2 text-right font-bold whitespace-nowrap">+/- Stone KL (g)</th>
                          <th className="py-2 px-2 text-right font-bold whitespace-nowrap">+/- AD Wt (g)</th>
                          <th className="py-2 px-2 text-right font-bold whitespace-nowrap text-fuchsia-800">+/- Meena (g)</th>
                          <th className="py-2 px-2 text-left font-bold whitespace-nowrap">Wastage / Making %</th>
                          <th className="py-2 px-2 text-right font-bold whitespace-nowrap bg-emerald-50/60">
                            Gross Wt (g)
                          </th>
                          <th className="py-2 px-2 text-right font-bold whitespace-nowrap bg-amber-50/70">
                            Total Fine (g)
                          </th>
                          <th className="py-2 px-2.5 text-right font-bold whitespace-nowrap">Rupees (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {Object.values(selectedOrderLines).map((draft) => {
                          const ord = orders.find((o) => o.id === draft.orderId);
                          if (!ord) return null;
                          const origStone = Number(ord.stoneWeight || 0);
                          const touch = Number(ord.touchPercent || 0);
                          const makingPts = Number(draft.makingPercentagePoints || 0);
                          const effectivePurity = touch + makingPts;
                          const baseWt =
                            draft.baseWeightOption === "with_stones"
                              ? Number(draft.finishWeight || 0)
                              : Number(draft.netWeight || 0);
                          const settingGhot = Math.max(0, Number(draft.settingGhotWeight || 0));
                          const customStone = Number(draft.customStoneWeight || 0);
                          const customAd = Number(draft.customAdWeight || 0);
                          const customMeena = Number(draft.customMeenaWeight || 0);
                          const totalCustomStone = customStone + customAd + customMeena;
                          const finalBillingWt = Math.max(0, baseWt + settingGhot + totalCustomStone);
                          const extraOverOrder = Math.max(
                            0,
                            Number((Number(draft.netWeight || 0) - Number(ord.netWeight || 0)).toFixed(3))
                          );
                          const custRepairIn =
                            ord.isCustomerRepair && Number(ord.customerRepairInWeight || 0) > 0
                              ? Number(ord.customerRepairInWeight || 0)
                              : 0;
                          const isCustRepair = custRepairIn > 0;
                          const repairNetDiff = isCustRepair
                            ? finalBillingWt - custRepairIn
                            : finalBillingWt;
                          const lineFine = isCustRepair
                            ? (repairNetDiff * touch) / 100 +
                              (finalBillingWt * makingPts) / 100 +
                              Number(draft.extraFineCharge || 0) -
                              Number(draft.fineDiscount || 0)
                            : (finalBillingWt * effectivePurity) / 100 +
                              Number(draft.extraFineCharge || 0) -
                              Number(draft.fineDiscount || 0);

                          return (
                            <tr key={draft.orderId} className="hover:bg-blue-50/20 align-top">
                              {/* 1. Order Info & Photo */}
                              <td className="py-2.5 px-2.5 min-w-[170px]">
                                <div className="flex items-center gap-2">
                                  {ord.photoUrl ? (
                                    <img
                                      src={ord.photoUrl}
                                      alt={ord.orderName}
                                      className="w-10 h-10 object-cover rounded-xs border border-slate-300 shrink-0"
                                      title={`#${ord.bagNumber} ${ord.orderName}`}
                                    />
                                  ) : (
                                    <div className="w-10 h-10 rounded-xs border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-[9px] text-slate-400 shrink-0">
                                      No Img
                                    </div>
                                  )}
                                  <div>
                                    <div className="font-bold text-slate-900">
                                      #{ord.bagNumber} — {ord.orderName}
                                    </div>
                                    <div className="inline-block mt-0.5 px-1.5 py-0.5 bg-emerald-50 border border-emerald-300 rounded-xs text-[10px] font-mono font-bold text-emerald-800">
                                      Touch: {ord.touchPercent}%
                                    </div>
                                    <div className="text-[10px] text-slate-500 mt-0.5">
                                      Orig: {ord.grossWeight}g (St: {ord.stoneWeight}g)
                                    </div>
                                    {isCustRepair && (
                                      <div className="inline-block mt-0.5 px-1.5 py-0.5 bg-amber-100 border border-amber-400 rounded-xs text-[10px] font-mono font-bold text-amber-950">
                                        Repair • In: {custRepairIn.toFixed(3)}g → Diff:{" "}
                                        {repairNetDiff >= 0 ? "+" : ""}
                                        {repairNetDiff.toFixed(3)}g
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>

                              {/* 2. Base Weight Mode Toggle (Pure Gold vs Final With Stones) */}
                              <td className="py-2.5 px-2 min-w-[155px]">
                                <div className="flex flex-col gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateOrderLine(draft.orderId, {
                                        baseWeightOption: "pure_gold",
                                      })
                                    }
                                    className={`px-2 py-1 rounded-xs text-left text-[11px] font-semibold border transition-colors cursor-pointer ${
                                      draft.baseWeightOption === "pure_gold"
                                        ? "bg-blue-600 text-white border-blue-600"
                                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                                    }`}
                                  >
                                    ● Pure Gold ({formatWeight3(draft.netWeight)}g)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateOrderLine(draft.orderId, {
                                        baseWeightOption: "with_stones",
                                      })
                                    }
                                    className={`px-2 py-1 rounded-xs text-left text-[11px] font-semibold border transition-colors cursor-pointer ${
                                      draft.baseWeightOption === "with_stones"
                                        ? "bg-purple-600 text-white border-purple-600"
                                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                                    }`}
                                  >
                                    ● With Stones ({formatWeight3(draft.finishWeight)}g)
                                  </button>
                                </div>
                              </td>

                              {/* 3. Editable Finish Weight (g) */}
                              <td className="py-2.5 px-2 min-w-[110px]">
                                <input
                                  type="number"
                                  step="0.001"
                                  value={draft.finishWeight}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const fWeight = parseFloat(val) || 0;
                                    const nWeight = Math.max(0, fWeight - origStone);
                                    updateOrderLine(draft.orderId, {
                                      finishWeight: val,
                                      netWeight: nWeight.toFixed(3),
                                    });
                                  }}
                                  className={`w-24 px-2 py-1.5 text-right text-xs border rounded-xs font-mono font-bold ${
                                    draft.baseWeightOption === "with_stones"
                                      ? "border-purple-500 bg-purple-50/40 text-purple-950"
                                      : "border-slate-300 bg-white text-slate-800"
                                  }`}
                                  placeholder="0.000"
                                />
                                <div className="text-[10px] text-right text-slate-500 mt-0.5">
                                  Final: {ord.grossWeight}g
                                </div>
                              </td>

                              {/* 4. Editable Net Gold Weight (g) */}
                              <td className="py-2.5 px-2 min-w-[110px]">
                                <input
                                  type="number"
                                  step="0.001"
                                  value={draft.netWeight}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const nWeight = parseFloat(val) || 0;
                                    const fWeight = nWeight + origStone;
                                    updateOrderLine(draft.orderId, {
                                      netWeight: val,
                                      finishWeight: fWeight.toFixed(3),
                                    });
                                  }}
                                  className={`w-24 px-2 py-1.5 text-right text-xs border rounded-xs font-mono font-bold ${
                                    draft.baseWeightOption === "pure_gold"
                                      ? "border-blue-500 bg-blue-50/40 text-blue-950"
                                      : "border-slate-300 bg-white text-slate-800"
                                  }`}
                                  placeholder="0.000"
                                />
                                <div className="text-[10px] text-right text-slate-500 mt-0.5">
                                  Gold: {ord.netWeight}g
                                </div>
                                {extraOverOrder > 0 && (
                                  <label className="mt-1.5 flex items-start gap-1.5 p-1.5 rounded-xs border border-amber-300 bg-amber-50/80 text-[10px] text-amber-950 cursor-pointer leading-tight max-w-[175px]">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(draft.deductExtraFromAdminStock)}
                                      onChange={(e) =>
                                        updateOrderLine(draft.orderId, {
                                          deductExtraFromAdminStock: e.target.checked,
                                        })
                                      }
                                      className="mt-0.5 shrink-0 cursor-pointer"
                                    />
                                    <span>
                                      Deduct extra{" "}
                                      <strong className="font-mono">
                                        +{extraOverOrder.toFixed(3)}g
                                      </strong>{" "}
                                      from Admin{" "}
                                      <strong>
                                        {ord.purityLabel || `${ord.touchPercent}%`}
                                      </strong>{" "}
                                      Stock
                                    </span>
                                  </label>
                                )}
                              </td>

                              {/* 4b. Setting Ghot / Making Charge (Always +) */}
                              <td className="py-2.5 px-2 min-w-[110px]">
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  value={draft.settingGhotWeight}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    const safe = Number(raw) < 0 ? "0" : raw;
                                    updateOrderLine(draft.orderId, {
                                      settingGhotWeight: safe,
                                    });
                                  }}
                                  className="w-20 px-2 py-1.5 text-right text-xs border border-indigo-300 rounded-xs bg-indigo-50/30 font-mono font-semibold text-indigo-950"
                                  placeholder="0"
                                />
                                <div className="text-[10px] text-right mt-0.5 font-mono">
                                  {settingGhot > 0 ? (
                                    <span className="font-bold text-indigo-700">
                                      +{settingGhot.toFixed(3)} g
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">always +</span>
                                  )}
                                </div>
                              </td>

                              {/* 5. Custom Stone / Kales Weight (+ or -) */}
                              <td className="py-2.5 px-2 min-w-[105px]">
                                <input
                                  type="number"
                                  step="0.001"
                                  value={draft.customStoneWeight}
                                  onChange={(e) =>
                                    updateOrderLine(draft.orderId, {
                                      customStoneWeight: e.target.value,
                                    })
                                  }
                                  className="w-20 px-2 py-1.5 text-right text-xs border border-amber-300 rounded-xs bg-white font-mono"
                                  placeholder="0"
                                />
                                <div className="text-[10px] text-right mt-0.5 font-mono">
                                  {customStone !== 0 ? (
                                    <span className="font-bold text-amber-800">
                                      {customStone > 0 ? "+" : ""}
                                      {Math.round(customStone * 1000)} mg
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">+ add / - less</span>
                                  )}
                                </div>
                              </td>

                              {/* 6. Custom AD Weight (+ or -) */}
                              <td className="py-2.5 px-2 min-w-[105px]">
                                <input
                                  type="number"
                                  step="0.001"
                                  value={draft.customAdWeight}
                                  onChange={(e) =>
                                    updateOrderLine(draft.orderId, {
                                      customAdWeight: e.target.value,
                                    })
                                  }
                                  className="w-20 px-2 py-1.5 text-right text-xs border border-amber-300 rounded-xs bg-white font-mono"
                                  placeholder="0"
                                />
                                <div className="text-[10px] text-right mt-0.5 font-mono">
                                  {customAd !== 0 ? (
                                    <span className="font-bold text-amber-800">
                                      {customAd > 0 ? "+" : ""}
                                      {Math.round(customAd * 1000)} mg
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">+ add / - less</span>
                                  )}
                                </div>
                              </td>

                              {/* 6b. Custom Meena Weight (+ or -) */}
                              <td className="py-2.5 px-2 min-w-[105px]">
                                <input
                                  type="number"
                                  step="0.001"
                                  value={draft.customMeenaWeight}
                                  onChange={(e) =>
                                    updateOrderLine(draft.orderId, {
                                      customMeenaWeight: e.target.value,
                                    })
                                  }
                                  className="w-20 px-2 py-1.5 text-right text-xs border border-fuchsia-300 rounded-xs bg-white font-mono"
                                  placeholder="0"
                                />
                                <div className="text-[10px] text-right mt-0.5 font-mono">
                                  {customMeena !== 0 ? (
                                    <span className="font-bold text-fuchsia-800">
                                      {customMeena > 0 ? "+" : ""}
                                      {Math.round(customMeena * 1000)} mg
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">+ add / - less</span>
                                  )}
                                </div>
                              </td>

                              {/* 7. Wastage / Making % (Preset 0-10 + Custom Input) */}
                              <td className="py-2.5 px-2 min-w-[185px]">
                                <div className="flex items-center gap-1">
                                  <select
                                    value={
                                      WASTAGE_PRESET_OPTIONS.includes(draft.makingPercentagePoints)
                                        ? draft.makingPercentagePoints
                                        : "CUSTOM"
                                    }
                                    onChange={(e) => {
                                      if (e.target.value !== "CUSTOM") {
                                        updateOrderLine(draft.orderId, {
                                          makingPercentagePoints: e.target.value,
                                        });
                                      }
                                    }}
                                    className="px-1.5 py-1.5 text-xs border border-slate-300 rounded-xs bg-white font-semibold"
                                    title="Preset Wastage (0 to 10)"
                                  >
                                    {WASTAGE_PRESET_OPTIONS.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}%
                                      </option>
                                    ))}
                                    <option value="CUSTOM">Custom</option>
                                  </select>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={draft.makingPercentagePoints}
                                    onChange={(e) =>
                                      updateOrderLine(draft.orderId, {
                                        makingPercentagePoints: e.target.value,
                                      })
                                    }
                                    className="w-16 px-2 py-1.5 text-right text-xs border border-slate-300 rounded-xs bg-white font-mono font-bold"
                                    placeholder="4"
                                  />
                                </div>
                                <div className="text-[10px] font-semibold text-blue-700 mt-0.5">
                                  {touch}% + {makingPts} = {effectivePurity.toFixed(2).replace(/\.?0+$/, "")}%
                                </div>
                              </td>

                              {/* 8. Calculated Gross Billing Wt */}
                              <td className="py-2.5 px-2 text-right font-mono bg-emerald-50/40 min-w-[100px]">
                                <div className="text-sm font-bold text-emerald-800">
                                  {formatWeight3(finalBillingWt)} g
                                </div>
                                {totalCustomStone !== 0 && (
                                  <div className="text-[10px] text-slate-600">
                                    ({formatWeight3(baseWt)} {totalCustomStone >= 0 ? "+" : ""}
                                    {formatWeight3(totalCustomStone)})
                                  </div>
                                )}
                              </td>

                              {/* 9. Calculated Fine Gold Total */}
                              <td className="py-2.5 px-2 text-right font-mono bg-amber-50/50 min-w-[105px]">
                                <div
                                  className={`text-sm font-bold ${
                                    lineFine < 0 ? "text-emerald-700" : "text-amber-950"
                                  }`}
                                >
                                  {formatWeight3(lineFine)} g
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {isCustRepair
                                    ? `Diff ${repairNetDiff >= 0 ? "+" : ""}${formatWeight3(repairNetDiff)} @ ${touch}%${
                                        makingPts > 0 ? ` + ${makingPts}%` : ""
                                      }`
                                    : `@ ${effectivePurity.toFixed(1)}%`}
                                </div>
                              </td>

                              {/* 10. Rupees Amount (₹) */}
                              <td className="py-2.5 px-2.5 text-right min-w-[115px]">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={draft.makingChargesRupees}
                                  onChange={(e) =>
                                    updateOrderLine(draft.orderId, {
                                      makingChargesRupees: e.target.value,
                                    })
                                  }
                                  className="w-24 px-2 py-1.5 text-right text-xs border border-slate-300 rounded-xs bg-white font-mono font-bold"
                                  placeholder="0.00"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Step 3: Side-by-Side Complete Billing Summary & Live AM Jewellers Invoice Preview */}
                <div id="billing-summary-section" className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                  {/* Left 5 Cols: Advance Gold, Notes & Submit Action */}
                  <div className="xl:col-span-5 bg-indigo-50/70 border border-indigo-200 rounded-xs p-4 space-y-3 text-xs">
                    <div className="text-sm font-bold text-indigo-950">
                      3. Complete Billing Summary & Submit
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between mb-0.5">
                          <label className="block text-[11px] font-semibold text-slate-700">
                            Advance Gold to Use (g fine)
                          </label>
                          {draftTotals.availAdv > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setApplyFineAdvance(true);
                                setAdvanceManuallyEdited(false);
                              }}
                              className="text-[10px] text-indigo-700 hover:underline font-semibold cursor-pointer"
                            >
                              Auto / Max
                            </button>
                          )}
                        </div>
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          max={draftTotals.availAdv}
                          value={customAdvanceGoldUsed}
                          onChange={(e) => {
                            setAdvanceManuallyEdited(true);
                            setCustomAdvanceGoldUsed(e.target.value);
                          }}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white font-mono"
                          placeholder="0.000"
                        />
                        <span className="text-[10px] text-slate-500">
                          Available Advance: {formatWeight3(draftTotals.availAdv)} g fine
                        </span>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                          Billing Notes (Optional)
                        </label>
                        <input
                          type="text"
                          value={billNotes}
                          onChange={(e) => setBillNotes(e.target.value)}
                          placeholder="Any additional notes for this bill..."
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xs bg-white"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-0.5">
                          <label className="block text-[11px] font-semibold text-amber-900">
                            Admin Internal Making Charge (g)
                          </label>
                          {draftTotals.makingDiff > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setMakingChargeManuallyEdited(false);
                                setAdminMakingCharge(formatWeight3(draftTotals.makingDiff));
                              }}
                              className="text-[10px] text-amber-800 hover:underline font-semibold cursor-pointer"
                            >
                              Auto ({formatWeight3(draftTotals.makingDiff)} g)
                            </button>
                          )}
                        </div>
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          value={adminMakingCharge}
                          onChange={(e) => {
                            setMakingChargeManuallyEdited(true);
                            setAdminMakingCharge(e.target.value);
                          }}
                          placeholder="0.000"
                          className="w-full px-2.5 py-1.5 border border-amber-300 rounded-xs bg-amber-50/40 font-mono"
                        />
                        <span className="text-[10px] text-amber-800">
                          {Number(adminMakingCharge || 0) > 0
                            ? `${Math.round(Number(adminMakingCharge) * 1000)} mg • Auto: Billed Fine − Pure Gold (updates on edit)`
                            : "Auto-calculated (Billed Fine − Pure Gold) • Updates on edit"}
                        </span>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-emerald-900 mb-0.5">
                          Additional Rupees (₹) — Added to Bill
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={additionalRupeesNote}
                            onChange={(e) => setAdditionalRupeesNote(e.target.value)}
                            placeholder="Reason (e.g. Extra charge)"
                            className="w-1/2 px-2 py-1.5 border border-emerald-300 rounded-xs bg-white text-[11px]"
                          />
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={additionalRupees}
                            onChange={(e) => setAdditionalRupees(e.target.value)}
                            placeholder="0.00"
                            className="w-1/2 px-2.5 py-1.5 border border-emerald-300 rounded-xs bg-white font-mono"
                          />
                        </div>
                        <span className="text-[10px] text-emerald-800">
                          Extra cash charge added to customer bill (other than order)
                        </span>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xs p-3 space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-slate-600">Current Order Subtotal (Fine Gold):</span>
                        <span className="font-mono font-semibold">
                          {formatWeight3(draftTotals.fineTotal)} g fine
                        </span>
                      </div>
                      {draftTotals.advUsed > 0 && (
                        <>
                          <div className="flex justify-between text-emerald-700">
                            <span>Less: Advance Gold Used (of {formatWeight3(draftTotals.availAdv)} g):</span>
                            <span className="font-mono font-semibold">
                              -{formatWeight3(draftTotals.advUsed)} g fine
                            </span>
                          </div>
                          <div className="flex justify-between text-emerald-800 text-[11px]">
                            <span>Remaining Customer Advance:</span>
                            <span className="font-mono font-semibold">
                              {formatWeight3(Math.max(0, draftTotals.availAdv - draftTotals.advUsed))} g fine
                            </span>
                          </div>
                        </>
                      )}
                      <div className="flex justify-between font-bold text-sm border-t border-slate-200 pt-1.5">
                        <span className="text-slate-900">Customer Owes (Current Order):</span>
                        <span className="font-mono text-orange-600">
                          {formatWeight3(draftTotals.netCustomerOwesFine)} g fine gold
                        </span>
                      </div>
                      {draftTotals.pastJamaFine > 0 && (
                        <div className="flex justify-between text-red-700 pt-1">
                          <span>Past Jama Gold (Previous Unpaid Bills):</span>
                          <span className="font-mono font-semibold">
                            +{formatWeight3(draftTotals.pastJamaFine)} g fine
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between font-bold text-sm border-t border-slate-200 pt-1.5">
                        <span className="text-slate-900">Grand Total Fine Gold Balance:</span>
                        <span className="font-mono text-blue-800">
                          {formatWeight3(draftTotals.grandTotalFineWithPast)} g fine
                        </span>
                      </div>
                      {draftTotals.inrTotal > 0 && (
                        <div className="flex justify-between font-semibold text-slate-800 pt-1">
                          <span>Rupees Amount:</span>
                          <span className="font-mono">
                            ₹{draftTotals.inrTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </span>
                        </div>
                      )}
                    </div>

                    {editingBillId && (
                      <div className="p-2 bg-blue-50 border border-blue-300 rounded-xs text-[11px] text-blue-900 font-semibold flex items-center justify-between gap-2">
                        <span>Editing Posted Bill {editingBillNumber}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBillId(null);
                            setEditingBillNumber(null);
                            setSelectedOrderLines({});
                            setAdditionalRupees("");
                            setBillNotes("");
                          }}
                          className="text-red-700 underline cursor-pointer"
                        >
                          Cancel Edit
                        </button>
                      </div>
                    )}

                    {errorMsg && (
                      <div className="p-2 bg-red-50 border border-red-300 rounded-xs text-[11px] text-red-800 font-semibold">
                        {errorMsg}
                      </div>
                    )}
                    {successMsg && (
                      <div className="p-2 bg-emerald-50 border border-emerald-300 rounded-xs text-[11px] text-emerald-800 font-semibold space-y-1.5">
                        <div>{successMsg}</div>
                        {waFallbackLink && (
                          <div>
                            <a
                              href={waFallbackLink.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-block px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xs font-bold"
                            >
                              {waFallbackLink.label}
                            </a>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      {editingBillId ? (
                        <button
                          type="button"
                          disabled={submitting || !customerId}
                          onClick={() => handleBillSubmit("EDIT_POSTED_BILL")}
                          className="flex-1 px-5 py-2.5 text-sm font-bold bg-blue-700 hover:bg-blue-800 text-white rounded-xs cursor-pointer shadow-xs"
                        >
                          {submitting
                            ? "Updating Bill..."
                            : `Save Updated Bill ${editingBillNumber} (${formatWeight3(draftTotals.netCustomerOwesFine)} g Fine Gold)`}
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={submitting || !customerId}
                            onClick={() => handleBillSubmit("SAVE_DRAFT")}
                            className="px-4 py-2 text-xs font-semibold bg-white hover:bg-slate-100 border border-slate-300 rounded-xs cursor-pointer"
                          >
                            Save Draft
                          </button>
                          <button
                            type="button"
                            disabled={submitting || !customerId}
                            onClick={() => handleBillSubmit("POST_BILL_AND_DELIVER")}
                            className="flex-1 px-5 py-2.5 text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xs cursor-pointer shadow-xs"
                          >
                            {submitting
                              ? "Creating Bill..."
                              : `Create Bill & Deliver (${formatWeight3(draftTotals.netCustomerOwesFine)} g Fine Gold)`}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right 7 Cols: Simple Minimalist Invoice Preview with AM Jewellery Logo */}
                  <div className="xl:col-span-7 bg-white border border-slate-300 rounded-xs p-8 shadow-xs space-y-6 text-slate-900">
                    {/* Top Row: INVOICE on Left, AM Jewellery Logo on Right */}
                    <div className="flex justify-between items-start gap-4">
                      <div>
                        <h2 className="text-3xl font-normal tracking-widest text-slate-900 uppercase">
                          INVOICE
                        </h2>
                        <div className="mt-8 text-xs text-slate-500">
                          <strong className="text-slate-700 font-semibold">AM Jewellery,</strong>{" "}
                          Shekh Nayem, Patavadi Chowk • Phone: 9907047429
                        </div>
                      </div>
                      <div className="flex flex-col items-center text-center shrink-0">
                        <img
                          src="/am-logo-icon.png"
                          alt="AM Jewellery"
                          className="w-16 h-20 object-contain"
                        />
                        <div className="mt-1.5 text-sm font-serif tracking-[0.22em] text-slate-800 uppercase">
                          AM JEWELLERY
                        </div>
                      </div>
                    </div>

                    {/* BILL TO (Left) & Invoice Meta (Right) */}
                    <div className="flex flex-wrap justify-between items-start gap-6 pt-2 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-bold text-slate-900 uppercase tracking-wider mb-1">
                          BILL TO
                        </div>
                        <div className="font-semibold text-slate-900 text-sm">
                          {activeCustomer?.name || "—"}
                        </div>
                        {activeCustomer?.phone && (
                          <div className="text-slate-700">Phone: {activeCustomer.phone}</div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-xs min-w-[210px]">
                        <span className="text-slate-600">Invoice No.:</span>
                        <span className="text-right font-bold text-slate-900 font-mono">
                          PREVIEW
                        </span>
                        <span className="text-slate-600">Issue date:</span>
                        <span className="text-right font-bold text-slate-900 font-mono">
                          {billDate}
                        </span>
                        <span className="text-slate-600 pt-1">Reference:</span>
                        <span className="text-right font-bold text-slate-900 font-mono pt-1">
                          {Object.values(selectedOrderLines)
                            .map((d) => {
                              const o = orders.find((ord) => ord.id === d.orderId);
                              return o ? `#${o.bagNumber}` : "";
                            })
                            .filter(Boolean)
                            .join(", ") || "—"}
                        </span>
                      </div>
                    </div>

                    {/* Clean Minimalist Items Table */}
                    <div className="overflow-x-auto pt-2">
                      <table className="w-full border-collapse border border-slate-200 text-xs">
                        <thead>
                          <tr className="bg-slate-100/90 text-slate-900 uppercase text-[11px] tracking-wide">
                            <th className="border border-slate-200 px-2 py-2.5 text-center font-bold">
                              SR
                            </th>
                            <th className="border border-slate-200 px-2 py-2.5 text-center font-bold">
                              PHOTO
                            </th>
                            <th className="border border-slate-200 px-3 py-2.5 text-left font-bold">
                              ORDER DETAIL
                            </th>
                            <th className="border border-slate-200 px-2 py-2.5 text-right font-bold">
                              GROSS WEIGHT
                            </th>
                            <th className="border border-slate-200 px-2 py-2.5 text-right font-bold">
                              SETTING GHOT
                            </th>
                            <th className="border border-slate-200 px-2 py-2.5 text-right font-bold">
                              STONE WEIGHT
                            </th>
                            <th className="border border-slate-200 px-2 py-2.5 text-right font-bold">
                              AD WEIGHT
                            </th>
                            <th className="border border-slate-200 px-2 py-2.5 text-right font-bold">
                              MEENA
                            </th>
                            <th className="border border-slate-200 px-2 py-2.5 text-right font-bold">
                              NET WEIGHT
                            </th>
                            <th className="border border-slate-200 px-2 py-2.5 text-center font-bold">
                              WASTAGE
                            </th>
                            <th className="border border-slate-200 px-2.5 py-2.5 text-right font-bold">
                              FINE
                            </th>
                            <th className="border border-slate-200 px-2.5 py-2.5 text-right font-bold">
                              RUPEES
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.values(selectedOrderLines).map((draft, idx) => {
                            const ord = orders.find((o) => o.id === draft.orderId);
                            if (!ord) return null;
                            const touch = Number(ord.touchPercent || 0);
                            const makingPts = Number(draft.makingPercentagePoints || 0);
                            const baseWt =
                              draft.baseWeightOption === "with_stones"
                                ? Number(draft.finishWeight || 0)
                                : Number(draft.netWeight || 0);
                            const settingGhot = Math.max(0, Number(draft.settingGhotWeight || 0));
                            const customStone = Number(draft.customStoneWeight || 0);
                            const customAd = Number(draft.customAdWeight || 0);
                            const customMeena = Number(draft.customMeenaWeight || 0);
                            const finalBillingWt = Math.max(
                              0,
                              baseWt + settingGhot + customStone + customAd + customMeena
                            );
                            const lineFine =
                              (finalBillingWt * (touch + makingPts)) / 100 +
                              Number(draft.extraFineCharge || 0) -
                              Number(draft.fineDiscount || 0);
                            const lineInr =
                              Number(draft.makingChargesRupees || 0) +
                              Number(draft.stoneChargeRupees || 0) -
                              Number(draft.rupeeDiscount || 0);

                            return (
                              <tr key={draft.orderId} className="border-b border-slate-200">
                                <td className="border border-slate-200 px-2 py-2.5 text-center font-mono text-slate-600">
                                  {idx + 1}
                                </td>
                                <td className="border border-slate-200 px-2 py-1.5 text-center">
                                  {ord.photoUrl ? (
                                    <img
                                      src={ord.photoUrl}
                                      alt={ord.orderName}
                                      className="w-10 h-10 object-cover rounded-xs border border-slate-200 mx-auto"
                                      title={`#${ord.bagNumber} ${ord.orderName}`}
                                    />
                                  ) : (
                                    <span className="text-[10px] text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="border border-slate-200 px-3 py-2.5 font-medium text-slate-900">
                                  #{ord.bagNumber} - {ord.orderName} ({Number(ord.touchPercent).toFixed(2).replace(/\.?0+$/, "")}%)
                                </td>
                                <td className="border border-slate-200 px-2 py-2.5 text-right font-mono">
                                  {formatWeight3(baseWt)}
                                </td>
                                <td className="border border-slate-200 px-2 py-2.5 text-right font-mono">
                                  {settingGhot > 0 ? `+${formatWeight3(settingGhot)}` : "0.000"}
                                </td>
                                <td className="border border-slate-200 px-2 py-2.5 text-right font-mono">
                                  {formatWeight3(customStone)}
                                </td>
                                <td className="border border-slate-200 px-2 py-2.5 text-right font-mono">
                                  {formatWeight3(customAd)}
                                </td>
                                <td className="border border-slate-200 px-2 py-2.5 text-right font-mono">
                                  {formatWeight3(customMeena)}
                                </td>
                                <td className="border border-slate-200 px-2 py-2.5 text-right font-mono font-semibold">
                                  {formatWeight3(finalBillingWt)}
                                </td>
                                <td className="border border-slate-200 px-2 py-2.5 text-center font-mono">
                                  {makingPts}%
                                </td>
                                <td className="border border-slate-200 px-2.5 py-2.5 text-right font-mono font-bold">
                                  {formatWeight3(lineFine)}
                                </td>
                                <td className="border border-slate-200 px-2.5 py-2.5 text-right font-mono">
                                  ₹{lineInr.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                                </td>
                              </tr>
                            );
                          })}
                          {Number(additionalRupees || 0) > 0 && (
                            <tr className="bg-emerald-50/30">
                              <td className="border border-slate-200 px-2.5 py-2.5 text-center font-mono">
                                {Object.keys(selectedOrderLines).length + 1}
                              </td>
                              <td className="border border-slate-200 px-2 py-2.5 text-center text-slate-400">
                                —
                              </td>
                              <td className="border border-slate-200 px-3 py-2.5 font-medium text-slate-900">
                                {additionalRupeesNote.trim() || "Additional Charges"}
                              </td>
                              <td className="border border-slate-200 px-2 py-2.5 text-right font-mono text-slate-400">—</td>
                              <td className="border border-slate-200 px-2 py-2.5 text-right font-mono text-slate-400">—</td>
                              <td className="border border-slate-200 px-2 py-2.5 text-right font-mono text-slate-400">—</td>
                              <td className="border border-slate-200 px-2 py-2.5 text-right font-mono text-slate-400">—</td>
                              <td className="border border-slate-200 px-2 py-2.5 text-right font-mono text-slate-400">—</td>
                              <td className="border border-slate-200 px-2 py-2.5 text-right font-mono text-slate-400">—</td>
                              <td className="border border-slate-200 px-2 py-2.5 text-center font-mono text-slate-400">—</td>
                              <td className="border border-slate-200 px-2.5 py-2.5 text-right font-mono font-bold">
                                0.000
                              </td>
                              <td className="border border-slate-200 px-2.5 py-2.5 text-right font-mono font-bold">
                                ₹{Number(additionalRupees).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Right-Aligned Totals Box & Signature (Matching Reference Invoice) */}
                    <div className="flex flex-col items-end space-y-5 pt-1">
                      <div className="w-full sm:w-80 border border-slate-200 text-xs">
                        {draftTotals.availAdv > 0 && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-b border-slate-200 bg-emerald-50/60">
                            <span className="font-bold text-emerald-800 uppercase">
                              PREVIOUS ADVANCE:
                            </span>
                            <span className="font-mono font-semibold text-emerald-800">
                              {formatWeight3(draftTotals.availAdv)} g
                            </span>
                          </div>
                        )}
                        {draftTotals.pastJamaFine > 0 && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-b border-slate-200 bg-white">
                            <span className="font-bold text-slate-700 uppercase">
                              PAST JAMA (FINE):
                            </span>
                            <span className="font-mono font-semibold text-red-700">
                              {formatWeight3(draftTotals.pastJamaFine)} g
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between items-center px-3.5 py-2.5 border-b border-slate-200 bg-white">
                          <span className="font-bold text-slate-700 uppercase">
                            CURRENT BILL (FINE):
                          </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {formatWeight3(draftTotals.fineTotal)} g
                          </span>
                        </div>
                        {draftTotals.advUsed > 0 && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-b border-slate-200 bg-white text-emerald-700">
                            <span className="font-bold uppercase">
                              ADVANCE APPLIED:
                            </span>
                            <span className="font-mono font-semibold">
                              -{formatWeight3(draftTotals.advUsed)} g
                            </span>
                          </div>
                        )}
                        {draftTotals.inrAdvAvail > 0 && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-b border-slate-200 bg-emerald-50/60">
                            <span className="font-bold text-emerald-800 uppercase">
                              PREVIOUS INR ADVANCE:
                            </span>
                            <span className="font-mono font-semibold text-emerald-800">
                              ₹{draftTotals.inrAdvAvail.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}
                        {draftTotals.pastInrOwed > 0 && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-b border-slate-200 bg-white">
                            <span className="font-bold text-slate-700 uppercase">
                              PAST JAMA (INR):
                            </span>
                            <span className="font-mono font-semibold text-red-700">
                              ₹{draftTotals.pastInrOwed.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}
                        {draftTotals.inrTotal > 0 && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-b border-slate-200 bg-white">
                            <span className="font-bold text-slate-700 uppercase">
                              AMOUNT (INR):
                            </span>
                            <span className="font-mono font-semibold text-slate-900">
                              ₹{draftTotals.inrTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}
                        {draftTotals.inrAdvUsed > 0 && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-b border-slate-200 bg-white text-emerald-700">
                            <span className="font-bold uppercase">
                              INR ADVANCE APPLIED:
                            </span>
                            <span className="font-mono font-semibold">
                              -₹{draftTotals.inrAdvUsed.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}
                        {(draftTotals.grandTotalInrWithPast > 0 || draftTotals.inrAdvUsed > 0) && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-b border-slate-200 bg-slate-100 font-bold">
                            <span className="text-slate-800 uppercase">
                              TOTAL DUE (INR):
                            </span>
                            <span className="font-mono text-slate-900">
                              ₹{draftTotals.grandTotalInrWithPast.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}
                        {Math.max(0, draftTotals.inrAdvAvail - draftTotals.inrAdvUsed) > 0 && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-b border-slate-200 bg-emerald-50 text-emerald-800 font-bold">
                            <span className="uppercase">REMAINING INR ADVANCE:</span>
                            <span className="font-mono">
                              ₹{Math.max(0, draftTotals.inrAdvAvail - draftTotals.inrAdvUsed).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between items-center px-3.5 py-3 bg-[#9e7c42] text-white font-bold">
                          <span className="uppercase tracking-wide">TOTAL DUE (FINE):</span>
                          <span className="font-mono text-sm">
                            {formatWeight3(draftTotals.grandTotalFineWithPast)} g
                          </span>
                        </div>
                        {Math.max(0, draftTotals.availAdv - draftTotals.advUsed) > 0 && (
                          <div className="flex justify-between items-center px-3.5 py-2 border-t border-slate-200 bg-emerald-50 text-emerald-800 font-bold">
                            <span className="uppercase">REMAINING ADVANCE:</span>
                            <span className="font-mono">
                              {formatWeight3(Math.max(0, draftTotals.availAdv - draftTotals.advUsed))} g
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Signature Area */}
                      <div className="text-right pt-2">
                        <div className="text-[11px] font-bold text-slate-900">
                          Issued by, signature:
                        </div>
                        <div
                          className="mt-2 text-2xl italic text-slate-800 select-none"
                          style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                        >
                          AM Jewellery
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Totals & Action Bar for Manual Commercial Bills */}
            {billType === "MANUAL_COMMERCIAL" && (
              <div className="bg-white border border-slate-300 rounded-xs p-3 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap gap-6 text-xs">
                  <div>
                    <span className="text-slate-500">Total Bill Charge (Fine): </span>
                    <strong className="font-mono text-blue-800">
                      {formatWeight3(draftTotals.fineTotal)} g
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Total Bill Charge (INR): </span>
                    <strong className="font-mono text-blue-800">
                      ₹{draftTotals.inrTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </strong>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    placeholder="Admin Making (g)"
                    title="Admin internal making charge (hidden from customer bill PDF/preview)"
                    value={adminMakingCharge}
                    onChange={(e) => {
                      setMakingChargeManuallyEdited(true);
                      setAdminMakingCharge(e.target.value);
                    }}
                    className="w-36 px-2 py-1.5 text-xs border border-amber-300 bg-amber-50/40 rounded-xs font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Bill notes..."
                    value={billNotes}
                    onChange={(e) => setBillNotes(e.target.value)}
                    className="px-2 py-1.5 text-xs border border-slate-300 rounded-xs"
                  />
                  <button
                    type="button"
                    disabled={submitting || !customerId}
                    onClick={() => handleBillSubmit("SAVE_DRAFT")}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xs cursor-pointer"
                  >
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={submitting || !customerId}
                    onClick={() => handleBillSubmit("POST_BILL_AND_DELIVER")}
                    className="px-3 py-1.5 text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-xs cursor-pointer"
                  >
                    Post Bill &amp; Deliver
                  </button>
                </div>
              </div>
            )}

            {livePreviewHtml && (
              <div className="bg-slate-100 border border-slate-300 rounded-xs p-4 overflow-x-auto">
                <div className="text-xs font-bold text-slate-700 mb-2">
                  Generated Bill Preview (V1 Preserved Layout)
                </div>
                <div dangerouslySetInnerHTML={{ __html: livePreviewHtml }} />
              </div>
            )}
          </div>
        )}

        {/* TAB 2: BILLS & HISTORY */}
        {activeTab === "bills" && (
          <div className="bg-white border border-slate-300 rounded-xs overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                  <th className="p-2 text-left">Bill #</th>
                  <th className="p-2 text-left">Date</th>
                  <th className="p-2 text-left">Customer</th>
                  <th className="p-2 text-left">Status</th>
                  <th className="p-2 text-left">Delivery</th>
                  <th className="p-2 text-left">Settlement</th>
                  <th className="p-2 text-right">Fine Total</th>
                  <th className="p-2 text-right">Fine Bal</th>
                  <th className="p-2 text-right">INR Total</th>
                  <th className="p-2 text-right">INR Bal</th>
                  <th className="p-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id} className="border-b border-slate-200 hover:bg-slate-50">
                    <td className="p-2 font-mono font-bold text-blue-800">{b.billNumber}</td>
                    <td className="p-2 font-mono">{b.billDate}</td>
                    <td className="p-2 font-semibold">{b.customerName}</td>
                    <td className="p-2">
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-semibold rounded-xs ${
                          b.status === "POSTED"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-300"
                            : b.status === "CANCELLED"
                            ? "bg-red-50 text-red-700 border border-red-300"
                            : "bg-amber-50 text-amber-700 border border-amber-300"
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="p-2 text-[11px]">{b.deliveryStatus}</td>
                    <td className="p-2 text-[11px] font-semibold">{b.settlementStatus}</td>
                    <td className="p-2 text-right font-mono tabular-nums">{formatWeight3(b.totalFineGold)} g</td>
                    <td className="p-2 text-right font-mono tabular-nums font-semibold text-red-700">
                      {formatWeight3(b.fineOutstanding)} g
                    </td>
                    <td className="p-2 text-right font-mono tabular-nums">₹{b.totalCashRupees}</td>
                    <td className="p-2 text-right font-mono tabular-nums font-semibold text-red-700">
                      ₹{b.inrOutstanding}
                    </td>
                    <td className="p-2 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void openInspectBill(b)}
                        className="px-2 py-1 text-[11px] bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xs cursor-pointer"
                      >
                        Preview / Print
                      </button>
                      <button
                        type="button"
                        disabled={sendingWaBillId === b.id}
                        onClick={() => void handleOpenWhatsAppShare(b)}
                        className="px-2 py-1 text-[11px] bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold rounded-xs cursor-pointer"
                      >
                        {sendingWaBillId === b.id ? "Sending PDF..." : "WhatsApp PDF"}
                      </button>
                      {b.status === "POSTED" && (
                        <button
                          type="button"
                          onClick={() => startEditPostedBill(b)}
                          className="px-2 py-1 text-[11px] bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-300 rounded-xs cursor-pointer font-semibold"
                        >
                          Edit
                        </button>
                      )}
                      {b.status === "POSTED" && actor.role === "OWNER_ADMIN" && (
                        <button
                          type="button"
                          onClick={() => handleCancelBill(b)}
                          className="px-2 py-1 text-[11px] bg-red-50 hover:bg-red-100 text-red-700 border border-red-300 rounded-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: COLLECTIONS (GOLD & CASH) */}
        {activeTab === "collections" && (
          <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Receive Fine Gold Only (No general karat selector) */}
            <form onSubmit={handleRecordGoldReceipt} className="bg-white border border-slate-300 rounded-xs p-3 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <div className="text-xs font-bold text-slate-900">
                  Receive Fine Gold ({fineReceiptConvention?.destinationAccountName || "Admin Fine Gold"})
                </div>
                {customerId && (
                  <Link
                    href={`/customers/${customerId}`}
                    className="text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    Full Receipt &amp; Advance Preview →
                  </Link>
                )}
              </div>
              {fineReceiptConvention?.mode === "UNCONFIGURED" ? (
                <div className="p-2.5 bg-amber-50 border border-amber-300 text-amber-900 text-xs rounded-xs">
                  One-time owner setting required before receiving customer fine gold.{" "}
                  {customerId ? (
                    <Link href={`/customers/${customerId}`} className="font-bold underline">
                      Configure on Customer Profile →
                    </Link>
                  ) : (
                    "Select a customer and open their Customer Profile to configure Mode A or Mode B."
                  )}
                </div>
              ) : (
                <>
                  <div className="text-[11px] text-slate-600 bg-slate-50 px-2 py-1 border border-slate-200 rounded-xs">
                    Weight Basis:{" "}
                    <strong>
                      {fineReceiptConvention?.mode === "PHYSICAL_AT_CONFIGURED_TOUCH"
                        ? `Mode B — Physical fine gold weight @ fixed ${Number(
                            fineReceiptConvention?.configuredTouch || 0
                          ).toFixed(2)}% touch`
                        : "Mode A — Fine gold received (g fine)"}
                    </strong>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <label className="block text-[11px] font-bold mb-0.5">
                        {fineReceiptConvention?.mode === "PHYSICAL_AT_CONFIGURED_TOUCH"
                          ? "Physical Weight (g) *"
                          : "Fine Gold (g fine) *"}
                      </label>
                      <input
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        required
                        value={goldAmountReceived}
                        onChange={(e) => setGoldAmountReceived(e.target.value)}
                        placeholder="0.0000"
                        className="w-full px-2 py-1 border border-slate-300 rounded-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold mb-0.5">Receipt Date</label>
                      <input
                        type="date"
                        value={goldDate}
                        onChange={(e) => setGoldDate(e.target.value)}
                        className="w-full px-2 py-1 border border-slate-300 rounded-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold mb-0.5">Settlement</label>
                      <select
                        value={goldAllocMode}
                        onChange={(e) => setGoldAllocMode(e.target.value as "OLDEST_FIRST" | "NONE")}
                        className="w-full px-2 py-1 border border-slate-300 rounded-xs"
                      >
                        <option value="OLDEST_FIRST">Oldest Bills First (Default)</option>
                        <option value="NONE">Keep as Unallocated Advance</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold mb-0.5">Reference / Note</label>
                      <input
                        type="text"
                        value={goldRef}
                        onChange={(e) => setGoldRef(e.target.value)}
                        placeholder="Optional ref/note"
                        className="w-full px-2 py-1 border border-slate-300 rounded-xs"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !customerId}
                    className="w-full py-1.5 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold rounded-xs cursor-pointer"
                  >
                    Confirm Receipt
                  </button>
                </>
              )}

              <div className="pt-2 border-t border-slate-200 space-y-1 max-h-48 overflow-y-auto">
                {goldReceipts.map((r) => (
                  <div key={r.id} className="text-[11px] flex justify-between border-b border-slate-100 py-1">
                    <span>
                      <strong>{r.receiptNumber}</strong> ({r.businessDate}) — {r.totalGrossWeight}g ({r.totalFineWeight}g fine)
                    </span>
                    <span className="font-mono text-emerald-700">Credit: {r.unallocatedFineWeight}g</span>
                  </div>
                ))}
              </div>
            </form>

            {/* Receive Cash (INR) */}
            <form onSubmit={handleRecordCashReceipt} className="bg-white border border-slate-300 rounded-xs p-3 space-y-3">
              <div className="text-xs font-bold text-slate-900 border-b border-slate-200 pb-1.5">
                Receive Customer Cash / INR (Settles INR Charges Only)
              </div>
              <div className="bg-amber-50 border border-amber-200 text-amber-900 p-2 rounded-xs text-[11px]">
                Note: Cash receipts do not increase gold stock and are never auto-converted to fine gold. Cross-unit gold/cash conversion requires an explicit future bullion rate settlement workflow.
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold mb-0.5">Date</label>
                  <input
                    type="date"
                    value={cashDate}
                    onChange={(e) => setCashDate(e.target.value)}
                    className="w-full px-2 py-1 border border-slate-300 rounded-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-0.5">Amount (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={cashAmount}
                    onChange={(e) => setCashAmount(e.target.value)}
                    className="w-full px-2 py-1 border border-slate-300 rounded-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-0.5">Mode</label>
                  <select
                    value={cashMode}
                    onChange={(e) => setCashMode(e.target.value)}
                    className="w-full px-2 py-1 border border-slate-300 rounded-xs"
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CHEQUE">Cheque</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-0.5">Allocation</label>
                  <select
                    value={cashAllocMode}
                    onChange={(e) => setCashAllocMode(e.target.value as "OLDEST_FIRST" | "NONE")}
                    className="w-full px-2 py-1 border border-slate-300 rounded-xs"
                  >
                    <option value="OLDEST_FIRST">Auto Oldest-First</option>
                    <option value="NONE">Keep as INR Advance</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting || !customerId}
                className="w-full py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xs cursor-pointer"
              >
                Post Customer Cash Receipt
              </button>

              <div className="pt-2 border-t border-slate-200 space-y-1 max-h-48 overflow-y-auto">
                {cashReceipts.map((r) => (
                  <div key={r.id} className="text-[11px] flex justify-between items-center border-b border-slate-100 py-1">
                    <span>
                      <strong>{r.receiptNumber}</strong> ({r.businessDate}, {r.paymentMode}) — ₹{r.amountRupees} [{r.status}]
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-emerald-700">Credit: ₹{r.unallocatedRupees}</span>
                      {actor.role === "OWNER_ADMIN" && r.status === "POSTED" && (
                        <button
                          type="button"
                          onClick={() => void handleReverseCashReceipt(r.id)}
                          className="text-[10px] text-red-700 hover:underline cursor-pointer"
                        >
                          Reverse
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </form>
            </div>

            <div className="lg:col-span-2 bg-white border border-slate-300 rounded-xs p-3 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900">
                  Manual Payment Allocation &amp; Reversals
                </span>
                <button
                  type="button"
                  onClick={() => void handleOpenConsolidatedStatement()}
                  className="px-2.5 py-1 bg-slate-800 text-white text-[11px] font-semibold rounded-xs cursor-pointer"
                >
                  Consolidated Customer Statement
                </button>
              </div>
              <form onSubmit={handleManualAllocate} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                <div>
                  <label className="block text-[11px] font-semibold mb-0.5">Unallocated Receipt</label>
                  <select
                    value={manualAllocReceiptKey}
                    onChange={(e) => setManualAllocReceiptKey(e.target.value)}
                    className="w-full px-2 py-1 border border-slate-300 rounded-xs bg-white"
                  >
                    <option value="">Select receipt...</option>
                    {goldReceipts
                      .filter((r) => r.status === "POSTED" && Number(r.unallocatedFineWeight) > 0)
                      .map((r) => (
                        <option key={r.id} value={`GOLD:${r.id}`}>
                          {r.receiptNumber} (Gold credit: {r.unallocatedFineWeight} g)
                        </option>
                      ))}
                    {cashReceipts
                      .filter((r) => r.status === "POSTED" && Number(r.unallocatedRupees) > 0)
                      .map((r) => (
                        <option key={r.id} value={`CASH:${r.id}`}>
                          {r.receiptNumber} (Cash credit: ₹{r.unallocatedRupees})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-0.5">Target Posted Bill</label>
                  <select
                    value={manualAllocBillId}
                    onChange={(e) => setManualAllocBillId(e.target.value)}
                    className="w-full px-2 py-1 border border-slate-300 rounded-xs bg-white"
                  >
                    <option value="">Select bill...</option>
                    {bills
                      .filter((b) => b.status === "POSTED" && b.settlementStatus !== "SETTLED")
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.billNumber} (Due: {b.fineOutstanding} g / ₹{b.inrOutstanding})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-0.5">Amount (g fine or ₹)</label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    value={manualAllocAmount}
                    onChange={(e) => setManualAllocAmount(e.target.value)}
                    className="w-full px-2 py-1 border border-slate-300 rounded-xs font-mono"
                  />
                </div>
                <button
                  type="submit"
                  className="py-1.5 px-3 bg-emerald-700 text-white font-semibold rounded-xs cursor-pointer"
                >
                  Allocate
                </button>
              </form>

              <div className="space-y-1 max-h-40 overflow-y-auto border-t border-slate-200 pt-2">
                {goldReceipts
                  .filter((r) => r.status === "POSTED")
                  .map((r) => (
                    <div key={r.id} className="flex justify-between text-[11px] border-b border-slate-100 py-0.5">
                      <span>Gold {r.receiptNumber} ({r.totalFineWeight} g fine)</span>
                      {actor.role === "OWNER_ADMIN" && (
                        <button
                          type="button"
                          onClick={() => void handleReverseGoldReceipt(r.id)}
                          className="text-red-700 hover:underline cursor-pointer"
                        >
                          Reverse Gold Receipt
                        </button>
                      )}
                    </div>
                  ))}
                {allocations
                  .filter((a) => a.status === "ACTIVE")
                  .map((a) => (
                    <div key={a.id} className="flex justify-between text-[11px] border-b border-slate-100 py-0.5">
                      <span>
                        Alloc {a.businessDate}: {Number(a.allocatedFineWeight) > 0 ? `${a.allocatedFineWeight} g fine` : `₹${a.allocatedRupees}`}
                      </span>
                      {actor.role === "OWNER_ADMIN" && (
                        <button
                          type="button"
                          onClick={() => void handleUndoAllocation(a.id)}
                          className="text-amber-700 hover:underline cursor-pointer"
                        >
                          Undo Allocation
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          </>
        )}

        {/* TAB 4: BILL TEMPLATES */}
        {activeTab === "templates" && (
          <form onSubmit={handleSaveTemplate} className="bg-white border border-slate-300 rounded-xs p-4 space-y-3 max-w-2xl">
            <div className="text-xs font-bold text-slate-900">
              Admin Bill Template Editor (Structured &amp; Safe — No Arbitrary Scripts)
            </div>
            <div className="text-xs">
              <label className="block text-[11px] font-semibold mb-0.5">Edit Existing Template (or leave New)</label>
              <select
                value={tplId}
                onChange={(e) => {
                  const id = e.target.value;
                  setTplId(id);
                  const found = templates.find((t) => t.id === id);
                  if (found) {
                    setTplName(found.name);
                    setTplBizName(found.businessName);
                    setTplContact(found.contactInfo || "");
                    setTplHeaderText(found.headerText || "");
                    setTplFooterText(found.footerText || "");
                    setTplShowPhoto(found.showPhotoColumn);
                    setTplFontSize(found.fontSizePx);
                    setTplPaperSize(found.paperSize);
                    setTplNotesTerms(found.notesAndTerms || "");
                    setTplVisibleCols(
                      Object.entries(found.visibleColumns || {})
                        .filter(([, v]) => Boolean(v))
                        .map(([k]) => k)
                    );
                  }
                }}
                className="w-full px-2 py-1.5 border border-slate-300 rounded-xs bg-white"
              >
                <option value="">+ Create New Template</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold mb-0.5">Header Text</label>
                <input
                  type="text"
                  value={tplHeaderText}
                  onChange={(e) => setTplHeaderText(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-0.5">Footer Text</label>
                <input
                  type="text"
                  value={tplFooterText}
                  onChange={(e) => setTplFooterText(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                />
              </div>
            </div>
            <div className="text-xs">
              <label className="block text-[11px] font-semibold mb-1">Visible Columns</label>
              <div className="flex flex-wrap gap-3">
                {["description", "purity", "grossWeight", "stoneWeight", "netWeight", "making", "fineTotal", "cashTotal"].map((col) => (
                  <label key={col} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={tplVisibleCols.includes(col)}
                      onChange={(e) =>
                        setTplVisibleCols((prev) =>
                          e.target.checked ? [...prev, col] : prev.filter((c) => c !== col)
                        )
                      }
                    />
                    <span>{col}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold mb-0.5">Template Name</label>
                <input
                  type="text"
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-0.5">Business Name</label>
                <input
                  type="text"
                  required
                  value={tplBizName}
                  onChange={(e) => setTplBizName(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold mb-0.5">Contact Info</label>
                <input
                  type="text"
                  required
                  value={tplContact}
                  onChange={(e) => setTplContact(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-0.5">Logo URL (optional)</label>
                <input
                  type="text"
                  value={tplLogoUrl}
                  onChange={(e) => setTplLogoUrl(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-0.5">Signature/Stamp URL (optional)</label>
                <input
                  type="text"
                  value={tplSigUrl}
                  onChange={(e) => setTplSigUrl(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-0.5">Font Size (10–16 px)</label>
                <input
                  type="number"
                  min={10}
                  max={16}
                  value={tplFontSize}
                  onChange={(e) => setTplFontSize(Number(e.target.value))}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-0.5">Paper Size</label>
                <select
                  value={tplPaperSize}
                  onChange={(e) => setTplPaperSize(e.target.value as "A4" | "A5")}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                >
                  <option value="A4">A4</option>
                  <option value="A5">A5</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold mb-0.5">Notes &amp; Terms</label>
                <textarea
                  value={tplNotesTerms}
                  onChange={(e) => setTplNotesTerms(e.target.value)}
                  rows={2}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-xs"
                />
              </div>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={tplShowPhoto}
                  onChange={(e) => setTplShowPhoto(e.target.checked)}
                />
                <span>Show Order Photo Column</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={tplIsDefault}
                  onChange={(e) => setTplIsDefault(e.target.checked)}
                />
                <span>Set as Default Template</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={actor.role !== "OWNER_ADMIN"}
              className="px-4 py-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xs cursor-pointer"
            >
              Save Template
            </button>
          </form>
        )}
      </div>

      {/* Immutable Posted Bill Snapshot Modal + Print View */}
      {inspectBill && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 print:static print:bg-transparent print:p-0">
          <div className="bg-white rounded-xs max-w-4xl w-full max-h-[92vh] overflow-y-auto p-4 space-y-3 print:max-h-none print:overflow-visible print:p-0">
            <div className="flex justify-between items-center border-b border-slate-200 pb-2 print:hidden">
              <span className="text-xs font-bold">
                Bill Snapshot: {inspectBill.billNumber} ({inspectBill.status})
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadBillPdf(inspectBill)}
                  className="px-3 py-1 bg-slate-800 text-white text-xs font-semibold rounded-xs flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
                <button
                  type="button"
                  disabled={sendingWaBillId === inspectBill.id}
                  onClick={() => void handleOpenWhatsAppShare(inspectBill)}
                  className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold rounded-xs flex items-center gap-1 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />{" "}
                  {sendingWaBillId === inspectBill.id
                    ? "Sending PDF..."
                    : "Send PDF on WhatsApp"}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1 bg-blue-700 text-white text-xs font-semibold rounded-xs flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => setInspectBill(null)}
                  className="px-3 py-1 bg-slate-200 text-xs font-semibold rounded-xs cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            {inspectBill.previewHtml ? (
              <div dangerouslySetInnerHTML={{ __html: inspectBill.previewHtml }} />
            ) : loadingInspectPreview ? (
              <div className="text-xs text-slate-500 py-6 text-center">
                Loading bill preview...
              </div>
            ) : (
              <div className="text-xs text-slate-500">No preview snapshot available.</div>
            )}
          </div>
        </div>
      )}

      {/* Share on WhatsApp Confirmation Modal */}
      {shareModalBill && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xs max-w-md w-full p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b border-slate-200 pb-2">
              <span className="font-bold text-slate-900">
                Share Bill on WhatsApp — {shareModalBill.billNumber}
              </span>
              <button
                type="button"
                onClick={() => setShareModalBill(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-xs space-y-1">
              <div><strong>Recipient:</strong> {shareModalBill.customerName} ({customerSummaries.find((c) => c.customerId === customerId)?.phone || "No saved phone"})</div>
              <div><strong>Fine Gold:</strong> {shareModalBill.totalFineGold} g fine</div>
              <div><strong>Cash / Charges:</strong> ₹{shareModalBill.totalCashRupees}</div>
              {shareTokenInfo && (
                <div className="pt-1">
                  <strong>Read-Only Customer Link:</strong>
                  <div className="font-mono text-[10px] break-all text-blue-700">{shareTokenInfo.url}</div>
                </div>
              )}
            </div>
            {shareStatusNote && (
              <div className="p-2 bg-amber-50 border border-amber-300 text-amber-900 rounded-xs text-[11px]">
                {shareStatusNote}
              </div>
            )}
            <div className="flex justify-end gap-2">
              {shareTokenInfo && actor.role === "OWNER_ADMIN" && (
                <button
                  type="button"
                  onClick={async () => {
                    await fetch("/api/billing", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "REVOKE_SHARE_TOKEN", tokenId: shareTokenInfo.id }),
                    });
                    setShareTokenInfo(null);
                    setShareStatusNote("Share link revoked.");
                  }}
                  className="px-2.5 py-1.5 border border-red-300 text-red-700 rounded-xs cursor-pointer"
                >
                  Revoke Link
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleNativeFileShare()}
                className="px-3 py-1.5 bg-emerald-700 text-white font-semibold rounded-xs cursor-pointer"
              >
                Send PDF on WhatsApp
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Direct PDF Sender — QR Code Link Modal */}
      {waQrModalOpen && (
        <div className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xs max-w-md w-full p-5 space-y-4 text-xs shadow-xl">
            <div className="flex justify-between items-center border-b border-slate-200 pb-2.5">
              <div>
                <div className="font-bold text-sm text-slate-900">
                  Link WhatsApp for Direct PDF Billing
                </div>
                <div className="text-[11px] text-slate-500">
                  One-time link — automatically sends the full invoice PDF directly to customer numbers
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWaQrModalOpen(false);
                  setPendingWaBill(null);
                }}
                className="text-slate-500 hover:text-slate-900 font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>

            {pendingWaBill && (
              <div className="p-2.5 bg-blue-50 border border-blue-200 text-blue-900 rounded-xs text-[11px]">
                <strong>Queued to send automatically:</strong> Bill{" "}
                <span className="font-mono font-bold">{pendingWaBill.billNumber}</span> PDF to{" "}
                <strong>{pendingWaBill.customerName}</strong> as soon as you scan the QR code below.
              </div>
            )}

            {waState.isReady ? (
              <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xs text-center space-y-2">
                <div className="text-sm font-bold text-emerald-800">
                  ✅ WhatsApp Connected
                </div>
                {waState.connectedUser && (
                  <div className="text-xs text-emerald-700 font-mono">
                    Linked Number: +{waState.connectedUser}
                  </div>
                )}
                <p className="text-[11px] text-emerald-700">
                  Clicking &ldquo;WhatsApp PDF&rdquo; on any bill will immediately send the generated PDF file directly to the customer&apos;s WhatsApp chat.
                </p>
                <div className="pt-2 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch("/api/whatsapp", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "RESET" }),
                      });
                      if (res.ok) setWaState(await res.json());
                    }}
                    className="px-3 py-1.5 border border-red-300 bg-white text-red-700 rounded-xs font-semibold cursor-pointer"
                  >
                    Disconnect / Change Number
                  </button>
                  <button
                    type="button"
                    onClick={() => setWaQrModalOpen(false)}
                    className="px-4 py-1.5 bg-emerald-700 text-white rounded-xs font-semibold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-center">
                {waState.qrDataUrl ? (
                  <div className="flex flex-col items-center space-y-2">
                    <div className="p-3 bg-white border-2 border-emerald-500 rounded-xs inline-block">
                      <img
                        src={waState.qrDataUrl}
                        alt="WhatsApp QR Code"
                        className="w-60 h-60 object-contain"
                      />
                    </div>
                    <div className="text-xs font-semibold text-slate-800">
                      Scan with WhatsApp on your phone:
                    </div>
                    <ol className="text-[11px] text-slate-600 text-left space-y-1 bg-slate-50 p-3 rounded-xs border border-slate-200 w-full">
                      <li>1. Open <strong>WhatsApp</strong> on your phone</li>
                      <li>2. Tap <strong>Menu (⋮) or Settings</strong> &rarr; <strong>Linked Devices</strong></li>
                      <li>3. Tap <strong>Link a Device</strong> and point your camera at this QR code</li>
                    </ol>
                  </div>
                ) : (
                  <div className="py-10 space-y-2 text-slate-600">
                    <div className="text-xs font-semibold animate-pulse">
                      Generating WhatsApp QR Code...
                    </div>
                    {waState.lastError && (
                      <div className="text-[11px] text-red-600">{waState.lastError}</div>
                    )}
                  </div>
                )}

                <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch("/api/whatsapp", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "RESET" }),
                      });
                      if (res.ok) setWaState(await res.json());
                    }}
                    className="px-2.5 py-1 text-[11px] border border-slate-300 text-slate-700 rounded-xs cursor-pointer"
                  >
                    Refresh QR Code
                  </button>
                  <span className="text-[11px] text-slate-500">
                    Status: <strong className="uppercase">{waState.status}</strong>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Consolidated Customer Statement Modal */}
      {consolidatedStmt && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xs max-w-2xl w-full max-h-[85vh] overflow-y-auto p-4 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b border-slate-200 pb-2">
              <span className="font-bold text-sm">
                Consolidated Statement — {consolidatedStmt.customer.name}
              </span>
              <button
                type="button"
                onClick={() => setConsolidatedStmt(null)}
                className="px-2 py-1 bg-slate-200 rounded-xs cursor-pointer"
              >
                Close
              </button>
            </div>
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300 text-left">
                  <th className="p-1.5">Bill #</th>
                  <th className="p-1.5">Date</th>
                  <th className="p-1.5 text-right">Billed Fine</th>
                  <th className="p-1.5 text-right">Out Fine</th>
                  <th className="p-1.5 text-right">Billed ₹</th>
                  <th className="p-1.5 text-right">Out ₹</th>
                </tr>
              </thead>
              <tbody>
                {consolidatedStmt.bills.map((b) => (
                  <tr key={b.id} className="border-b border-slate-100">
                    <td className="p-1.5 font-mono font-semibold">{b.billNumber}</td>
                    <td className="p-1.5">{b.billDate}</td>
                    <td className="p-1.5 text-right font-mono">{b.totalFineGold} g</td>
                    <td className="p-1.5 text-right font-mono font-semibold">{b.outstandingFine} g</td>
                    <td className="p-1.5 text-right font-mono">₹{b.totalCashRupees}</td>
                    <td className="p-1.5 text-right font-mono font-semibold">₹{b.outstandingInr}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-xs grid grid-cols-2 gap-2">
              <div><strong>Net Outstanding Fine:</strong> {consolidatedStmt.totals.netOutstandingFine} g</div>
              <div><strong>Unallocated Gold Credit:</strong> {consolidatedStmt.totals.unallocatedGoldCredit} g</div>
              <div><strong>Net Outstanding INR:</strong> ₹{consolidatedStmt.totals.netOutstandingInr}</div>
              <div><strong>Unallocated Cash Credit:</strong> ₹{consolidatedStmt.totals.unallocatedCashCredit}</div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function BillingPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-slate-600">Loading billing...</div>}>
      <BillingWorkspaceInner />
    </Suspense>
  );
}

