"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AppShell, AppShellUser } from "@/components/AppShell";
import {
  fetchActorCached,
  fetchCachedJson,
  getCachedActor,
  getCachedJson,
} from "@/lib/client-cache";
import { formatWeight3 } from "@/lib/decimal";
import { getTodayBusinessDateString } from "@/lib/date-and-export";
import {
  compressImageFileForUpload,
  safeParseJsonResponse,
} from "@/lib/image-upload";
import { buildWhatsAppSendUrl } from "@/lib/whatsapp-link";

type OrderTab = "ALL" | "ONGOING" | "COMPLETED" | "DELIVERED" | "CANCELLED";

function formatTimeIST(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

interface FineConvention {
  mode: "UNCONFIGURED" | "FINE_EQUIVALENT" | "PHYSICAL_AT_CONFIGURED_TOUCH";
  configuredTouch: string | null;
  finePurityId: string;
  finePurityCode: string;
  finePurityLabel: string;
  destinationAccountCode: string;
  destinationAccountName: string;
}

interface OrderRow {
  id: string;
  bagNumber: string;
  orderName: string;
  photoUrl?: string | null;
  date: string;
  status: string;
  displayTabStatus: OrderTab;
  billingStatus: string;
  deliveryStatus: string;
  purityLabel: string;
  touchPercent: string;
  grossWeight: string;
  netWeight: string;
  billId: string | null;
  billNumber: string | null;
  billLink: string | null;
  viewLink: string;
}

interface BillRow {
  id: string;
  billNumber: string;
  date: string;
  createdAt?: string;
  originalFineCharge: string;
  settledFine: string;
  remainingFine: string;
  totalCashRupees: string;
  settledInr: string;
  remainingInr: string;
  status: string;
  documentStatus: string;
  settlementStatus: string;
  previewHtml: string | null;
  issuedSnapshot: {
    previousOutstandingFine: string;
    previousAdvanceFine: string;
    newBillChargeFine: string;
    advanceAppliedFine: string;
    newReceiptAppliedFine: string;
    totalOutstandingAfterIssuanceFine: string;
    remainingAdvanceAfterIssuanceFine: string;
  };
  livePaymentStatus: {
    originalFineCharge: string;
    liveSettledFine: string;
    liveRemainingFine: string;
    liveSettlementStatus: string;
  };
  linesCount: number;
}

interface StatementRow {
  id: string;
  date: string;
  eventType: string;
  reference: string;
  description: string;
  goldCharged: string;
  goldReceivedCredit: string;
  allocationAdjustment: string;
  runningGoldDue: string;
  runningAdvanceAvailable: string;
  runningBalanceLabel: string;
  isAllocationOnly: boolean;
}

interface ProfileWorkspace {
  customer: {
    id: string;
    customerCode: string;
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    gstNumber: string | null;
    notes: string | null;
  };
  summaryCards: {
    goldDue: string;
    advanceAvailable: string;
    totalGoldReceivedHistorical: string;
    grossGoldReceivedHistorical: string;
    totalFineRefunded: string;
    inrDue: string;
    inrAdvance: string;
  };
  fineReceiptConvention: FineConvention;
  orderCounts: Record<OrderTab, number>;
  orders: OrderRow[];
  bills: BillRow[];
  unpaidBills: BillRow[];
  statement: {
    monthFilter: string | null;
    openingDues: string;
    openingAdvance: string;
    openingBalanceLabel: string;
    periodTotalCharged: string;
    periodTotalActualGoldReceived: string;
    closingDues: string;
    closingAvailableAdvance: string;
    periodClosingDues: string;
    periodClosingAdvance: string;
    rows: StatementRow[];
  };
  transactionHistory: {
    goldReceipts: Array<{
      id: string;
      receiptNumber: string;
      businessDate: string;
      createdAt?: string;
      totalGrossWeight: string;
      totalFineWeight: string;
      unallocatedFineWeight: string;
      refundedFineWeight: string;
      inputModeSnapshot: string;
      physicalWeightProvided: boolean;
      status: string;
      referenceNumber: string | null;
      notes: string | null;
      reversalReason: string | null;
    }>;
    cashReceipts: Array<{
      id: string;
      receiptNumber: string;
      businessDate: string;
      createdAt?: string;
      amountRupees: string;
      unallocatedRupees: string;
      paymentMode: string;
      status: string;
      referenceNumber: string | null;
      notes: string | null;
    }>;
    allocations: Array<{
      id: string;
      billId: string;
      billNumber: string;
      goldReceiptId: string | null;
      goldReceiptNumber: string | null;
      cashReceiptId: string | null;
      allocatedFineWeight: string;
      allocatedRupees: string;
      status: string;
      businessDate: string;
      createdAt?: string;
      notes: string | null;
      undoReason: string | null;
    }>;
  };
}

export default function CustomerProfilePage() {
  const params = useParams<{ id: string }>();
  const customerId = params?.id || "";
  const router = useRouter();

  const [actor, setActor] = useState<AppShellUser | null>(() => getCachedActor());
  const [workspace, setWorkspace] = useState<ProfileWorkspace | null>(() =>
    customerId
      ? getCachedJson<ProfileWorkspace>(
          `/api/customers?customerId=${encodeURIComponent(customerId)}&orderTab=ALL`
        )
      : null
  );
  const [loading, setLoading] = useState(!workspace);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Filters
  const [orderTab, setOrderTab] = useState<OrderTab>("ALL");
  const [activeSection, setActiveSection] = useState<
    "ALL" | "ORDERS" | "BILLS" | "RECEIPTS"
  >("BILLS");
  const [monthFilter, setMonthFilter] = useState<string>("");
  const [previewOrderPhoto, setPreviewOrderPhoto] = useState<{
    url: string;
    title: string;
  } | null>(null);

  // Edit Customer Form
  const [isEditingCustomer, setIsEditingCustomer] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [savingCustomer, setSavingCustomer] = useState(false);

  // Simple Gold Entry Form (Toggleable)
  const [showReceiptForm, setShowReceiptForm] = useState(false);
  const [receiptFormMode, setReceiptFormMode] = useState<
    "RECEIVE_FINE" | "ADD_ADVANCE"
  >("RECEIVE_FINE");
  const [amountReceived, setAmountReceived] = useState<string>("");
  const [receiptDate, setReceiptDate] = useState<string>(() =>
    getTodayBusinessDateString()
  );
  const [referenceNumber, setReferenceNumber] = useState<string>("");
  const [receiptNotes, setReceiptNotes] = useState<string>("");
  const [showOptionalPhysical, setShowOptionalPhysical] = useState(false);
  const [physicalWeightOverride, setPhysicalWeightOverride] =
    useState<string>("");
  const [touchPercentOverride, setTouchPercentOverride] = useState<string>("");

  // Split Gold + Cash settlement for fine gold
  const [splitCashEnabled, setSplitCashEnabled] = useState(false);
  const [cashSettledFine, setCashSettledFine] = useState<string>("");
  const [goldRatePerGram, setGoldRatePerGram] = useState<string>("");
  const [splitCashAmount, setSplitCashAmount] = useState<string>("");
  const [splitCashMode, setSplitCashMode] = useState<"CASH" | "UPI" | "BANK">(
    "CASH"
  );
  const [printingSplitReceipt, setPrintingSplitReceipt] = useState<{
    goldReceiptNumber: string | null;
    cashReceiptNumber: string | null;
    businessDate: string;
    pendingBeforeFine: string;
    goldReceivedFine: string;
    cashSettledFine: string;
    cashAmountRupees: string;
    goldRatePerGram: string;
    pendingAfterFine: string;
    paymentMode: string;
    notes: string;
  } | null>(null);

  // Optional Advanced "Choose Bills" section
  const [showChooseBills, setShowChooseBills] = useState(false);
  const [allocationMode, setAllocationMode] = useState<
    "OLDEST_FIRST" | "CHOOSE_BILLS" | "NONE"
  >("OLDEST_FIRST");
  const [selectedBillIds, setSelectedBillIds] = useState<string[]>([]);
  const [postingReceipt, setPostingReceipt] = useState(false);

  // Owner Convention Settings (hidden unless opened)
  const [showConventionSettings, setShowConventionSettings] = useState(false);
  const [convMode, setConvMode] = useState<
    "FINE_EQUIVALENT" | "PHYSICAL_AT_CONFIGURED_TOUCH"
  >("FINE_EQUIVALENT");
  const [convTouch, setConvTouch] = useState<string>("99.90");
  const [savingConvention, setSavingConvention] = useState(false);

  // Apply Existing Advance to Bill modal
  const [settlingBillId, setSettlingBillId] = useState<string | null>(null);
  const [settleAmountFine, setSettleAmountFine] = useState<string>("");
  const [postingSettlement, setPostingSettlement] = useState(false);

  // Bill Viewer (Original Issued Document vs Live Status)
  const [viewingBill, setViewingBill] = useState<BillRow | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState<
    ProfileWorkspace["transactionHistory"]["goldReceipts"][number] | null
  >(null);
  const [billViewTab, setBillViewTab] = useState<
    "ISSUED_DOCUMENT" | "LIVE_STATUS"
  >("ISSUED_DOCUMENT");

  // Refund Advance Form
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundFineWeight, setRefundFineWeight] = useState<string>("");
  const [refundPhysicalWeight, setRefundPhysicalWeight] = useState<string>("");
  const [refundReason, setRefundReason] = useState<string>("");
  const [postingRefund, setPostingRefund] = useState(false);
  const [lastRefundReceipt, setLastRefundReceipt] = useState<{
    refundNumber: string;
    date: string;
    customerName: string;
    customerPhone: string | null;
    refundedFineWeight: string;
    remainingAdvance: string;
    reason: string;
  } | null>(null);

  // Cash / INR Recovery & Advance Form
  const [showCashModal, setShowCashModal] = useState(false);
  const [cashFormMode, setCashFormMode] = useState<"RECEIVE_CASH" | "ADD_CASH_ADVANCE">("RECEIVE_CASH");
  const [cashAmountRupees, setCashAmountRupees] = useState("");
  const [cashPaymentMode, setCashPaymentMode] = useState<"CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE">("CASH");
  const [cashRef, setCashRef] = useState("");
  const [cashNotes, setCashNotes] = useState("");
  const [postingCash, setPostingCash] = useState(false);
  const [lastCashReceipt, setLastCashReceipt] = useState<{
    receiptNumber: string;
    date: string;
    customerName: string;
    customerPhone: string | null;
    amountRupees: string;
    unallocatedRupees: string;
    paymentMode: string;
    notes: string;
  } | null>(null);

  // Direct Bill Form (without creating orders)
  interface DirectBillLineDraft {
    description: string;
    photoUrl: string;
    touchPercent: string;
    grossWeight: string;
    stoneWeight: string;
    adWeight: string;
    wastagePercent: string;
    makingChargesRupees: string;
  }
  const [showDirectBillForm, setShowDirectBillForm] = useState(false);
  const [directBillDate, setDirectBillDate] = useState(
    getTodayBusinessDateString()
  );
  const [directBillNotes, setDirectBillNotes] = useState("");
  const [directAdminMakingCharge, setDirectAdminMakingCharge] = useState("");
  const [directAdditionalRupees, setDirectAdditionalRupees] = useState("");
  const [directAdditionalRupeesNote, setDirectAdditionalRupeesNote] =
    useState("Additional Charges");
  const [directApplyAdvance, setDirectApplyAdvance] = useState(false);
  const [directAdvanceAmount, setDirectAdvanceAmount] = useState("");
  const [directLines, setDirectLines] = useState<DirectBillLineDraft[]>([
    {
      description: "",
      photoUrl: "",
      touchPercent: "92",
      grossWeight: "",
      stoneWeight: "0",
      adWeight: "0",
      wastagePercent: "4",
      makingChargesRupees: "0",
    },
  ]);
  const [postingDirectBill, setPostingDirectBill] = useState(false);
  const [uploadingLineIdx, setUploadingLineIdx] = useState<number | null>(null);

  const loadWorkspace = useCallback(
    async (force = false) => {
      if (!customerId) return;
      if (!workspace || force) setLoading(true);
      try {
        const qs = new URLSearchParams({
          customerId,
          orderTab,
        });
        if (monthFilter) qs.set("monthFilter", monthFilter);
        const url = `/api/customers?${qs.toString()}`;

        const [resolvedActor, data] = await Promise.all([
          fetchActorCached(),
          fetchCachedJson<ProfileWorkspace & { ok?: boolean; error?: string }>(
            url,
            { force }
          ),
        ]);

        if (!resolvedActor) {
          router.push(`/login?redirect=/customers/${customerId}`);
          return;
        }
        setActor(resolvedActor);

        if (!data.ok) {
          setError(data.error || "Failed to load customer profile");
        } else {
          setWorkspace(data);
          setEditName(data.customer.name || "");
          setEditPhone(data.customer.phone || "");
          setEditEmail(data.customer.email || "");
          setEditAddress(data.customer.address || "");
          if (data.fineReceiptConvention?.mode !== "UNCONFIGURED") {
            setConvMode(data.fineReceiptConvention.mode);
            if (data.fineReceiptConvention.configuredTouch) {
              setConvTouch(
                Number(data.fineReceiptConvention.configuredTouch).toFixed(2)
              );
            }
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Network error");
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customerId, orderTab, monthFilter, router]
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Live calculation for Receipt Preview
  const liveReceiptPreview = useMemo(() => {
    if (!workspace) return null;
    const conv = workspace.fineReceiptConvention;
    const currentDue = Number(workspace.summaryCards.goldDue || 0);
    const currentAdv = Number(workspace.summaryCards.advanceAvailable || 0);
    const rawEntered = Number(amountReceived || 0);
    if (!Number.isFinite(rawEntered) || rawEntered <= 0) {
      return {
        currentGoldDue: currentDue,
        fineCredited: 0,
        settlingBills: 0,
        remainingDue: currentDue,
        advanceAfterSettlement: currentAdv,
        newAdvanceFromReceipt: 0,
        physicalToAdmin: null as number | null,
        unselectedBillsCount: 0,
        unselectedBillsFine: 0,
      };
    }

    let fineCredited = rawEntered;
    let physicalToAdmin: number | null = null;

    if (conv.mode === "PHYSICAL_AT_CONFIGURED_TOUCH") {
      const touch = Number(conv.configuredTouch || 100);
      physicalToAdmin = rawEntered;
      fineCredited = Number(((rawEntered * touch) / 100).toFixed(4));
    } else {
      fineCredited = Number(rawEntered.toFixed(4));
      if (showOptionalPhysical && Number(physicalWeightOverride || 0) > 0) {
        physicalToAdmin = Number(physicalWeightOverride);
      }
    }

    const unpaidOldestFirst = [...workspace.unpaidBills].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    let remainingToAllocate = fineCredited;
    let settlingBills = 0;
    let unselectedBillsCount = 0;
    let unselectedBillsFine = 0;

    if (allocationMode === "NONE") {
      for (const b of unpaidOldestFirst) {
        const rem = Number(b.remainingFine || 0);
        if (rem > 0) {
          unselectedBillsCount++;
          unselectedBillsFine += rem;
        }
      }
    } else {
      const selectedSet = new Set(selectedBillIds);
      for (const b of unpaidOldestFirst) {
        const rem = Number(b.remainingFine || 0);
        if (rem <= 0) continue;
        if (allocationMode === "CHOOSE_BILLS" && !selectedSet.has(b.id)) {
          unselectedBillsCount++;
          unselectedBillsFine += rem;
          continue;
        }
        const alloc = Math.min(remainingToAllocate, rem);
        remainingToAllocate = Math.max(
          0,
          Number((remainingToAllocate - alloc).toFixed(4))
        );
        settlingBills = Number((settlingBills + alloc).toFixed(4));
      }
    }

    const remainingDue = Math.max(
      0,
      Number((currentDue - settlingBills).toFixed(4))
    );
    const advanceAfterSettlement = Number(
      (currentAdv + remainingToAllocate).toFixed(4)
    );

    return {
      currentGoldDue: currentDue,
      fineCredited,
      settlingBills,
      remainingDue,
      advanceAfterSettlement,
      newAdvanceFromReceipt: remainingToAllocate,
      physicalToAdmin,
      unselectedBillsCount,
      unselectedBillsFine,
    };
  }, [
    workspace,
    amountReceived,
    showOptionalPhysical,
    physicalWeightOverride,
    allocationMode,
    selectedBillIds,
  ]);

  async function handleUpdateCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    setError(null);
    setMessage(null);
    setSavingCustomer(true);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_CUSTOMER",
          customerId: workspace.customer.id,
          name: editName,
          phone: editPhone,
          email: editEmail,
          address: editAddress,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to update customer");
      } else {
        setIsEditingCustomer(false);
        setMessage("Customer details updated.");
        await loadWorkspace();
      }
    } finally {
      setSavingCustomer(false);
    }
  }

  async function handleSaveConvention(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSavingConvention(true);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CONFIGURE_FINE_CONVENTION",
          mode: convMode,
          configuredTouch:
            convMode === "PHYSICAL_AT_CONFIGURED_TOUCH" ? convTouch : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to save receipt convention");
      } else {
        setShowConventionSettings(false);
        setMessage(
          convMode === "FINE_EQUIVALENT"
            ? "Saved: Customer receipts are entered in Fine Gold grams (g fine)."
            : `Saved: Customer receipts are entered as physical weight at ${convTouch}% touch.`
        );
        await loadWorkspace();
      }
    } finally {
      setSavingConvention(false);
    }
  }

  async function handleConfirmReceipt(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    setError(null);
    setMessage(null);
    setPostingReceipt(true);
    try {
      // Require explicit one-time owner setup if fine receipt convention is unconfigured
      if (workspace.fineReceiptConvention.mode === "UNCONFIGURED") {
        setShowConventionSettings(true);
        setError(
          "One-time setup required: please select whether fine gold receipts are entered as Fine Equivalent (g fine) or Physical Weight at a fixed touch."
        );
        setPostingReceipt(false);
        return;
      }

      if (
        receiptFormMode === "RECEIVE_FINE" &&
        splitCashEnabled &&
        Number(cashSettledFine || 0) > 0
      ) {
        const splitRes = await fetch("/api/customers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "RECEIVE_SPLIT_GOLD_AND_CASH",
            customerId: workspace.customer.id,
            goldFineReceived: amountReceived || "0",
            cashSettledFine,
            cashAmountRupees: splitCashAmount,
            goldRatePerGram: goldRatePerGram || "0",
            paymentMode: splitCashMode,
            businessDate: receiptDate,
            referenceNumber: referenceNumber || undefined,
            notes: receiptNotes || undefined,
            allocationMode:
              allocationMode === "CHOOSE_BILLS" ? "CHOOSE_BILLS" : "OLDEST_FIRST",
            selectedBillIds:
              allocationMode === "CHOOSE_BILLS" ? selectedBillIds : undefined,
            idempotencyKey: `cgr_split_${workspace.customer.id}_${Date.now()}`,
          }),
        });
        const splitData = await splitRes.json();
        if (!splitRes.ok || !splitData.ok) {
          setError(splitData.error || "Failed to record split gold + cash receipt");
        } else {
          setPrintingSplitReceipt({
            goldReceiptNumber: splitData.goldReceiptNumber ?? null,
            cashReceiptNumber: splitData.cashReceiptNumber ?? null,
            businessDate: splitData.businessDate,
            pendingBeforeFine: splitData.pendingBeforeFine,
            goldReceivedFine: splitData.goldReceivedFine,
            cashSettledFine: splitData.cashSettledFine,
            cashAmountRupees: splitData.cashAmountRupees,
            goldRatePerGram: splitData.goldRatePerGram,
            pendingAfterFine: splitData.pendingAfterFine,
            paymentMode: splitData.paymentMode,
            notes: splitData.notes || "",
          });
          setAmountReceived("");
          setCashSettledFine("");
          setGoldRatePerGram("");
          setSplitCashAmount("");
          setSplitCashEnabled(false);
          setReferenceNumber("");
          setReceiptNotes("");
          setShowReceiptForm(false);
          setMessage(
            `Saved Split Receipt: +${formatWeight3(
              splitData.goldReceivedFine
            )}g Gold added to Admin Stock + ${formatWeight3(
              splitData.cashSettledFine
            )}g settled via ₹${splitData.cashAmountRupees} ${splitData.paymentMode}.`
          );
          await loadWorkspace();
        }
        return;
      }

      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RECEIVE_FINE_GOLD",
          customerId: workspace.customer.id,
          amountReceived,
          physicalWeightOverride:
            showOptionalPhysical && physicalWeightOverride
              ? physicalWeightOverride
              : undefined,
          touchPercentOverride:
            showOptionalPhysical && touchPercentOverride
              ? touchPercentOverride
              : undefined,
          businessDate: receiptDate,
          referenceNumber: referenceNumber || undefined,
          notes:
            receiptNotes ||
            (receiptFormMode === "ADD_ADVANCE"
              ? "Customer Fine Gold Advance"
              : "Fine Gold Received"),
          allocationMode,
          selectedBillIds:
            allocationMode === "CHOOSE_BILLS" ? selectedBillIds : undefined,
          idempotencyKey: `cgr_${workspace.customer.id}_${Date.now()}`,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to record gold receipt");
      } else {
        setAmountReceived("");
        setReferenceNumber("");
        setReceiptNotes("");
        setPhysicalWeightOverride("");
        setTouchPercentOverride("");
        setShowReceiptForm(false);
        setMessage(
          `Saved Receipt ${data.receiptNumber}: +${formatWeight3(
            data.totalFineWeight
          )}g Fine Gold added to Admin Stock.`
        );
        await loadWorkspace();
      }
    } finally {
      setPostingReceipt(false);
    }
  }

  async function handleApplyExistingAdvanceToBill(bill: BillRow) {
    if (!workspace) return;
    setError(null);
    setMessage(null);
    setPostingSettlement(true);
    try {
      const openReceipts = workspace.transactionHistory.goldReceipts.filter(
        (r) => r.status === "POSTED" && Number(r.unallocatedFineWeight) > 0
      );
      if (openReceipts.length === 0) {
        setError(
          "No advance available. Click 'Collect / Recover Gold' to receive gold."
        );
        return;
      }
      let remainingToSettle = Number(
        settleAmountFine || bill.remainingFine || 0
      );
      for (const rcp of openReceipts) {
        if (remainingToSettle <= 0) break;
        const avail = Number(rcp.unallocatedFineWeight);
        const applyAmt = Math.min(avail, remainingToSettle);
        if (applyAmt <= 0) continue;
        const res = await fetch("/api/customers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "ALLOCATE_PAYMENT",
            goldReceiptId: rcp.id,
            allocations: [{ billId: bill.id, amount: applyAmt.toFixed(4) }],
            notes: `Settled ${bill.billNumber} from advance (${rcp.receiptNumber})`,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Failed to apply advance");
        }
        remainingToSettle = Number((remainingToSettle - applyAmt).toFixed(4));
      }
      setSettlingBillId(null);
      setSettleAmountFine("");
      setMessage(`Applied advance to Bill ${bill.billNumber}.`);
      await loadWorkspace(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to settle bill");
    } finally {
      setPostingSettlement(false);
    }
  }

  async function handleDirectPhotoUpload(idx: number, file: File) {
    setUploadingLineIdx(idx);
    setError(null);
    try {
      const compressed = await compressImageFileForUpload(file);
      const formData = new FormData();
      formData.append("file", compressed);
      const res = await fetch("/api/uploads", {
        method: "POST",
        body: formData,
      });
      const data = await safeParseJsonResponse<{
        ok?: boolean;
        publicUrl?: string;
        url?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Photo upload failed");
      }
      const uploadedUrl = data.publicUrl || data.url || "";
      setDirectLines((prev) =>
        prev.map((l, i) => (i === idx ? { ...l, photoUrl: uploadedUrl } : l))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload photo");
    } finally {
      setUploadingLineIdx(null);
    }
  }

  function sendCashReceiptWhatsApp(r: {
    receiptNumber: string;
    date: string;
    customerName: string;
    customerPhone: string | null;
    amountRupees: string;
    unallocatedRupees: string;
    paymentMode: string;
    notes?: string | null;
  }) {
    const lines = [
      `*AM Jewellery — Cash Receipt*`,
      `Receipt #: ${r.receiptNumber} (${r.date})`,
      `Customer: ${r.customerName}`,
      `Cash Received (${r.paymentMode}): ₹${Number(r.amountRupees || 0).toFixed(2)}`,
      ...(Number(r.unallocatedRupees || 0) > 0
        ? [`Cash Advance Balance: ₹${Number(r.unallocatedRupees).toFixed(2)}`]
        : []),
      ...(workspace
        ? [`Remaining Cash Due: ₹${Number(workspace.summaryCards.inrDue || 0).toFixed(2)}`]
        : []),
      ...(r.notes ? [`Note: ${r.notes}`] : []),
    ];
    const url = buildWhatsAppSendUrl(r.customerPhone, lines.join("\n"));
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function printCashReceipt(r: {
    receiptNumber: string;
    date: string;
    customerName: string;
    amountRupees: string;
    unallocatedRupees: string;
    paymentMode: string;
    notes?: string | null;
  }) {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Cash Receipt ${r.receiptNumber}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
            .box { border: 2px solid #222; border-radius: 8px; padding: 20px; max-width: 420px; margin: 0 auto; }
            h2 { margin: 0 0 4px; font-size: 18px; text-align: center; }
            .sub { text-align: center; font-size: 12px; color: #555; margin-bottom: 16px; }
            .row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px dashed #ddd; font-size: 13px; }
            .row strong { font-family: monospace; }
            .sig { margin-top: 28px; display: flex; justify-content: space-between; font-size: 11px; color: #555; }
          </style>
        </head>
        <body>
          <div class="box">
            <h2>AM JEWELLERY</h2>
            <div class="sub">Cash / INR Payment Receipt</div>
            <div class="row"><span>Receipt No.:</span><strong>${r.receiptNumber}</strong></div>
            <div class="row"><span>Date:</span><strong>${r.date}</strong></div>
            <div class="row"><span>Customer:</span><strong>${r.customerName}</strong></div>
            <div class="row"><span>Mode:</span><strong>${r.paymentMode}</strong></div>
            <div class="row"><span>Amount Received:</span><strong>₹${Number(r.amountRupees || 0).toFixed(2)}</strong></div>
            <div class="row"><span>Unallocated Advance:</span><strong>₹${Number(r.unallocatedRupees || 0).toFixed(2)}</strong></div>
            <div class="row"><span>Notes:</span><span>${r.notes || "-"}</span></div>
            <div class="sig"><span>Customer Signature</span><span>Authorized Signature</span></div>
          </div>
        </body>
      </html>
    `);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 250);
  }

  async function handleRecordCashReceipt(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace || postingCash) return;
    setError(null);
    setMessage(null);
    setPostingCash(true);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RECORD_CASH_RECEIPT",
          customerId: workspace.customer.id,
          amountRupees: cashAmountRupees,
          paymentMode: cashPaymentMode,
          referenceNumber: cashRef || undefined,
          notes: cashNotes || undefined,
          allocationMode:
            cashFormMode === "ADD_CASH_ADVANCE" ? "NONE" : "OLDEST_FIRST",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to record cash receipt");
      } else {
        const info = {
          receiptNumber: String(data.receiptNumber || ""),
          date: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
          customerName: workspace.customer.name,
          customerPhone: workspace.customer.phone || null,
          amountRupees: String(data.amountRupees || cashAmountRupees),
          unallocatedRupees: String(data.unallocatedRupees || "0.00"),
          paymentMode: cashPaymentMode,
          notes: cashNotes,
        };
        setShowCashModal(false);
        setCashAmountRupees("");
        setCashRef("");
        setCashNotes("");
        setLastCashReceipt(info);
        setMessage(
          `Recorded Cash Receipt ${info.receiptNumber}: ₹${Number(info.amountRupees).toFixed(2)}.`
        );
        await loadWorkspace();
      }
    } finally {
      setPostingCash(false);
    }
  }

  function sendRefundReceiptWhatsApp(r: NonNullable<typeof lastRefundReceipt>) {
    const lines = [
      `*AM Jewellery — Advance Gold Refund Receipt*`,
      `Refund #: ${r.refundNumber} (${r.date})`,
      `Customer: ${r.customerName}`,
      `Advance Gold Refunded: ${formatWeight3(r.refundedFineWeight)} g fine`,
      `Remaining Advance Balance: ${formatWeight3(r.remainingAdvance)} g fine`,
      ...(r.reason ? [`Reason: ${r.reason}`] : []),
    ];
    const url = buildWhatsAppSendUrl(r.customerPhone, lines.join("\n"));
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function printRefundReceipt(r: NonNullable<typeof lastRefundReceipt>) {
    const win = window.open("", "_blank", "width=520,height=600");
    if (!win) return;
    win.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Refund Receipt ${r.refundNumber}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
            .box { border: 2px solid #222; border-radius: 8px; padding: 20px; max-width: 420px; margin: 0 auto; }
            h2 { margin: 0 0 4px; font-size: 18px; text-align: center; }
            .sub { text-align: center; font-size: 12px; color: #555; margin-bottom: 16px; }
            .row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px dashed #ddd; font-size: 13px; }
            .row strong { font-family: monospace; }
            .sig { margin-top: 28px; display: flex; justify-content: space-between; font-size: 11px; color: #555; }
          </style>
        </head>
        <body>
          <div class="box">
            <h2>AM JEWELLERY</h2>
            <div class="sub">Advance Gold Refund Receipt</div>
            <div class="row"><span>Refund No.:</span><strong>${r.refundNumber}</strong></div>
            <div class="row"><span>Date:</span><strong>${r.date}</strong></div>
            <div class="row"><span>Customer:</span><strong>${r.customerName}</strong></div>
            <div class="row"><span>Gold Refunded:</span><strong>${formatWeight3(r.refundedFineWeight)} g fine</strong></div>
            <div class="row"><span>Remaining Advance:</span><strong>${formatWeight3(r.remainingAdvance)} g fine</strong></div>
            <div class="row"><span>Reason:</span><span>${r.reason || "-"}</span></div>
            <div class="sig"><span>Customer Signature</span><span>Authorized Signature</span></div>
          </div>
          <script>window.onload = function() { setTimeout(function() { window.print(); }, 200); };</script>
        </body>
      </html>
    `);
    win.document.close();
  }

  function sendCustomerReceiptWhatsApp(
    r: ProfileWorkspace["transactionHistory"]["goldReceipts"][number]
  ) {
    if (!workspace) return;
    const totalF = Number(r.totalFineWeight || 0);
    const unallocF = Number(r.unallocatedFineWeight || 0);
    const refundedF = Number(r.refundedFineWeight || 0);
    const settledF = Math.max(0, totalF - unallocF - refundedF);
    const timeStr = formatTimeIST(r.createdAt);
    const lines = [
      `*AM Jewellery — Gold Receipt*`,
      `Receipt #: ${r.receiptNumber} (${r.businessDate}${timeStr ? ` • ${timeStr}` : ""})`,
      `Customer: ${workspace.customer.name}`,
      `Fine Gold Received: +${formatWeight3(totalF)} g fine`,
      ...(settledF > 0.0001
        ? [`Settled Against Pending Bills: -${formatWeight3(settledF)} g fine`]
        : []),
      ...(unallocF > 0
        ? [`Advance Balance Left: ${formatWeight3(unallocF)} g fine`]
        : []),
      `Remaining Gold Due: ${formatWeight3(workspace.summaryCards.goldDue)} g fine`,
      ...(r.notes ? [`Note: ${r.notes}`] : []),
    ];
    const url = buildWhatsAppSendUrl(workspace.customer.phone, lines.join("\n"));
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function handleCreateDirectBill(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace || postingDirectBill) return;
    setError(null);
    setMessage(null);
    setPostingDirectBill(true);
    try {
      const validLines = directLines.filter((l) => l.description.trim() !== "");
      if (validLines.length === 0) {
        throw new Error("Please enter at least one item name / description.");
      }
      const apiLines: Array<Record<string, unknown>> = validLines.map((l) => {
        const gross = Number(l.grossWeight || 0);
        const stone = Number(l.stoneWeight || 0);
        const ad = Number(l.adWeight || 0);
        const net = Math.max(0, gross + stone + ad);
        return {
          lineType: "MANUAL_SERVICE",
          description: l.description.trim(),
          photoUrl: l.photoUrl || null,
          touchPercent: Number(l.touchPercent || 0).toFixed(2),
          grossWeight: gross.toFixed(3),
          stoneWeight: stone.toFixed(3),
          adWeight: ad.toFixed(3),
          netWeight: net.toFixed(3),
          makingPercentagePoints: Number(l.wastagePercent || 0).toFixed(2),
          makingChargesRupees: Number(l.makingChargesRupees || 0).toFixed(2),
        };
      });

      if (Number(directAdditionalRupees || 0) > 0) {
        apiLines.push({
          lineType: "MANUAL_SERVICE",
          description:
            directAdditionalRupeesNote.trim() || "Additional Charges",
          makingChargesRupees: Number(directAdditionalRupees).toFixed(2),
        });
      }

      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "POST_BILL_AND_DELIVER",
          customerId,
          billDate: directBillDate,
          billType: "MANUAL_COMMERCIAL",
          notes: directBillNotes.trim() || undefined,
          adminMakingChargeRupees: Number(directAdminMakingCharge || 0),
          applyFineAdvance:
            directApplyAdvance && Number(directAdvanceAmount || 0) > 0,
          customAdvanceFineAmount:
            directApplyAdvance && Number(directAdvanceAmount || 0) > 0
              ? Number(directAdvanceAmount).toFixed(3)
              : "0",
          lines: apiLines,
          idempotencyKey: `direct_bill_${customerId}_${Date.now()}`,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to create direct bill");
      }
      setShowDirectBillForm(false);
      setDirectBillNotes("");
      setDirectAdminMakingCharge("");
      setDirectAdditionalRupees("");
      setDirectApplyAdvance(false);
      setDirectAdvanceAmount("");
      setDirectLines([
        {
          description: "",
          photoUrl: "",
          touchPercent: "92",
          grossWeight: "",
          stoneWeight: "0",
          adWeight: "0",
          wastagePercent: "4",
          makingChargesRupees: "0",
        },
      ]);
      setMessage(
        `Created Direct Bill ${data.billNumber} (${formatWeight3(
          data.totalFineGold
        )}g fine, ₹${data.totalCashRupees})`
      );
      await loadWorkspace(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create direct bill"
      );
    } finally {
      setPostingDirectBill(false);
    }
  }

  async function handleUndoAllocation(allocationId: string) {
    const reason = window.prompt("Reason for undoing this bill settlement:");
    if (!reason) return;
    setError(null);
    setMessage(null);
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "UNDO_ALLOCATION",
        allocationId,
        reason,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setError(data.error || "Failed to undo allocation");
    } else {
      setMessage("Undid settlement and restored credit.");
      await loadWorkspace();
    }
  }

  async function handleReverseReceipt(
    receiptId: string,
    receiptNumber: string
  ) {
    const reason = window.prompt(
      `Delete / reverse receipt ${receiptNumber}? Enter reason:`
    );
    if (!reason) return;
    setError(null);
    setMessage(null);
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "REVERSE_GOLD_RECEIPT",
        receiptId,
        reason,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setError(data.error || "Failed to reverse receipt");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      setMessage(`Reversed receipt ${receiptNumber} and restored customer due.`);
      await loadWorkspace();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function handleCancelBill(billId: string, billNumber: string) {
    const reason = window.prompt(
      `Cancel Bill ${billNumber}? Enter cancellation reason:`
    );
    if (!reason) return;
    setError(null);
    setMessage(null);
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "CANCEL_BILL",
        billId,
        reason,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setError(data.error || "Failed to cancel bill");
    } else {
      setMessage(`Cancelled Bill ${billNumber}.`);
      await loadWorkspace();
    }
  }

  async function handleRefundAdvance(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    setError(null);
    setMessage(null);
    setPostingRefund(true);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REFUND_GOLD_ADVANCE",
          customerId: workspace.customer.id,
          refundFineWeight,
          physicalReturnWeight: refundPhysicalWeight || undefined,
          reason: refundReason,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to refund gold advance");
      } else {
        const receiptInfo = {
          refundNumber: String(data.refundNumber || `CRF-${Date.now().toString().slice(-6)}`),
          date: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
          customerName: workspace.customer.name,
          customerPhone: workspace.customer.phone || null,
          refundedFineWeight: String(data.refundedFineWeight || refundFineWeight),
          remainingAdvance: String(data.remainingAdvance || "0.0000"),
          reason: refundReason,
        };
        setShowRefundModal(false);
        setRefundFineWeight("");
        setRefundPhysicalWeight("");
        setRefundReason("");
        setLastRefundReceipt(receiptInfo);
        setMessage(
          `Refunded ${data.refundedFineWeight}g fine advance (${data.refundNumber}).`
        );
        await loadWorkspace();
      }
    } finally {
      setPostingRefund(false);
    }
  }

  function handleExportStatementCsv() {
    if (!workspace) return;
    const headers = [
      "Date",
      "Reference",
      "Description",
      "Gold Charged (g fine)",
      "Gold Received / Credit (g fine)",
      "Allocation / Adjustment",
      "Running Balance",
    ];
    const lines = [
      headers.join(","),
      [
        workspace.statement.monthFilter
          ? `${workspace.statement.monthFilter}-01`
          : "OPENING",
        "OPENING",
        "Opening Dues / Credit Carried Forward",
        workspace.statement.openingDues,
        workspace.statement.openingAdvance,
        "—",
        workspace.statement.openingBalanceLabel,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
      ...workspace.statement.rows.map((r) =>
        [
          r.date,
          r.reference,
          r.description,
          r.goldCharged,
          r.goldReceivedCredit,
          r.allocationAdjustment,
          r.runningBalanceLabel,
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `statement_${workspace.customer.customerCode}_${
      workspace.statement.monthFilter || "all"
    }.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!actor || loading || !workspace) {
    return (
      <div className="p-6 text-sm text-gray-600">
        Loading customer profile...
      </div>
    );
  }

  const { customer, summaryCards, fineReceiptConvention } = workspace;

  return (
    <AppShell actor={actor}>
      {/* Printable Customer Statement Sheet (V1-style Summary + Ledger) */}
      <div className="hidden print:block p-6 text-slate-900 bg-white space-y-5">
        <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight">AM Jewellery — Customer Statement</h1>
            <p className="text-sm font-semibold mt-1">
              {customer.name} ({customer.customerCode})
              {customer.phone ? ` • ${customer.phone}` : ""}
            </p>
            {customer.address && (
              <p className="text-xs text-slate-600">{customer.address}</p>
            )}
          </div>
          <div className="text-right text-xs">
            <div className="font-semibold">
              Date: {getTodayBusinessDateString()} • {formatTimeIST(new Date().toISOString())}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-3 text-center">
          <div className="border border-slate-300 rounded p-2.5">
            <div className="text-[11px] uppercase font-bold text-slate-600">Net Pending Gold (Jama)</div>
            <div className="text-lg font-bold font-mono mt-1">{formatWeight3(summaryCards.goldDue)} g</div>
          </div>
          <div className="border border-slate-300 rounded p-2.5">
            <div className="text-[11px] uppercase font-bold text-slate-600">Total Gold Received</div>
            <div className="text-lg font-bold font-mono mt-1">{formatWeight3(summaryCards.totalGoldReceivedHistorical)} g</div>
          </div>
          <div className="border border-slate-300 rounded p-2.5">
            <div className="text-[11px] uppercase font-bold text-slate-600">Unused Advance Gold</div>
            <div className="text-lg font-bold font-mono mt-1">{formatWeight3(summaryCards.advanceAvailable)} g</div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Cash Adv: ₹{Number(summaryCards.inrAdvance || 0).toFixed(2)}
            </div>
          </div>
          <div className="border border-slate-300 rounded p-2.5">
            <div className="text-[11px] uppercase font-bold text-slate-600">Cash / INR Pending</div>
            <div className="text-lg font-bold font-mono mt-1">₹{Number(summaryCards.inrDue || 0).toFixed(2)}</div>
          </div>
        </div>

        <div>
          <h2 className="text-sm font-bold uppercase border-b border-slate-300 pb-1 mb-2">
            1. Bills &amp; Invoices History ({workspace.bills.length})
          </h2>
          <table className="w-full text-xs border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 px-2 py-1 text-left">Bill #</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Date</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Status</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Billed Fine (g)</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Recovered (g)</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Pending (g)</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Cash (₹)</th>
              </tr>
            </thead>
            <tbody>
              {workspace.bills.length === 0 ? (
                <tr>
                  <td colSpan={7} className="border border-slate-300 px-2 py-2 text-center text-slate-500">
                    No bills recorded.
                  </td>
                </tr>
              ) : (
                workspace.bills.map((b) => (
                  <tr key={`print_${b.id}`}>
                    <td className="border border-slate-300 px-2 py-1 font-mono font-semibold">{b.billNumber}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">
                      {b.date}
                      {b.createdAt ? <span className="text-[10px] text-slate-500 ml-1">{formatTimeIST(b.createdAt)}</span> : null}
                    </td>
                    <td className="border border-slate-300 px-2 py-1">{b.documentStatus} / {b.status}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono">{formatWeight3(b.originalFineCharge)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono">{formatWeight3(b.settledFine)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">{formatWeight3(b.remainingFine)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono">₹{Number(b.totalCashRupees || 0).toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div>
          <h2 className="text-sm font-bold uppercase border-b border-slate-300 pb-1 mb-2">
            2. Gold Received &amp; Advance Transactions ({workspace.transactionHistory.goldReceipts.length})
          </h2>
          <table className="w-full text-xs border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 px-2 py-1 text-left">Receipt #</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Date</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Entry Type</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Fine Gold (g)</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Used on Bills (g)</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Advance Left (g)</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Notes</th>
              </tr>
            </thead>
            <tbody>
              {workspace.transactionHistory.goldReceipts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="border border-slate-300 px-2 py-2 text-center text-slate-500">
                    No gold receipts recorded.
                  </td>
                </tr>
              ) : (
                workspace.transactionHistory.goldReceipts.map((r) => {
                  const totalF = Number(r.totalFineWeight || 0);
                  const unallocF = Number(r.unallocatedFineWeight || 0);
                  const refundedF = Number(r.refundedFineWeight || 0);
                  const usedF = Math.max(0, totalF - unallocF - refundedF);
                  const isAdvEntry =
                    (r.notes || "").toLowerCase().includes("advance") ||
                    (usedF <= 0.0001 && unallocF > 0);
                  return (
                    <tr key={`print_rec_${r.id}`} className={r.status === "REVERSED" ? "opacity-50 line-through" : ""}>
                      <td className="border border-slate-300 px-2 py-1 font-mono font-semibold">{r.receiptNumber}</td>
                      <td className="border border-slate-300 px-2 py-1 font-mono">
                        {r.businessDate}
                        {r.createdAt ? <span className="text-[10px] text-slate-500 ml-1">{formatTimeIST(r.createdAt)}</span> : null}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-semibold">
                        {isAdvEntry ? "Added as Advance" : "Received Fine Gold"}
                        {r.status === "REVERSED" ? " (REVERSED)" : ""}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">{formatWeight3(totalF)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-mono">{formatWeight3(usedF)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">{formatWeight3(unallocF)}</td>
                      <td className="border border-slate-300 px-2 py-1">{r.notes || "—"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div>
          <h2 className="text-sm font-bold uppercase border-b border-slate-300 pb-1 mb-2">
            3. Cash Receipts &amp; Direct Cash Payments ({workspace.transactionHistory.cashReceipts.length})
          </h2>
          <table className="w-full text-xs border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 px-2 py-1 text-left">Receipt #</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Date</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Mode</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Amount (₹)</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Advance Left (₹)</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Status / Notes</th>
              </tr>
            </thead>
            <tbody>
              {workspace.transactionHistory.cashReceipts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="border border-slate-300 px-2 py-2 text-center text-slate-500">
                    No cash receipts recorded.
                  </td>
                </tr>
              ) : (
                workspace.transactionHistory.cashReceipts.map((cr) => (
                  <tr key={`print_cash_${cr.id}`} className={cr.status === "REVERSED" ? "opacity-50 line-through" : ""}>
                    <td className="border border-slate-300 px-2 py-1 font-mono font-semibold">{cr.receiptNumber}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">
                      {cr.businessDate}
                      {cr.createdAt ? <span className="text-[10px] text-slate-500 ml-1">{formatTimeIST(cr.createdAt)}</span> : null}
                    </td>
                    <td className="border border-slate-300 px-2 py-1">{cr.paymentMode}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">₹{Number(cr.amountRupees || 0).toFixed(2)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono">₹{Number(cr.unallocatedRupees || 0).toFixed(2)}</td>
                    <td className="border border-slate-300 px-2 py-1">{cr.status}{cr.notes ? ` • ${cr.notes}` : ""}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div>
          <h2 className="text-sm font-bold uppercase border-b border-slate-300 pb-1 mb-2">
            4. Bill Settlement Allocations ({workspace.transactionHistory.allocations.length})
          </h2>
          <table className="w-full text-xs border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 px-2 py-1 text-left">Date</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Receipt #</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Applied to Bill #</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Fine Applied (g)</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Cash Applied (₹)</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {workspace.transactionHistory.allocations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="border border-slate-300 px-2 py-2 text-center text-slate-500">
                    No bill settlement allocations recorded.
                  </td>
                </tr>
              ) : (
                workspace.transactionHistory.allocations.map((a) => (
                  <tr key={`print_alloc_${a.id}`} className={a.status !== "ACTIVE" ? "opacity-50 line-through" : ""}>
                    <td className="border border-slate-300 px-2 py-1 font-mono">
                      {a.businessDate}
                      {a.createdAt ? <span className="text-[10px] text-slate-500 ml-1">{formatTimeIST(a.createdAt)}</span> : null}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{a.goldReceiptNumber || "Cash / Advance"}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono font-semibold">{a.billNumber}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono">{formatWeight3(a.allocatedFineWeight)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-right font-mono">₹{Number(a.allocatedRupees || 0).toFixed(2)}</td>
                    <td className="border border-slate-300 px-2 py-1">{a.status}{a.notes ? ` • ${a.notes}` : ""}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-6 print:hidden">
        {/* Clean Header */}
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div>
            <Link
              href="/directory"
              className="text-blue-600 hover:underline text-sm mb-1 inline-block"
            >
              ← Back to Customers
            </Link>
            <h1 className="text-2xl font-bold text-gray-800">
              {customer.name}
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 bg-slate-900 text-white rounded-md hover:bg-slate-800 font-medium text-sm cursor-pointer"
            >
              📄 Download / Print Full Ledger PDF
            </button>
            <Link
              href="/orders"
              className="px-4 py-2 bg-gray-100 text-gray-800 border border-gray-300 rounded-md hover:bg-gray-200 font-medium text-sm"
            >
              + New Order
            </Link>
            <Link
              href={`/billing?customerId=${customer.id}`}
              className="px-4 py-2 bg-amber-600 text-white rounded-md hover:bg-amber-700 font-medium text-sm"
            >
              Create Bill
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-300 text-red-800 text-sm rounded-lg">
            {error}
          </div>
        )}
        {message && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-sm rounded-lg">
            {message}
          </div>
        )}

        {/* Customer Information Card with Simple Edit Form */}
        <div className="bg-white p-6 rounded-lg shadow">
          <div className="flex justify-between items-start mb-4">
            <h2 className="text-lg font-semibold text-gray-800">
              Customer Information
            </h2>
            <button
              type="button"
              onClick={() => setIsEditingCustomer((prev) => !prev)}
              className="px-3 py-1.5 text-sm bg-gray-100 text-gray-700 rounded-md hover:bg-gray-200 cursor-pointer"
            >
              {isEditingCustomer ? "Cancel" : "Edit"}
            </button>
          </div>

          {isEditingCustomer ? (
            <form onSubmit={handleUpdateCustomer} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Address
                  </label>
                  <input
                    type="text"
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingCustomer}
                  className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 font-medium text-sm cursor-pointer"
                >
                  {savingCustomer ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <p className="text-xs text-gray-500">Customer Code</p>
                <p className="font-medium text-gray-800">
                  {customer.customerCode}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Phone</p>
                <p className="font-medium text-gray-800">
                  {customer.phone || "—"}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Email</p>
                <p className="font-medium text-gray-800">
                  {customer.email || "—"}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Address</p>
                <p className="font-medium text-gray-800">
                  {customer.address || "—"}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Gold Balance Summary Card & Simple Entry Form */}
        <div
          id="receive-fine-gold-section"
          className="bg-white p-6 rounded-lg shadow"
        >
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-semibold text-gray-800">
                Gold Balance Summary
              </h2>
              {actor.role === "OWNER_ADMIN" && (
                <button
                  type="button"
                  onClick={() => setShowConventionSettings((v) => !v)}
                  className="text-xs text-gray-500 hover:text-gray-800 underline cursor-pointer"
                >
                  {fineReceiptConvention.mode ===
                  "PHYSICAL_AT_CONFIGURED_TOUCH"
                    ? `Basis: Physical @ ${Number(
                        fineReceiptConvention.configuredTouch || 0
                      ).toFixed(1)}%`
                    : "Basis: Fine Gold (g)"}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  if (showReceiptForm && receiptFormMode === "RECEIVE_FINE") {
                    setShowReceiptForm(false);
                  } else {
                    setReceiptFormMode("RECEIVE_FINE");
                    setAllocationMode("OLDEST_FIRST");
                    setShowReceiptForm(true);
                  }
                }}
                className="px-3.5 py-1.5 bg-slate-900 text-white rounded-md hover:bg-slate-800 font-medium text-xs cursor-pointer"
              >
                {showReceiptForm && receiptFormMode === "RECEIVE_FINE"
                  ? "Cancel"
                  : "Receive Fine Gold"}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (showReceiptForm && receiptFormMode === "ADD_ADVANCE") {
                    setShowReceiptForm(false);
                  } else {
                    setReceiptFormMode("ADD_ADVANCE");
                    setAllocationMode("OLDEST_FIRST");
                    setShowReceiptForm(true);
                  }
                }}
                className="px-3.5 py-1.5 bg-white text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 font-medium text-xs cursor-pointer"
              >
                {showReceiptForm && receiptFormMode === "ADD_ADVANCE"
                  ? "Cancel"
                  : "+ Advance Gold"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDirectBillForm((prev) => !prev);
                  setShowReceiptForm(false);
                }}
                className="px-3.5 py-1.5 bg-white text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 font-medium text-xs cursor-pointer"
              >
                {showDirectBillForm ? "Cancel Direct Bill" : "+ Direct Bill"}
              </button>
              {actor.role === "OWNER_ADMIN" &&
                Number(summaryCards.advanceAvailable) > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowRefundModal(true)}
                    className="px-3.5 py-1.5 bg-white text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 font-medium text-xs cursor-pointer"
                  >
                    Refund Advance
                  </button>
                )}
            </div>
          </div>

          {/* Summary Stat Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white p-4 rounded-lg border border-slate-200 border-l-4 border-l-amber-500">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Total Gold Due (Jama)</p>
              <p className="text-2xl font-bold font-mono text-slate-900 mt-1">
                {formatWeight3(summaryCards.goldDue)}g
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Remaining unpaid fine gold across bills
              </p>
            </div>

            <div className="bg-white p-4 rounded-lg border border-slate-200 border-l-4 border-l-emerald-500">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Gold Advance Available</p>
              <p className="text-2xl font-bold font-mono text-slate-900 mt-1">
                {formatWeight3(summaryCards.advanceAvailable)}g
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Credit ready to apply on future bills
              </p>
            </div>

            <div className="bg-white p-4 rounded-lg border border-slate-200 border-l-4 border-l-slate-400">
              <div className="flex justify-between items-center">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Total Gold Received</p>
                <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-medium">
                  All-Time
                </span>
              </div>
              <p className="text-2xl font-bold font-mono text-slate-900 mt-1">
                {formatWeight3(summaryCards.totalGoldReceivedHistorical)}g
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Total fine gold collected from customer
              </p>
            </div>
          </div>

          {/* Cash / INR Balance Summary & Recovery */}
          <div className="mt-4 p-4 bg-slate-50/70 border border-slate-200 rounded-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Cash / INR Balance
                </h3>
                <p className="text-xs text-slate-500">
                  Pending making charges, recovered cash, and customer cash advance
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCashFormMode("RECEIVE_CASH");
                    setShowCashModal(true);
                  }}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-xs font-medium cursor-pointer"
                >
                  ₹ Receive Cash
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCashFormMode("ADD_CASH_ADVANCE");
                    setShowCashModal(true);
                  }}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-md text-xs font-medium cursor-pointer"
                >
                  + Cash Advance
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div className="p-3 bg-white border border-slate-200 rounded-md">
                <div className="text-xs text-slate-500 font-medium">Pending Cash (Due)</div>
                <div className="text-lg font-bold font-mono text-slate-900 mt-0.5">
                  ₹{Number(summaryCards.inrDue || 0).toFixed(2)}
                </div>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-md">
                <div className="text-xs text-slate-500 font-medium">Cash Advance Available</div>
                <div className="text-lg font-bold font-mono text-slate-900 mt-0.5">
                  ₹{Number(summaryCards.inrAdvance || 0).toFixed(2)}
                </div>
              </div>
              <div className="p-3 bg-white border border-slate-200 rounded-md">
                <div className="text-xs text-slate-600 font-semibold">Total Cash Recovered</div>
                <div className="text-xl font-bold font-mono text-slate-900 mt-0.5">
                  ₹
                  {workspace.transactionHistory.cashReceipts
                    .filter((r) => r.status === "POSTED")
                    .reduce((s, r) => s + Number(r.amountRupees || 0), 0)
                    .toFixed(2)}
                </div>
              </div>
            </div>
            {workspace.transactionHistory.cashReceipts.length > 0 && (
              <div className="overflow-x-auto bg-white border border-slate-200 rounded-md">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th className="p-2 text-left">Receipt #</th>
                      <th className="p-2 text-left">Date</th>
                      <th className="p-2 text-left">Mode</th>
                      <th className="p-2 text-right">Amount (₹)</th>
                      <th className="p-2 text-right">Advance Left (₹)</th>
                      <th className="p-2 text-left">Status</th>
                      <th className="p-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workspace.transactionHistory.cashReceipts.map((cr) => (
                      <tr key={cr.id}>
                        <td className="p-2 font-mono font-semibold">{cr.receiptNumber}</td>
                        <td className="p-2 font-mono">
                          {cr.businessDate}
                          {cr.createdAt ? <span className="text-[11px] text-slate-500 ml-1">{formatTimeIST(cr.createdAt)}</span> : null}
                        </td>
                        <td className="p-2">{cr.paymentMode}</td>
                        <td className="p-2 text-right font-mono font-bold">
                          ₹{Number(cr.amountRupees || 0).toFixed(2)}
                        </td>
                        <td className="p-2 text-right font-mono text-emerald-700">
                          ₹{Number(cr.unallocatedRupees || 0).toFixed(2)}
                        </td>
                        <td className="p-2">{cr.status}</td>
                        <td className="p-2 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              printCashReceipt({
                                receiptNumber: cr.receiptNumber,
                                date: cr.businessDate,
                                customerName: workspace.customer.name,
                                amountRupees: cr.amountRupees,
                                unallocatedRupees: cr.unallocatedRupees,
                                paymentMode: cr.paymentMode,
                                notes: cr.notes,
                              })
                            }
                            className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 rounded text-[11px] font-semibold cursor-pointer"
                          >
                            Print
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              sendCashReceiptWhatsApp({
                                receiptNumber: cr.receiptNumber,
                                date: cr.businessDate,
                                customerName: workspace.customer.name,
                                customerPhone: workspace.customer.phone,
                                amountRupees: cr.amountRupees,
                                unallocatedRupees: cr.unallocatedRupees,
                                paymentMode: cr.paymentMode,
                                notes: cr.notes,
                              })
                            }
                            className="px-2 py-0.5 bg-green-600 hover:bg-green-700 text-white rounded text-[11px] font-semibold cursor-pointer"
                          >
                            WhatsApp
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Optional Owner Basis Setting */}
          {showConventionSettings && (
            <form
              onSubmit={handleSaveConvention}
              className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-3"
            >
              <div className="text-sm font-semibold text-amber-900">
                Owner Setting: How do you enter customer fine gold?
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                <label className="flex items-start gap-2 p-3 bg-white border border-amber-200 rounded-md cursor-pointer">
                  <input
                    type="radio"
                    checked={convMode === "FINE_EQUIVALENT"}
                    onChange={() => setConvMode("FINE_EQUIVALENT")}
                    className="mt-1"
                  />
                  <div>
                    <div className="font-semibold text-gray-800">
                      Mode A: Fine Gold Grams (g fine)
                    </div>
                    <div className="text-xs text-gray-500">
                      Enter fine gold directly (e.g. 50g fine).
                    </div>
                  </div>
                </label>
                <label className="flex items-start gap-2 p-3 bg-white border border-amber-200 rounded-md cursor-pointer">
                  <input
                    type="radio"
                    checked={convMode === "PHYSICAL_AT_CONFIGURED_TOUCH"}
                    onChange={() =>
                      setConvMode("PHYSICAL_AT_CONFIGURED_TOUCH")
                    }
                    className="mt-1"
                  />
                  <div className="flex-1">
                    <div className="font-semibold text-gray-800">
                      Mode B: Physical Weight at Fixed Touch %
                    </div>
                    {convMode === "PHYSICAL_AT_CONFIGURED_TOUCH" && (
                      <div className="mt-2 flex items-center gap-2">
                        <span className="text-xs text-gray-600">Touch %:</span>
                        <input
                          type="number"
                          step="0.01"
                          value={convTouch}
                          onChange={(e) => setConvTouch(e.target.value)}
                          className="w-24 px-2 py-1 text-xs border border-gray-300 rounded"
                        />
                      </div>
                    )}
                  </div>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowConventionSettings(false)}
                  className="px-3 py-1.5 text-xs text-gray-600"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={savingConvention}
                  className="px-4 py-1.5 bg-amber-600 text-white text-xs font-semibold rounded-md cursor-pointer"
                >
                  {savingConvention ? "Saving..." : "Save Setting"}
                </button>
              </div>
            </form>
          )}

          {/* Direct Bill Form (No Orders Needed) */}
          {showDirectBillForm && (
            <form
              onSubmit={handleCreateDirectBill}
              className="mt-6 pt-6 border-t border-indigo-200 space-y-4"
            >
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <h3 className="text-base font-bold text-indigo-900">
                    Create Direct Bill (Without Orders)
                  </h3>
                  <p className="text-xs text-gray-600">
                    Same invoice structure with photo, weights, touch, wastage, and rupees — added directly to customer&apos;s balance.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <label className="font-semibold text-gray-700">Bill Date:</label>
                  <input
                    type="date"
                    value={directBillDate}
                    onChange={(e) => setDirectBillDate(e.target.value)}
                    className="px-2.5 py-1.5 border border-gray-300 rounded"
                    required
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                      <th className="p-2 text-left">Photo</th>
                      <th className="p-2 text-left">Item / Order Name *</th>
                      <th className="p-2 text-right">Touch %</th>
                      <th className="p-2 text-right">Gross Wt (g)</th>
                      <th className="p-2 text-right">+/- Stone (g)</th>
                      <th className="p-2 text-right">+/- AD (g)</th>
                      <th className="p-2 text-right">Net Wt (g)</th>
                      <th className="p-2 text-right">Wastage %</th>
                      <th className="p-2 text-right">Fine (g)</th>
                      <th className="p-2 text-right">Rupees (₹)</th>
                      <th className="p-2 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {directLines.map((line, idx) => {
                      const gross = Number(line.grossWeight || 0);
                      const stone = Number(line.stoneWeight || 0);
                      const ad = Number(line.adWeight || 0);
                      const net = Math.max(0, gross + stone + ad);
                      const touch = Number(line.touchPercent || 0);
                      const wast = Number(line.wastagePercent || 0);
                      const fine = (net * (touch + wast)) / 100;
                      return (
                        <tr key={idx} className="align-top">
                          <td className="p-2">
                            <div className="flex flex-col items-start gap-1">
                              {line.photoUrl ? (
                                <img
                                  src={line.photoUrl}
                                  alt="Item"
                                  className="w-10 h-10 object-cover rounded border border-gray-300"
                                />
                              ) : null}
                              <label className="px-2 py-1 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded text-[10px] font-semibold cursor-pointer">
                                {uploadingLineIdx === idx
                                  ? "Uploading..."
                                  : line.photoUrl
                                  ? "Change"
                                  : "Upload"}
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) void handleDirectPhotoUpload(idx, f);
                                  }}
                                />
                              </label>
                            </div>
                          </td>
                          <td className="p-2 min-w-[150px]">
                            <input
                              type="text"
                              value={line.description}
                              onChange={(e) =>
                                setDirectLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, description: e.target.value } : l
                                  )
                                )
                              }
                              placeholder="e.g. 22K Ring"
                              className="w-full px-2 py-1.5 border border-gray-300 rounded"
                              required
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              step="0.01"
                              value={line.touchPercent}
                              onChange={(e) =>
                                setDirectLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, touchPercent: e.target.value } : l
                                  )
                                )
                              }
                              className="w-16 px-2 py-1.5 border border-gray-300 rounded text-right font-mono"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={line.grossWeight}
                              onChange={(e) =>
                                setDirectLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, grossWeight: e.target.value } : l
                                  )
                                )
                              }
                              placeholder="0.000"
                              className="w-20 px-2 py-1.5 border border-gray-300 rounded text-right font-mono"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              step="0.001"
                              value={line.stoneWeight}
                              onChange={(e) =>
                                setDirectLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, stoneWeight: e.target.value } : l
                                  )
                                )
                              }
                              className="w-20 px-2 py-1.5 border border-amber-300 rounded text-right font-mono"
                            />
                            {stone !== 0 && (
                              <div className="text-[10px] font-mono font-bold text-amber-800 text-right mt-0.5">
                                {stone > 0 ? "+" : ""}
                                {Math.round(stone * 1000)} mg
                              </div>
                            )}
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              step="0.001"
                              value={line.adWeight}
                              onChange={(e) =>
                                setDirectLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, adWeight: e.target.value } : l
                                  )
                                )
                              }
                              className="w-20 px-2 py-1.5 border border-amber-300 rounded text-right font-mono"
                            />
                            {ad !== 0 && (
                              <div className="text-[10px] font-mono font-bold text-amber-800 text-right mt-0.5">
                                {ad > 0 ? "+" : ""}
                                {Math.round(ad * 1000)} mg
                              </div>
                            )}
                          </td>
                          <td className="p-2 text-right font-mono font-bold text-emerald-800 pt-3">
                            {formatWeight3(net)}
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              step="0.01"
                              value={line.wastagePercent}
                              onChange={(e) =>
                                setDirectLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, wastagePercent: e.target.value } : l
                                  )
                                )
                              }
                              className="w-16 px-2 py-1.5 border border-gray-300 rounded text-right font-mono"
                            />
                          </td>
                          <td className="p-2 text-right font-mono font-bold text-amber-900 pt-3">
                            {formatWeight3(fine)}
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={line.makingChargesRupees}
                              onChange={(e) =>
                                setDirectLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx
                                      ? { ...l, makingChargesRupees: e.target.value }
                                      : l
                                  )
                                )
                              }
                              className="w-20 px-2 py-1.5 border border-gray-300 rounded text-right font-mono"
                            />
                          </td>
                          <td className="p-2 text-center pt-2.5">
                            {directLines.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDirectLines((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                                className="text-red-600 font-bold cursor-pointer"
                              >
                                ✕
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between items-center">
                <button
                  type="button"
                  onClick={() =>
                    setDirectLines((prev) => [
                      ...prev,
                      {
                        description: "",
                        photoUrl: "",
                        touchPercent: "92",
                        grossWeight: "",
                        stoneWeight: "0",
                        adWeight: "0",
                        wastagePercent: "4",
                        makingChargesRupees: "0",
                      },
                    ])
                  }
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded text-xs font-semibold cursor-pointer"
                >
                  + Add Another Item
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded border border-slate-200">
                <div>
                  <label className="block font-semibold text-amber-900 mb-1">
                    Admin Internal Making Charge (g)
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={directAdminMakingCharge}
                    onChange={(e) => setDirectAdminMakingCharge(e.target.value)}
                    placeholder="0.000"
                    className="w-full px-2.5 py-1.5 border border-amber-300 rounded bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-emerald-900 mb-1">
                    Additional Rupees (₹)
                  </label>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={directAdditionalRupeesNote}
                      onChange={(e) => setDirectAdditionalRupeesNote(e.target.value)}
                      placeholder="Reason"
                      className="w-1/2 px-2 py-1.5 border border-emerald-300 rounded bg-white"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={directAdditionalRupees}
                      onChange={(e) => setDirectAdditionalRupees(e.target.value)}
                      placeholder="0.00"
                      className="w-1/2 px-2 py-1.5 border border-emerald-300 rounded bg-white font-mono"
                    />
                  </div>
                </div>
                {Number(summaryCards.advanceAvailable) > 0 && (
                  <div>
                    <label className="flex items-center gap-1.5 font-semibold text-emerald-800 mb-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={directApplyAdvance}
                        onChange={(e) => setDirectApplyAdvance(e.target.checked)}
                      />
                      <span>Use Advance ({formatWeight3(summaryCards.advanceAvailable)}g)</span>
                    </label>
                    {directApplyAdvance && (
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        max={summaryCards.advanceAvailable}
                        value={directAdvanceAmount}
                        onChange={(e) => setDirectAdvanceAmount(e.target.value)}
                        placeholder="0.000"
                        className="w-full px-2.5 py-1.5 border border-emerald-300 rounded bg-white font-mono"
                      />
                    )}
                  </div>
                )}
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={directBillNotes}
                    onChange={(e) => setDirectBillNotes(e.target.value)}
                    placeholder="Any bill notes..."
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded bg-white"
                  />
                </div>
              </div>

              {(() => {
                const totalBillFine = directLines.reduce((s, l) => {
                  const net = Math.max(
                    0,
                    Number(l.grossWeight || 0) +
                      Number(l.stoneWeight || 0) +
                      Number(l.adWeight || 0)
                  );
                  return (
                    s +
                    (net *
                      (Number(l.touchPercent || 0) +
                        Number(l.wastagePercent || 0))) /
                      100
                  );
                }, 0);
                const totalBillInr =
                  directLines.reduce(
                    (s, l) => s + Number(l.makingChargesRupees || 0),
                    0
                  ) + Number(directAdditionalRupees || 0);
                const advUsed = directApplyAdvance
                  ? Math.min(
                      Number(summaryCards.advanceAvailable || 0),
                      Math.max(0, Number(directAdvanceAmount || 0))
                    )
                  : 0;
                const netBillFine = Math.max(0, totalBillFine - advUsed);
                return (
                  <div className="flex flex-wrap justify-between items-center gap-3 bg-indigo-50 border border-indigo-200 p-3 rounded text-sm">
                    <div className="flex flex-wrap gap-4 font-mono">
                      <span>
                        Bill Fine:{" "}
                        <strong className="text-indigo-900">
                          {formatWeight3(netBillFine)}g
                        </strong>
                      </span>
                      <span>
                        Past Jama:{" "}
                        <strong className="text-red-700">
                          {formatWeight3(summaryCards.goldDue)}g
                        </strong>
                      </span>
                      <span>
                        Grand Total Fine:{" "}
                        <strong className="text-blue-900">
                          {formatWeight3(
                            Number(summaryCards.goldDue || 0) + netBillFine
                          )}
                          g
                        </strong>
                      </span>
                      {totalBillInr > 0 && (
                        <span>
                          Rupees:{" "}
                          <strong>₹{totalBillInr.toFixed(2)}</strong>
                        </span>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={postingDirectBill}
                      className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded cursor-pointer"
                    >
                      {postingDirectBill
                        ? "Creating Bill..."
                        : "Save & Create Direct Bill"}
                    </button>
                  </div>
                );
              })()}
            </form>
          )}

          {/* Simple Gold Entry Form */}
          {showReceiptForm && (
            <form
              onSubmit={handleConfirmReceipt}
              className="mt-6 pt-6 border-t border-gray-200 space-y-4"
            >
              <div className="flex flex-wrap justify-between items-center gap-2">
                <h3 className="text-base font-semibold text-gray-800">
                  {receiptFormMode === "ADD_ADVANCE"
                    ? "Add Advance Gold (Fine)"
                    : "Receive Fine Gold from Customer"}
                </h3>
                <span className="text-xs text-gray-500">
                  Automatically adds to Admin Fine Gold Stock & settles oldest
                  bills first
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    {fineReceiptConvention.mode ===
                    "PHYSICAL_AT_CONFIGURED_TOUCH"
                      ? `Physical Gold Weight (g @ ${Number(
                          fineReceiptConvention.configuredTouch || 0
                        ).toFixed(1)}%) *`
                      : "Fine Gold Received (grams) *"}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min={splitCashEnabled ? "0" : "0.001"}
                    required={!splitCashEnabled}
                    value={amountReceived}
                    onChange={(e) => setAmountReceived(e.target.value)}
                    placeholder="e.g. 4.000"
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={receiptDate}
                    onChange={(e) => setReceiptDate(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Description / Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={receiptNotes}
                    onChange={(e) => setReceiptNotes(e.target.value)}
                    placeholder="e.g. Fine gold received"
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  />
                </div>
              </div>

              {/* Optional Split Payment: Gold + Cash for Fine */}
              {receiptFormMode === "RECEIVE_FINE" && (
                <div className="border border-blue-200 bg-blue-50/60 rounded-lg p-3 space-y-3">
                  <label className="flex items-center gap-2 text-sm font-semibold text-blue-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={splitCashEnabled}
                      onChange={(e) => setSplitCashEnabled(e.target.checked)}
                      className="rounded border-blue-400"
                    />
                    <span>
                      Also paying part in Cash? (Gold + Cash Split — e.g. 4g Gold + 1g in Cash)
                    </span>
                  </label>
                  {splitCashEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                          Fine Settled in Cash (g) *
                        </label>
                        <input
                          type="number"
                          step="0.001"
                          min="0.001"
                          required
                          value={cashSettledFine}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCashSettledFine(val);
                            const g = Number(val);
                            const r = Number(goldRatePerGram);
                            if (g > 0 && r > 0) {
                              setSplitCashAmount((g * r).toFixed(2));
                            }
                          }}
                          placeholder="e.g. 1.000"
                          className="w-full px-2.5 py-1.5 text-sm border border-blue-300 rounded-md bg-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                          Gold Rate (₹ / g)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={goldRatePerGram}
                          onChange={(e) => {
                            const val = e.target.value;
                            setGoldRatePerGram(val);
                            const g = Number(cashSettledFine);
                            const r = Number(val);
                            if (g > 0 && r > 0) {
                              setSplitCashAmount((g * r).toFixed(2));
                            }
                          }}
                          placeholder="e.g. 7500"
                          className="w-full px-2.5 py-1.5 text-sm border border-blue-300 rounded-md bg-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                          Cash Paid (₹) *
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={splitCashAmount}
                          onChange={(e) => setSplitCashAmount(e.target.value)}
                          placeholder="e.g. 7500"
                          className="w-full px-2.5 py-1.5 text-sm border border-blue-300 rounded-md bg-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                          Mode
                        </label>
                        <select
                          value={splitCashMode}
                          onChange={(e) =>
                            setSplitCashMode(
                              e.target.value as "CASH" | "UPI" | "BANK"
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-sm border border-blue-300 rounded-md bg-white"
                        >
                          <option value="CASH">Cash</option>
                          <option value="UPI">UPI</option>
                          <option value="BANK">Bank Transfer</option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Live Compact Preview */}
              {(Number(amountReceived) > 0 ||
                (splitCashEnabled && Number(cashSettledFine) > 0)) && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm flex flex-wrap justify-between items-center gap-4">
                  <div>
                    Pending Before:{" "}
                    <strong className="text-slate-900">
                      {formatWeight3(summaryCards.goldDue)}g
                    </strong>
                  </div>
                  <div>
                    Gold to Admin Stock:{" "}
                    <strong className="text-emerald-700">
                      +{formatWeight3(liveReceiptPreview?.fineCredited ?? Number(amountReceived || 0))}g
                    </strong>
                  </div>
                  {splitCashEnabled && Number(cashSettledFine) > 0 && (
                    <div>
                      Settled via Cash:{" "}
                      <strong className="text-blue-700">
                        {formatWeight3(cashSettledFine)}g (₹
                        {Number(splitCashAmount || 0).toFixed(2)})
                      </strong>
                    </div>
                  )}
                  <div>
                    Remaining Due:{" "}
                    <strong className="text-amber-800">
                      {formatWeight3(
                        Math.max(
                          0,
                          Number(summaryCards.goldDue) -
                            (liveReceiptPreview?.fineCredited ??
                              Number(amountReceived || 0)) -
                            (splitCashEnabled ? Number(cashSettledFine || 0) : 0)
                        )
                      )}
                      g
                    </strong>
                  </div>
                </div>
              )}

              {/* Optional Choose Bills toggle */}
              <div className="flex flex-wrap justify-between items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowChooseBills((v) => !v)}
                  className="text-xs text-blue-600 hover:underline cursor-pointer"
                >
                  {showChooseBills
                    ? "Hide bill selection"
                    : "Optional: Choose specific bills to settle"}
                </button>

                <button
                  type="submit"
                  disabled={
                    postingReceipt ||
                    (Number(amountReceived || 0) <= 0 &&
                      (!splitCashEnabled || Number(cashSettledFine || 0) <= 0))
                  }
                  className="px-6 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 disabled:bg-gray-300 font-medium text-sm cursor-pointer"
                >
                  {postingReceipt ? "Saving..." : "Confirm Receipt"}
                </button>
              </div>

              {showChooseBills && (
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg space-y-2 text-xs">
                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={allocationMode === "OLDEST_FIRST"}
                        onChange={() => setAllocationMode("OLDEST_FIRST")}
                      />
                      <span>Settle oldest unpaid bills first (Default)</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={allocationMode === "CHOOSE_BILLS"}
                        onChange={() => setAllocationMode("CHOOSE_BILLS")}
                      />
                      <span>Select specific bills</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={allocationMode === "NONE"}
                        onChange={() => setAllocationMode("NONE")}
                      />
                      <span>Keep entire amount as advance</span>
                    </label>
                  </div>

                  {allocationMode === "CHOOSE_BILLS" && (
                    <div className="space-y-1 pt-2">
                      {workspace.unpaidBills.map((b) => (
                        <label
                          key={b.id}
                          className="flex items-center justify-between p-2 bg-white border border-gray-200 rounded cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selectedBillIds.includes(b.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedBillIds((prev) => [...prev, b.id]);
                                } else {
                                  setSelectedBillIds((prev) =>
                                    prev.filter((id) => id !== b.id)
                                  );
                                }
                              }}
                            />
                            <span className="font-semibold">
                              {b.billNumber}
                            </span>
                            <span className="text-gray-500">({b.date})</span>
                          </span>
                          <span className="font-semibold text-amber-800">
                            Due: {b.remainingFine}g
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </form>
          )}
        </div>

        {/* Clean Section Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 bg-white px-4 py-2.5 rounded-lg border border-slate-200">
          {(
            [
              ["ALL", "All Sections"],
              ["ORDERS", `Orders (${workspace.orders.length})`],
              ["BILLS", `Bills (${workspace.bills.length})`],
              [
                "RECEIPTS",
                `Gold & Cash Receipts (${
                  workspace.transactionHistory.goldReceipts.length +
                  workspace.transactionHistory.cashReceipts.length
                })`,
              ],
            ] as const
          ).map(([secKey, secLabel]) => (
            <button
              key={secKey}
              type="button"
              onClick={() => setActiveSection(secKey)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                activeSection === secKey
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {secLabel}
            </button>
          ))}
        </div>

        {/* Orders History Card */}
        {(activeSection === "ALL" || activeSection === "ORDERS") && (
        <div className="bg-white p-6 rounded-lg border border-slate-200">
          <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
            <h2 className="text-lg font-semibold text-gray-800">
              Order History
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  "ALL",
                  "ONGOING",
                  "COMPLETED",
                  "DELIVERED",
                  "CANCELLED",
                ] as OrderTab[]
              ).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setOrderTab(tab)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    orderTab === tab
                      ? "bg-blue-600 text-white"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  {tab.charAt(0) + tab.slice(1).toLowerCase()} (
                  {workspace.orderCounts[tab] ?? 0})
                </button>
              ))}
            </div>
          </div>

          {workspace.orders.length === 0 ? (
            <p className="text-center text-gray-500 py-6 text-sm">
              No orders in this category.
            </p>
          ) : (
            <div className="overflow-auto max-h-[440px] border border-gray-200 rounded-md">
              <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50 sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                      Bag #
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                      Photo
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                      Order
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                      Date
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                      Status
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                      Bill
                    </th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {workspace.orders.map((o) => (
                    <tr key={o.id} className="hover:bg-gray-50">
                      <td className="px-3 py-2.5 font-semibold text-gray-900">
                        #{o.bagNumber}
                      </td>
                      <td className="px-3 py-2">
                        {o.photoUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewOrderPhoto({
                                url: o.photoUrl!,
                                title: `Bag #${o.bagNumber} — ${o.orderName}`,
                              })
                            }
                            className="block rounded border border-gray-200 overflow-hidden hover:ring-2 hover:ring-blue-500 cursor-pointer"
                            title="Click to enlarge photo"
                          >
                            <img
                              src={o.photoUrl}
                              alt={`Bag #${o.bagNumber} ${o.orderName}`}
                              className="w-11 h-11 object-cover block"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = "none";
                              }}
                            />
                          </button>
                        ) : (
                          <div className="w-11 h-11 rounded border border-dashed border-gray-300 bg-gray-50 flex items-center justify-center text-[10px] text-gray-400">
                            No Img
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-gray-800">
                        {o.orderName}{" "}
                        <span className="text-xs text-gray-500">
                          ({o.purityLabel})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-gray-600">{o.date}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`px-2 py-0.5 text-xs font-semibold rounded-full ${
                            o.displayTabStatus === "DELIVERED"
                              ? "bg-green-100 text-green-800"
                              : o.displayTabStatus === "COMPLETED"
                              ? "bg-blue-100 text-blue-800"
                              : o.displayTabStatus === "CANCELLED"
                              ? "bg-red-100 text-red-800"
                              : "bg-yellow-100 text-yellow-800"
                          }`}
                        >
                          {o.displayTabStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {o.billLink && o.billNumber ? (
                          <Link
                            href={o.billLink}
                            className="text-blue-600 font-medium hover:underline"
                          >
                            {o.billNumber}
                          </Link>
                        ) : o.displayTabStatus === "COMPLETED" ? (
                          <Link
                            href={`/billing?customerId=${customer.id}`}
                            className="text-xs text-amber-600 font-semibold hover:underline"
                          >
                            + Create Bill
                          </Link>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Link
                          href={o.viewLink}
                          className="text-blue-600 hover:underline text-xs font-medium"
                        >
                          View →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        )}

        {/* Bills Card */}
        {(activeSection === "ALL" || activeSection === "BILLS") && (
        <div className="bg-white p-6 rounded-lg border border-slate-200">
          <h2 className="text-lg font-semibold text-gray-800 mb-4">
            Customer Bills ({workspace.bills.length})
          </h2>

          {workspace.bills.length === 0 ? (
            <p className="text-center text-gray-500 py-6 text-sm">
              No bills created yet.
            </p>
          ) : (
            <div className="overflow-auto max-h-[440px] border border-gray-200 rounded-md">
              <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50 sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                      Bill #
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                      Date
                    </th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">
                      Fine Charge
                    </th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">
                      Settled
                    </th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">
                      Remaining
                    </th>
                    <th className="px-3 py-2 text-center text-xs font-medium text-gray-500 uppercase">
                      Status
                    </th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 uppercase">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {workspace.bills.map((b) => (
                    <tr key={b.id} className="hover:bg-gray-50">
                      <td className="px-3 py-2.5 font-semibold text-gray-900">
                        {b.billNumber}
                      </td>
                      <td className="px-3 py-2.5 text-gray-600">
                        {b.date}
                        {b.createdAt ? <span className="text-[11px] text-gray-400 ml-1">{formatTimeIST(b.createdAt)}</span> : null}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {formatWeight3(b.originalFineCharge)}g
                      </td>
                      <td className="px-3 py-2.5 text-right text-emerald-700 font-medium">
                        {formatWeight3(b.settledFine)}g
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-amber-700">
                        {formatWeight3(b.remainingFine)}g
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 text-xs font-semibold rounded-full ${
                            b.status === "SETTLED"
                              ? "bg-green-100 text-green-800"
                              : b.status === "PARTIALLY_SETTLED" ||
                                b.status === "PARTIAL"
                              ? "bg-amber-100 text-amber-800"
                              : b.status === "CANCELLED"
                              ? "bg-gray-200 text-gray-500 line-through"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {b.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setViewingBill(b);
                            setBillViewTab("ISSUED_DOCUMENT");
                          }}
                          className="px-2.5 py-1 text-xs font-medium bg-gray-100 hover:bg-gray-200 text-gray-800 rounded cursor-pointer"
                        >
                          View Bill
                        </button>
                        {b.documentStatus === "POSTED" && (
                          <Link
                            href={`/billing?customerId=${encodeURIComponent(customer.id)}&editBillId=${encodeURIComponent(b.id)}`}
                            className="px-2.5 py-1 text-xs font-medium bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded"
                          >
                            Edit
                          </Link>
                        )}
                        {b.documentStatus === "POSTED" &&
                          Number(b.remainingFine) > 0 && (
                            <>
                              {Number(summaryCards.advanceAvailable) > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSettlingBillId(b.id);
                                    setSettleAmountFine(
                                      formatWeight3(
                                        Math.min(
                                          Number(b.remainingFine),
                                          Number(summaryCards.advanceAvailable)
                                        )
                                      )
                                    );
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded cursor-pointer"
                                >
                                  Apply Advance
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReceiptFormMode("RECEIVE_FINE");
                                    setShowReceiptForm(true);
                                    setShowChooseBills(true);
                                    setAllocationMode("CHOOSE_BILLS");
                                    setSelectedBillIds([b.id]);
                                    setAmountReceived(b.remainingFine);
                                    document
                                      .getElementById(
                                        "receive-fine-gold-section"
                                      )
                                      ?.scrollIntoView({ behavior: "smooth" });
                                  }}
                                  className="px-2.5 py-1 text-xs font-medium bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded cursor-pointer"
                                >
                                  Settle
                                </button>
                              )}
                            </>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {settlingBillId && (
            <div className="mt-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                Apply advance (Available: {summaryCards.advanceAvailable}g) to
                selected bill:
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.001"
                  value={settleAmountFine}
                  onChange={(e) => setSettleAmountFine(e.target.value)}
                  className="w-28 px-2 py-1 bg-white border border-gray-300 rounded"
                />
                <button
                  type="button"
                  disabled={postingSettlement}
                  onClick={() => {
                    const b = workspace.bills.find(
                      (x) => x.id === settlingBillId
                    );
                    if (b) void handleApplyExistingAdvanceToBill(b);
                  }}
                  className="px-3 py-1 bg-emerald-600 text-white font-medium rounded cursor-pointer"
                >
                  Apply
                </button>
                <button
                  type="button"
                  onClick={() => setSettlingBillId(null)}
                  className="px-2 py-1 text-gray-600 hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Gold Recovery / Receipt History (Simple V1-style list) */}
        {(activeSection === "ALL" || activeSection === "RECEIPTS") && (
        <div className="bg-white p-6 rounded-lg border border-slate-200">
          <h2 className="text-lg font-semibold text-gray-800 mb-4">
            Gold Received History
          </h2>
          {workspace.transactionHistory.goldReceipts.length === 0 ? (
            <p className="text-center text-gray-500 py-6 text-sm">
              No gold receipts recorded yet.
            </p>
          ) : (
            <div className="space-y-3 max-h-[440px] overflow-y-auto pr-1">
              {workspace.transactionHistory.goldReceipts.map((r) => {
                const isAdvEntry =
                  (r.notes || "").toLowerCase().includes("advance") ||
                  (Number(r.unallocatedFineWeight) >= Number(r.totalFineWeight) - 0.0001 &&
                    Number(r.unallocatedFineWeight) > 0);
                return (
                <div
                  key={r.id}
                  className={`p-3 rounded-lg border flex flex-wrap justify-between items-center gap-2 ${
                    r.status === "REVERSED"
                      ? "bg-gray-100 border-gray-200 opacity-60 line-through"
                      : "bg-green-50 border-green-200"
                  }`}
                >
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded text-xs font-semibold bg-green-200 text-green-800 mr-2">
                      +{formatWeight3(r.totalFineWeight)}g Fine
                    </span>
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold mr-2 ${
                        isAdvEntry
                          ? "bg-indigo-100 text-indigo-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {isAdvEntry ? "Added as Advance" : "Received Fine Gold"}
                    </span>
                    <span className="text-xs text-gray-500">
                      ({r.receiptNumber})
                    </span>
                    {Number(r.unallocatedFineWeight) > 0 && (
                      <span className="ml-2 text-xs text-emerald-700 font-medium">
                        • Advance left:{" "}
                        {formatWeight3(r.unallocatedFineWeight)}g
                      </span>
                    )}
                    <p className="text-sm font-medium text-gray-800 mt-1">
                      {r.notes || "Fine Gold Received"}
                    </p>
                  </div>
                  <div className="text-right flex items-center gap-3">
                    <p className="text-xs text-gray-500">
                      {r.businessDate}
                      {r.createdAt ? ` • ${formatTimeIST(r.createdAt)}` : ""}
                    </p>
                    <button
                      type="button"
                      onClick={() => setPrintingReceipt(r)}
                      className="px-2 py-0.5 text-xs font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded cursor-pointer"
                    >
                      Print Receipt
                    </button>
                    <button
                      type="button"
                      onClick={() => sendCustomerReceiptWhatsApp(r)}
                      className="px-2 py-0.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded cursor-pointer"
                    >
                      WhatsApp
                    </button>
                    {actor.role === "OWNER_ADMIN" && r.status === "POSTED" && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleReverseReceipt(r.id, r.receiptNumber)
                        }
                        className="text-xs text-red-500 hover:text-red-700 cursor-pointer"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
        )}

        {/* Collapsible Statement & Advanced Allocations */}
        <details className="bg-white p-6 rounded-lg border border-slate-200">
          <summary className="text-base font-semibold text-gray-800 cursor-pointer select-none">
            Full Customer Statement & Bill Allocations
          </summary>

          <div className="mt-4 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-gray-600">
                  Month:
                </label>
                <input
                  type="month"
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                  className="px-2 py-1 text-xs border border-gray-300 rounded"
                />
                {monthFilter && (
                  <button
                    type="button"
                    onClick={() => setMonthFilter("")}
                    className="text-xs text-blue-600 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleExportStatementCsv}
                  className="px-3 py-1 text-xs font-medium bg-gray-100 hover:bg-gray-200 rounded cursor-pointer"
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1 text-xs font-medium bg-gray-100 hover:bg-gray-200 rounded cursor-pointer"
                >
                  Print
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="p-2 text-left">Date</th>
                    <th className="p-2 text-left">Reference</th>
                    <th className="p-2 text-right">Gold Charged</th>
                    <th className="p-2 text-right">Gold Received</th>
                    <th className="p-2 text-left">Allocation</th>
                    <th className="p-2 text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  <tr className="bg-gray-50 font-semibold">
                    <td className="p-2">
                      {workspace.statement.monthFilter
                        ? `${workspace.statement.monthFilter}-01`
                        : "OPENING"}
                    </td>
                    <td className="p-2">Opening Balance</td>
                    <td className="p-2 text-right">
                      {Number(workspace.statement.openingDues) > 0
                        ? `${workspace.statement.openingDues}g`
                        : "—"}
                    </td>
                    <td className="p-2 text-right text-emerald-700">
                      {Number(workspace.statement.openingAdvance) > 0
                        ? `${workspace.statement.openingAdvance}g`
                        : "—"}
                    </td>
                    <td className="p-2">—</td>
                    <td className="p-2 text-right">
                      {workspace.statement.openingBalanceLabel}
                    </td>
                  </tr>
                  {workspace.statement.rows.map((r) => (
                    <tr
                      key={r.id}
                      className={
                        r.isAllocationOnly ? "text-gray-500 italic" : ""
                      }
                    >
                      <td className="p-2">{r.date}</td>
                      <td className="p-2">
                        <strong>{r.reference}</strong> — {r.description}
                      </td>
                      <td className="p-2 text-right">
                        {r.goldCharged !== "—" ? `${r.goldCharged}g` : "—"}
                      </td>
                      <td className="p-2 text-right text-emerald-700">
                        {r.goldReceivedCredit !== "—"
                          ? `${r.goldReceivedCredit}g`
                          : "—"}
                      </td>
                      <td className="p-2">{r.allocationAdjustment}</td>
                      <td className="p-2 text-right font-semibold">
                        {r.runningBalanceLabel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {workspace.transactionHistory.allocations.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase text-gray-500 mb-2">
                  Bill Settlement Allocations
                </h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200 text-xs">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="p-2 text-left">Date</th>
                        <th className="p-2 text-left">Receipt #</th>
                        <th className="p-2 text-left">Bill #</th>
                        <th className="p-2 text-right">Settled Fine</th>
                        <th className="p-2 text-center">Status</th>
                        <th className="p-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {workspace.transactionHistory.allocations.map((a) => (
                        <tr key={a.id}>
                          <td className="p-2">
                            {a.businessDate}
                            {a.createdAt ? <span className="text-[11px] text-gray-400 ml-1">{formatTimeIST(a.createdAt)}</span> : null}
                          </td>
                          <td className="p-2">{a.goldReceiptNumber || "—"}</td>
                          <td className="p-2 font-semibold">{a.billNumber}</td>
                          <td className="p-2 text-right">
                            {a.allocatedFineWeight}g
                          </td>
                          <td className="p-2 text-center">{a.status}</td>
                          <td className="p-2 text-right">
                            {actor.role === "OWNER_ADMIN" &&
                              a.status === "ACTIVE" && (
                                <button
                                  type="button"
                                  onClick={() => void handleUndoAllocation(a.id)}
                                  className="text-amber-700 hover:underline cursor-pointer"
                                >
                                  Undo
                                </button>
                              )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </details>

        {/* Modal: View Bill */}
        {viewingBill && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-xl">
              <div className="p-4 border-b flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="font-bold text-gray-800">
                    Bill {viewingBill.billNumber} ({viewingBill.date})
                  </span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setBillViewTab("ISSUED_DOCUMENT")}
                      className={`px-3 py-1 text-xs font-semibold rounded cursor-pointer ${
                        billViewTab === "ISSUED_DOCUMENT"
                          ? "bg-blue-600 text-white"
                          : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      Original Invoice
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillViewTab("LIVE_STATUS")}
                      className={`px-3 py-1 text-xs font-semibold rounded cursor-pointer ${
                        billViewTab === "LIVE_STATUS"
                          ? "bg-blue-600 text-white"
                          : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      Live Payment Status
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {actor.role === "OWNER_ADMIN" &&
                    viewingBill.documentStatus === "POSTED" && (
                      <button
                        type="button"
                        onClick={() => {
                          const id = viewingBill.id;
                          const num = viewingBill.billNumber;
                          setViewingBill(null);
                          void handleCancelBill(id, num);
                        }}
                        className="text-xs text-red-600 hover:underline cursor-pointer"
                      >
                        Cancel Bill
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setViewingBill(null)}
                    className="text-sm font-bold text-gray-600 hover:text-gray-900 cursor-pointer"
                  >
                    ✕ Close
                  </button>
                </div>
              </div>

              <div className="p-4 overflow-y-auto flex-1">
                {billViewTab === "ISSUED_DOCUMENT" ? (
                  viewingBill.previewHtml ? (
                    <div
                      className="border border-gray-200 p-4 rounded bg-white"
                      dangerouslySetInnerHTML={{
                        __html: viewingBill.previewHtml,
                      }}
                    />
                  ) : (
                    <p className="text-sm text-gray-500">
                      No invoice preview available.
                    </p>
                  )
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                    <div className="p-4 border border-gray-200 rounded-lg space-y-2">
                      <div className="font-bold text-gray-800 border-b pb-1">
                        At Bill Issuance
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">
                          Previous Outstanding:
                        </span>
                        <span>
                          {viewingBill.issuedSnapshot.previousOutstandingFine}g
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">New Bill Charge:</span>
                        <span className="font-semibold">
                          {viewingBill.issuedSnapshot.newBillChargeFine}g
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Advance Applied:</span>
                        <span className="text-emerald-700">
                          {viewingBill.issuedSnapshot.advanceAppliedFine}g
                        </span>
                      </div>
                      <div className="flex justify-between font-bold border-t pt-1">
                        <span>Total Due at Issuance:</span>
                        <span>
                          {
                            viewingBill.issuedSnapshot
                              .totalOutstandingAfterIssuanceFine
                          }
                          g
                        </span>
                      </div>
                    </div>

                    <div className="p-4 border border-blue-200 bg-blue-50/40 rounded-lg space-y-2">
                      <div className="font-bold text-blue-900 border-b pb-1">
                        Live Status Today
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Original Charge:</span>
                        <span>
                          {viewingBill.livePaymentStatus.originalFineCharge}g
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Settled So Far:</span>
                        <span className="text-emerald-700 font-semibold">
                          {viewingBill.livePaymentStatus.liveSettledFine}g
                        </span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>Remaining on This Bill:</span>
                        <span className="text-amber-800">
                          {viewingBill.livePaymentStatus.liveRemainingFine}g
                        </span>
                      </div>
                      <div className="flex justify-between border-t pt-1 font-bold">
                        <span>Customer Total Due Today:</span>
                        <span>{summaryCards.goldDue}g</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Modal: Refund Advance */}
        {showRefundModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <form
              onSubmit={handleRefundAdvance}
              className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-base font-bold text-gray-800">
                  Refund Customer Advance Gold
                </h3>
                <button
                  type="button"
                  onClick={() => setShowRefundModal(false)}
                  className="text-gray-500"
                >
                  ✕
                </button>
              </div>
              <p className="text-sm text-gray-600">
                Available Advance:{" "}
                <strong className="text-emerald-700">
                  {summaryCards.advanceAvailable}g fine
                </strong>
              </p>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Fine Gold to Refund (g) *
                </label>
                <input
                  type="number"
                  step="0.001"
                  max={summaryCards.advanceAvailable}
                  required
                  value={refundFineWeight}
                  onChange={(e) => setRefundFineWeight(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Reason *
                </label>
                <input
                  type="text"
                  required
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g. Returned excess advance gold"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRefundModal(false)}
                  className="px-4 py-2 text-sm text-gray-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={postingRefund}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-md cursor-pointer"
                >
                  {postingRefund ? "Refunding..." : "Confirm Refund"}
                </button>
              </div>
            </form>
          </div>
        )}

        {lastRefundReceipt && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-base font-bold text-gray-900">
                  Advance Refund Receipt ({lastRefundReceipt.refundNumber})
                </h3>
                <button
                  type="button"
                  onClick={() => setLastRefundReceipt(null)}
                  className="text-gray-500 cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">Date:</span>
                  <strong className="font-mono">{lastRefundReceipt.date}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">Customer:</span>
                  <strong>{lastRefundReceipt.customerName}</strong>
                </div>
                <div className="flex justify-between text-red-700">
                  <span>Gold Refunded:</span>
                  <strong className="font-mono">
                    {formatWeight3(lastRefundReceipt.refundedFineWeight)} g fine
                  </strong>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Remaining Advance:</span>
                  <strong className="font-mono">
                    {formatWeight3(lastRefundReceipt.remainingAdvance)} g fine
                  </strong>
                </div>
                {lastRefundReceipt.reason && (
                  <div className="flex justify-between gap-2 pt-1 border-t border-gray-200 text-xs">
                    <span className="text-gray-500">Reason:</span>
                    <span className="text-gray-800 text-right">{lastRefundReceipt.reason}</span>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => printRefundReceipt(lastRefundReceipt)}
                  className="px-4 py-2 bg-gray-800 hover:bg-gray-900 text-white text-sm font-semibold rounded-md cursor-pointer"
                >
                  🖨️ Print Receipt
                </button>
                <button
                  type="button"
                  onClick={() => sendRefundReceiptWhatsApp(lastRefundReceipt)}
                  className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-md cursor-pointer"
                >
                  📲 Send on WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => setLastRefundReceipt(null)}
                  className="px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-md cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {showCashModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <form
              onSubmit={handleRecordCashReceipt}
              className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-base font-bold text-gray-800">
                  {cashFormMode === "ADD_CASH_ADVANCE"
                    ? "Add Customer Cash Advance (₹)"
                    : "Receive Cash Payment (₹)"}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowCashModal(false)}
                  className="text-gray-500 cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <p className="text-xs text-gray-600">
                Pending Cash Due: <strong>₹{Number(summaryCards.inrDue || 0).toFixed(2)}</strong> •
                Cash Advance: <strong className="text-emerald-700">₹{Number(summaryCards.inrAdvance || 0).toFixed(2)}</strong>
              </p>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Amount (₹) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  autoFocus
                  value={cashAmountRupees}
                  onChange={(e) => setCashAmountRupees(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Payment Mode
                </label>
                <select
                  value={cashPaymentMode}
                  onChange={(e) =>
                    setCashPaymentMode(
                      e.target.value as "CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE"
                    )
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-md"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Reference / Notes (Optional)
                </label>
                <input
                  type="text"
                  value={cashNotes}
                  onChange={(e) => setCashNotes(e.target.value)}
                  placeholder="e.g. Received via UPI / Cash counter"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCashModal(false)}
                  className="px-4 py-2 text-sm text-gray-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={postingCash}
                  className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-md cursor-pointer"
                >
                  {postingCash ? "Saving..." : "Save Cash Receipt"}
                </button>
              </div>
            </form>
          </div>
        )}

        {lastCashReceipt && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-base font-bold text-gray-900">
                  Cash Receipt ({lastCashReceipt.receiptNumber})
                </h3>
                <button
                  type="button"
                  onClick={() => setLastCashReceipt(null)}
                  className="text-gray-500 cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">Date:</span>
                  <strong className="font-mono">{lastCashReceipt.date}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">Customer:</span>
                  <strong>{lastCashReceipt.customerName}</strong>
                </div>
                <div className="flex justify-between text-blue-700">
                  <span>Cash Received ({lastCashReceipt.paymentMode}):</span>
                  <strong className="font-mono">
                    ₹{Number(lastCashReceipt.amountRupees || 0).toFixed(2)}
                  </strong>
                </div>
                {Number(lastCashReceipt.unallocatedRupees || 0) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Cash Advance Left:</span>
                    <strong className="font-mono">
                      ₹{Number(lastCashReceipt.unallocatedRupees).toFixed(2)}
                    </strong>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => printCashReceipt(lastCashReceipt)}
                  className="px-4 py-2 bg-gray-800 hover:bg-gray-900 text-white text-sm font-semibold rounded-md cursor-pointer"
                >
                  🖨️ Print Receipt
                </button>
                <button
                  type="button"
                  onClick={() => sendCashReceiptWhatsApp(lastCashReceipt)}
                  className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-md cursor-pointer"
                >
                  📲 Send on WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => setLastCashReceipt(null)}
                  className="px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-md cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Printable Customer Payment / Advance Receipt Modal */}
      {printingReceipt && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 print:static print:bg-white print:p-0">
          <div className="bg-white rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl border border-slate-300 print:shadow-none print:border-2 print:border-black">
            <div className="flex items-center justify-between border-b-2 border-slate-800 pb-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  AM Jewellery — Gold Receipt
                </h3>
                <p className="text-xs font-mono text-slate-600">
                  {printingReceipt.receiptNumber} • {printingReceipt.businessDate}
                  {printingReceipt.createdAt ? ` • ${formatTimeIST(printingReceipt.createdAt)}` : ""}
                </p>
              </div>
              <span className="px-2 py-0.5 text-[11px] font-bold rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                {Number(printingReceipt.unallocatedFineWeight) > 0
                  ? "PAYMENT + ADVANCE"
                  : "PAYMENT RECEIPT"}
              </span>
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">Customer:</span>
                <span className="font-bold text-slate-900">
                  {customer.name} ({customer.customerCode})
                </span>
              </div>
              {(() => {
                const totalFine = Number(printingReceipt.totalFineWeight || 0);
                const unallocFine = Number(printingReceipt.unallocatedFineWeight || 0);
                const refundedFine = Number(printingReceipt.refundedFineWeight || 0);
                const settledFromReceipt = Math.max(0, totalFine - unallocFine - refundedFine);
                const settledBills = workspace.transactionHistory.allocations.filter(
                  (a) =>
                    a.goldReceiptId === printingReceipt.id &&
                    a.status === "ACTIVE" &&
                    Number(a.allocatedFineWeight || 0) > 0,
                );
                return (
                  <>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Fine Gold Received:</span>
                      <span className="font-mono font-extrabold text-emerald-700 text-base">
                        +{formatWeight3(totalFine)} g fine
                      </span>
                    </div>
                    {Number(printingReceipt.totalGrossWeight) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Gross Weight:</span>
                        <span className="font-mono text-slate-800">
                          {formatWeight3(printingReceipt.totalGrossWeight)} g
                        </span>
                      </div>
                    )}
                    {settledFromReceipt > 0.0001 && (
                      <div className="bg-amber-50 border border-amber-200 rounded p-2 space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-amber-900 font-medium">
                            Settled Against Pending Bills:
                          </span>
                          <span className="font-mono font-bold text-amber-900">
                            -{formatWeight3(settledFromReceipt)} g fine
                          </span>
                        </div>
                        {settledBills.length > 0 && (
                          <div className="text-[11px] text-amber-800 font-mono">
                            {settledBills
                              .map((b) => `${b.billNumber} (${formatWeight3(b.allocatedFineWeight)} g)`)
                              .join(", ")}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-600">Net Advance Balance (From Receipt):</span>
                      <span className="font-mono font-semibold text-blue-800">
                        {formatWeight3(unallocFine)} g fine
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-2">
                      <span className="text-slate-600">Total Customer Advance:</span>
                      <span className="font-mono font-bold text-blue-800">
                        {formatWeight3(summaryCards.advanceAvailable)} g fine
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Customer Remaining Due:</span>
                      <span className="font-mono font-bold text-amber-800">
                        {formatWeight3(summaryCards.goldDue)} g fine
                      </span>
                    </div>
                  </>
                );
              })()}
              {printingReceipt.notes && (
                <div className="text-xs text-slate-600 bg-slate-50 p-2 rounded border border-slate-200">
                  <strong>Note:</strong> {printingReceipt.notes}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 print:hidden">
              <button
                type="button"
                onClick={() => sendCustomerReceiptWhatsApp(printingReceipt)}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded cursor-pointer"
              >
                Send WhatsApp
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded cursor-pointer"
              >
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setPrintingReceipt(null)}
                className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 text-xs font-semibold rounded cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Split Gold + Cash Receipt Modal */}
      {printingSplitReceipt && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 print:static print:bg-white print:p-0">
          <div className="bg-white rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl border border-slate-300 print:shadow-none print:border-2 print:border-black">
            <div className="flex items-center justify-between border-b-2 border-slate-800 pb-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  AM Jewellery — Gold &amp; Cash Receipt
                </h3>
                <p className="text-xs font-mono text-slate-600">
                  {[
                    printingSplitReceipt.goldReceiptNumber,
                    printingSplitReceipt.cashReceiptNumber,
                  ]
                    .filter(Boolean)
                    .join(" + ")}{" "}
                  • {printingSplitReceipt.businessDate}
                </p>
              </div>
              <span className="px-2 py-0.5 text-[11px] font-bold rounded bg-blue-100 text-blue-800 border border-blue-300">
                GOLD + CASH
              </span>
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">Customer:</span>
                <span className="font-bold text-slate-900">
                  {customer.name} ({customer.customerCode})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Pending Fine Before:</span>
                <span className="font-mono font-semibold text-slate-800">
                  {formatWeight3(printingSplitReceipt.pendingBeforeFine)} g fine
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">
                  Gold Received (Added to Stock):
                </span>
                <span className="font-mono font-extrabold text-emerald-700">
                  +{formatWeight3(printingSplitReceipt.goldReceivedFine)} g fine
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">
                  Fine Converted to {printingSplitReceipt.paymentMode}:
                </span>
                <span className="font-mono font-bold text-blue-700">
                  {formatWeight3(printingSplitReceipt.cashSettledFine)} g = ₹
                  {Number(printingSplitReceipt.cashAmountRupees).toLocaleString(
                    "en-IN",
                    { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                  )}
                  {Number(printingSplitReceipt.goldRatePerGram) > 0
                    ? ` (@ ₹${Number(
                        printingSplitReceipt.goldRatePerGram
                      ).toLocaleString("en-IN")}/g)`
                    : ""}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="text-slate-600 font-semibold">
                  Remaining Pending Due:
                </span>
                <span className="font-mono font-extrabold text-amber-800 text-base">
                  {formatWeight3(printingSplitReceipt.pendingAfterFine)} g fine
                </span>
              </div>
              {printingSplitReceipt.notes && (
                <div className="text-xs text-slate-600 bg-slate-50 p-2 rounded border border-slate-200">
                  <strong>Note:</strong> {printingSplitReceipt.notes}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 print:hidden">
              <button
                type="button"
                onClick={() => {
                  const msg = [
                    `AM Jewellery — Payment Receipt`,
                    `Customer: ${customer.name}`,
                    `Date: ${printingSplitReceipt.businessDate}`,
                    `Pending Before: ${formatWeight3(
                      printingSplitReceipt.pendingBeforeFine
                    )}g fine`,
                    `Gold Received: ${formatWeight3(
                      printingSplitReceipt.goldReceivedFine
                    )}g fine`,
                    `Cash Paid (${printingSplitReceipt.paymentMode}): ${formatWeight3(
                      printingSplitReceipt.cashSettledFine
                    )}g = ₹${Number(
                      printingSplitReceipt.cashAmountRupees
                    ).toLocaleString("en-IN")}`,
                    `Remaining Due: ${formatWeight3(
                      printingSplitReceipt.pendingAfterFine
                    )}g fine`,
                  ].join("\n");
                  const phone = (customer.phone || "").replace(/\D/g, "");
                  const url = phone
                    ? `https://wa.me/${
                        phone.length === 10 ? `91${phone}` : phone
                      }?text=${encodeURIComponent(msg)}`
                    : `https://wa.me/?text=${encodeURIComponent(msg)}`;
                  window.open(url, "_blank", "noopener,noreferrer");
                }}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded cursor-pointer"
              >
                Send WhatsApp
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded cursor-pointer"
              >
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setPrintingSplitReceipt(null)}
                className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 text-xs font-semibold rounded cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {previewOrderPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setPreviewOrderPhoto(null)}
        >
          <div
            className="bg-white rounded-md shadow-xl max-w-lg w-full overflow-hidden border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 bg-slate-50">
              <span className="text-sm font-bold text-slate-900">
                {previewOrderPhoto.title}
              </span>
              <button
                type="button"
                onClick={() => setPreviewOrderPhoto(null)}
                className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="p-4 flex items-center justify-center bg-slate-100">
              <img
                src={previewOrderPhoto.url}
                alt={previewOrderPhoto.title}
                className="max-h-[70vh] w-auto object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
