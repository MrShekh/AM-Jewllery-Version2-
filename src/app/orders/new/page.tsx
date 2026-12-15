"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell, AppShellUser } from "@/components/AppShell";
import { SearchableSelect } from "@/components/SearchableSelect";
import {
  AdDetail,
  ManufacturingWorksheetPreview,
} from "@/components/previews/v1/ManufacturingWorksheetPreview";
import { downloadManufacturingWorksheet } from "@/components/previews/v1/manufacturingWorksheetGenerator";
import {
  adaptV2OrderToV1WorksheetPDFData,
  adaptV2OrderToV1WorksheetProps,
} from "@/lib/previews/v2-preview-adapter";
import {
  CANONICAL_PROCESS_SEQUENCE,
  PROCESS_DISPLAY_LABELS,
  ProcessType,
} from "@/lib/domain/types";
import { getTodayBusinessDateString } from "@/lib/date-and-export";
import {
  compressImageFileForUpload,
  safeParseJsonResponse,
} from "@/lib/image-upload";
import {
  fetchActorCached,
  fetchCachedJson,
  getCachedActor,
  getCachedJson,
} from "@/lib/client-cache";

interface CustomerOption {
  id: string;
  customerCode: string;
  name: string;
}

interface PurityOption {
  id: string;
  code: string;
  displayLabel: string;
  karatLabel: string;
  touchPercent: string;
}

export default function NewOrderPage() {
  const router = useRouter();
  const [actor, setActor] = useState<AppShellUser | null>(null);
  const [customers, setCustomers] = useState<CustomerOption[]>(
    () => getCachedJson<{ customers: CustomerOption[] }>("/api/customers")?.customers || []
  );
  const [purities, setPurities] = useState<PurityOption[]>(
    () => getCachedJson<{ purities: PurityOption[] }>("/api/purities")?.purities || []
  );

  const [bagNumber, setBagNumber] = useState("");
  const [suggestedBagNumber, setSuggestedBagNumber] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [quickCustomerName, setQuickCustomerName] = useState("");
  const [orderName, setOrderName] = useState("");
  const [purityId, setPurityId] = useState("");
  const [targetWeight, setTargetWeight] = useState("");
  const [size, setSize] = useState("");
  const [orderDate, setOrderDate] = useState(getTodayBusinessDateString());
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [isCustomerRepair, setIsCustomerRepair] = useState(false);
  const [customerRepairWeight, setCustomerRepairWeight] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string>("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [selectedProcesses, setSelectedProcesses] = useState<ProcessType[]>([
    "FILING",
    "FREE_POLISH",
    "SETTING",
    "FINAL_POLISH",
  ]);

  const [adDetails, setAdDetails] = useState<AdDetail[]>([
    { id: "ad-1", adSize: "", adPieces: 0 },
    { id: "ad-2", adSize: "", adPieces: 0 },
  ]);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Optional Link Customer Order (App Request)
  const [unlinkedAppItems, setUnlinkedAppItems] = useState<
    Array<{
      itemId: string;
      requestNumber: string;
      customerId: string;
      customerName: string;
      confirmedDeliveryDate: string | null;
      designCode: string;
      designName: string;
      thumbnailUrl: string | null;
      remainingQuantity: number;
      size: string | null;
      purityId: string | null;
      targetWeight: string | null;
      textInstructions: string | null;
      requestedChanges: string | null;
      referenceMediaIds?: string[];
    }>
  >([]);
  const [selectedAppItemId, setSelectedAppItemId] = useState("");
  const [linkedAppQty, setLinkedAppQty] = useState(1);

  const loadInitial = useCallback(async () => {
    const [resolvedActor, cData, pData, bagData] = await Promise.all([
      fetchActorCached(),
      fetchCachedJson<{ ok?: boolean; customers?: CustomerOption[] }>(
        "/api/customers",
        { ttlMs: 120_000 }
      ),
      fetchCachedJson<{ ok?: boolean; purities?: PurityOption[] }>(
        "/api/purities",
        { ttlMs: 300_000 }
      ),
      fetch("/api/orders?meta=next_bag", { cache: "no-store" })
        .then((r) => r.json())
        .catch(() => ({ ok: false })),
    ]);
    if (!resolvedActor) {
      router.push("/login?redirect=/orders/new");
      return;
    }
    setActor(resolvedActor);

    if (bagData?.ok && bagData.nextBagNumber) {
      setSuggestedBagNumber(bagData.nextBagNumber);
      setBagNumber((prev) => (prev ? prev : bagData.nextBagNumber));
    }

    if (cData.ok && cData.customers) {
      setCustomers(cData.customers);
    }
    if (pData.ok && pData.purities) {
      setPurities(pData.purities);
      if (pData.purities.length > 0) {
        setPurityId((prev) => prev || pData.purities![0].id);
      }
    }

    fetch("/api/app-orders", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((ao) => {
        if (ao?.ok && Array.isArray(ao.unlinkedApprovedItems)) {
          setUnlinkedAppItems(ao.unlinkedApprovedItems);
        }
      })
      .catch(() => {});
  }, [router]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  function toggleProcess(p: ProcessType) {
    setSelectedProcesses((prev) => {
      const next = prev.includes(p)
        ? prev.filter((item) => item !== p)
        : [...prev, p];
      return CANONICAL_PROCESS_SEQUENCE.filter((canon) => next.includes(canon));
    });
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const compressed = await compressImageFileForUpload(file);
      const fd = new FormData();
      fd.append("file", compressed);
      const res = await fetch("/api/uploads", {
        method: "POST",
        body: fd,
      });
      const data = await safeParseJsonResponse<{
        ok?: boolean;
        publicUrl?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok || !data.publicUrl) {
        setError(data.error || "Failed to upload photo");
      } else {
        setPhotoUrl(data.publicUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload photo");
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleQuickAddCustomer() {
    if (!quickCustomerName.trim()) return;
    setError(null);
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: quickCustomerName.trim() }),
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      setQuickCustomerName("");
      const nextList = [...customers, data.customer];
      setCustomers(nextList);
      setCustomerId(data.customer.id);
    } else {
      setError(data.error || "Could not create customer");
    }
  }

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!photoUrl) {
      const msg = "Please upload a product photo before creating the bag.";
      setError(msg);
      window.alert(msg);
      return;
    }
    setSubmitting(true);
    try {
      let activeCustomerId = customerId;
      if (!activeCustomerId) {
        const targetName = quickCustomerName.trim() || "Pending Customer";
        const existingPending = customers.find(
          (c) => c.name.toLowerCase() === targetName.toLowerCase()
        );
        if (existingPending) {
          activeCustomerId = existingPending.id;
        } else {
          const cRes = await fetch("/api/customers", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: targetName }),
          });
          const cData = await cRes.json();
          if (!cRes.ok || !cData.ok) {
            setError(cData.error || "Please select or create a customer");
            setSubmitting(false);
            return;
          }
          activeCustomerId = cData.customer.id;
        }
      }

      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bagNumber,
          customerId: activeCustomerId,
          orderName,
          photoUrl: photoUrl || null,
          purityId,
          targetWeight: targetWeight ? targetWeight : null,
          size: size || null,
          orderDate,
          dueDate: dueDate || null,
          notes: notes || null,
          isCustomerRepair,
          customerRepairWeight:
            isCustomerRepair && customerRepairWeight
              ? customerRepairWeight
              : null,
          adDetails: adDetails.filter((a) => a.adSize || a.adPieces > 0),
          selectedProcesses,
          requestLinks: selectedAppItemId
            ? [{ requestItemId: selectedAppItemId, quantity: linkedAppQty }]
            : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Failed to create order");
        setSubmitting(false);
        return;
      }
      router.push(`/production-register?order=${encodeURIComponent(data.orderId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create order");
      setSubmitting(false);
    }
  }

  if (!actor) {
    return <div className="p-6 text-xs text-slate-600">Loading order form...</div>;
  }

  const selectedCustomer = customers.find((c) => c.id === customerId);
  const selectedPurity = purities.find((p) => p.id === purityId);

  const previewInput = {
    bagNumber,
    customerName: selectedCustomer?.name || quickCustomerName || "",
    orderName,
    orderDate,
    dueDate: dueDate || null,
    purityDisplayLabel: selectedPurity?.displayLabel || "22K (92%)",
    purityKaratLabel: selectedPurity?.karatLabel || "22KT",
    targetWeightGrams: targetWeight || 0,
    size,
    photoUrl,
    selectedProcesses,
    adDetails,
  };

  const v1PreviewProps = adaptV2OrderToV1WorksheetProps(previewInput);

  return (
    <AppShell actor={actor}>
      {/* Dedicated Print-Only Container: prints ONLY the Job Card with embedded QR */}
      <div className="print-only-worksheet">
        <ManufacturingWorksheetPreview
          {...v1PreviewProps}
          qrCodeOrderId=""
          qrCodeBagNumber={bagNumber}
        />
      </div>

      <div className="space-y-4 hide-on-print">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Create Manufacturing Order (Bag / Job Card)
            </h1>
            <p className="text-xs text-slate-600">
              Creating an order does not automatically deduct Admin Stock. Metal is deducted when issued to the first selected process.
            </p>
          </div>
        </div>

        {error && (
          <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 text-xs rounded-xs">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Order Creation Form */}
          <form
            onSubmit={handleSubmitOrder}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xs p-4 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Bag / Order Number *
                  </label>
                  {suggestedBagNumber && bagNumber !== suggestedBagNumber && (
                    <button
                      type="button"
                      onClick={() => setBagNumber(suggestedBagNumber)}
                      className="text-[10px] font-semibold text-blue-700 underline cursor-pointer"
                    >
                      Auto ({suggestedBagNumber})
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={bagNumber}
                  onChange={(e) => setBagNumber(e.target.value)}
                  placeholder="e.g. 114 (auto or manual)"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Order / Item Name (Optional)
                </label>
                <input
                  type="text"
                  value={orderName}
                  onChange={(e) => setOrderName(e.target.value)}
                  placeholder="e.g. LR RING (can edit later)"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Purity / Actual Touch *
                </label>
                <select
                  required
                  value={purityId}
                  onChange={(e) => setPurityId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs bg-white"
                >
                  {purities.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.displayLabel} (Touch {p.touchPercent}%)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Customer Selection or Quick Create */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-slate-50 p-3 border border-slate-200 rounded-xs">
              {unlinkedAppItems.length > 0 && (
                <div className="sm:col-span-12 p-3 bg-blue-50/70 border border-blue-200 rounded-xs space-y-2">
                  <div className="text-xs font-bold text-blue-950">
                    Optional: Link Customer Order (Approved App Request)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <select
                      value={selectedAppItemId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSelectedAppItemId(id);
                        const match = unlinkedAppItems.find((x) => x.itemId === id);
                        if (match) {
                          setLinkedAppQty(1);
                          setCustomerId(match.customerId);
                          setOrderName(`${match.designCode} - ${match.designName}`);
                          if (match.size) setSize(match.size);
                          if (match.purityId) setPurityId(match.purityId);
                          if (match.targetWeight) setTargetWeight(match.targetWeight);
                          if (match.confirmedDeliveryDate) {
                            setDueDate(match.confirmedDeliveryDate);
                          }
                          const linkedPhoto =
                            match.thumbnailUrl ||
                            (match.referenceMediaIds?.[0]
                              ? `/api/app-attachments/${match.referenceMediaIds[0]}`
                              : "");
                          if (linkedPhoto) {
                            setPhotoUrl(linkedPhoto);
                          }
                          const noteParts = [
                            `Linked ${match.requestNumber}`,
                            match.requestedChanges,
                            match.textInstructions,
                          ].filter(Boolean);
                          setNotes(noteParts.join(" • "));
                        }
                      }}
                      className="sm:col-span-9 px-2.5 py-1.5 text-xs bg-white border border-blue-300 rounded-xs"
                    >
                      <option value="">-- Walk-in / Manual Bag (No App Request) --</option>
                      {unlinkedAppItems.map((it) => (
                        <option key={it.itemId} value={it.itemId}>
                          {it.requestNumber} • {it.customerName} • {it.designCode} ({it.designName}) — {it.remainingQuantity} pcs left
                        </option>
                      ))}
                    </select>
                    {selectedAppItemId && (
                      <input
                        type="number"
                        min={1}
                        max={
                          unlinkedAppItems.find((x) => x.itemId === selectedAppItemId)
                            ?.remainingQuantity || 1
                        }
                        value={linkedAppQty}
                        onChange={(e) =>
                          setLinkedAppQty(Math.max(1, Number(e.target.value || 1)))
                        }
                        className="sm:col-span-3 px-2.5 py-1.5 text-xs bg-white border border-blue-300 rounded-xs font-mono"
                        title="Quantity to link to this bag"
                      />
                    )}
                  </div>
                </div>
              )}

              <div className="sm:col-span-6">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Customer *
                </label>
                <SearchableSelect
                  value={customerId}
                  onChange={(val) => setCustomerId(val)}
                  emptyOptionLabel="-- Unknown / Assign Later --"
                  searchPlaceholder="Search customer name or code (e.g. suvam)..."
                  options={customers.map((c) => ({
                    value: c.id,
                    label: c.name,
                    sublabel: c.customerCode,
                  }))}
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Or Quick-Create Customer
                </label>
                <input
                  type="text"
                  value={quickCustomerName}
                  onChange={(e) => setQuickCustomerName(e.target.value)}
                  placeholder="New Customer Name"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs bg-white"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  onClick={handleQuickAddCustomer}
                  className="w-full py-1.5 px-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-xs cursor-pointer"
                >
                  + Create
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Weight (Text / Grams)
                </label>
                <input
                  type="text"
                  value={targetWeight}
                  onChange={(e) => setTargetWeight(e.target.value)}
                  placeholder="e.g. 20.000 or 15-16g"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Size
                </label>
                <input
                  type="text"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                  placeholder="e.g. 16"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Order Date *
                </label>
                <input
                  type="date"
                  required
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Due Date
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs"
                />
              </div>
            </div>

            {/* Customer Repair Piece Toggle (Customer's Own Gold) */}
            <div
              className={`p-3 border rounded-xs space-y-2 transition-colors ${
                isCustomerRepair
                  ? "bg-amber-50/90 border-amber-400"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isCustomerRepair}
                  onChange={(e) => setIsCustomerRepair(e.target.checked)}
                  className="mt-0.5 cursor-pointer"
                />
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    Customer Repair Piece (Customer&apos;s Own Gold — Does NOT deduct from Admin Stock)
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    Use this when a customer brings their own gold jewellery for repair. Initial gold IN goes to Karigar custody &amp; loss tracking without deducting Admin Stock; extra gold added later deducts from Admin Stock normally, and billing charges/credits only the net difference (Out − In) + making/wastage.
                  </div>
                </div>
              </label>
              {isCustomerRepair && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 pl-6">
                  <div>
                    <label className="block text-[11px] font-semibold text-amber-950 mb-1">
                      Customer Piece Weight In (g) — Optional
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      value={customerRepairWeight}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCustomerRepairWeight(v);
                        if (!targetWeight && v) {
                          setTargetWeight(v);
                        }
                      }}
                      placeholder="e.g. 5.000"
                      className="w-full px-2.5 py-1.5 text-xs border border-amber-300 bg-white rounded-xs font-mono font-bold text-amber-950"
                    />
                  </div>
                  <div className="text-[11px] text-amber-900 flex items-center">
                    If weighed later during Give Work (Filing / Polish / Setting IN), that initial IN weight automatically locks as Customer&apos;s Piece In Weight.
                  </div>
                </div>
              )}
            </div>

            {/* Canonical Process Sequence Selection */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xs space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-800">
                  Selected Manufacturing Processes (Canonical Order Preserved) *
                </label>
                <span className="text-[11px] font-mono text-blue-800">
                  {selectedProcesses.map((p) => PROCESS_DISPLAY_LABELS[p]).join(" → ") ||
                    "None"}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {CANONICAL_PROCESS_SEQUENCE.map((p, idx) => {
                  const checked = selectedProcesses.includes(p);
                  return (
                    <label
                      key={p}
                      className={`flex items-center gap-2 p-2 border rounded-xs text-xs font-medium cursor-pointer ${
                        checked
                          ? "bg-blue-50 border-blue-600 text-blue-900"
                          : "bg-white border-slate-300 text-slate-700"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleProcess(p)}
                      />
                      <span>
                        {idx + 1}. {PROCESS_DISPLAY_LABELS[p]}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Photo Upload & Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Order Product Photo (Optional)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="w-full text-xs text-slate-600 file:mr-2 file:py-1 file:px-2.5 file:border file:border-slate-300 file:rounded-xs file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700"
                />
                {uploadingPhoto && (
                  <p className="text-[11px] text-blue-700 mt-1">
                    Uploading photo...
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Workshop Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Special instructions..."
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-xs"
                />
              </div>
            </div>

            {/* Worksheet AD Details */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">
                  Job Card AD Stone Specification Rows
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setAdDetails((prev) => [
                      ...prev,
                      { id: `ad-${Date.now()}`, adSize: "", adPieces: 0 },
                    ])
                  }
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  + Add AD Row
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {adDetails.map((ad, i) => (
                  <div
                    key={ad.id}
                    className="flex items-center gap-1 bg-slate-50 p-1.5 border border-slate-200 rounded-xs"
                  >
                    <input
                      type="text"
                      value={ad.adSize}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAdDetails((prev) =>
                          prev.map((item, idx) =>
                            idx === i ? { ...item, adSize: val } : item
                          )
                        );
                      }}
                      placeholder="Size"
                      className="w-1/2 px-1.5 py-1 text-xs bg-white border border-slate-300 rounded-xs"
                    />
                    <input
                      type="number"
                      min="0"
                      value={ad.adPieces || ""}
                      onChange={(e) => {
                        const val = Number(e.target.value || 0);
                        setAdDetails((prev) =>
                          prev.map((item, idx) =>
                            idx === i ? { ...item, adPieces: val } : item
                          )
                        );
                      }}
                      placeholder="Pcs"
                      className="w-1/2 px-1.5 py-1 text-xs bg-white border border-slate-300 rounded-xs font-mono"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xs hover:bg-slate-100 cursor-pointer"
              >
                Print Job Card
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadManufacturingWorksheet(
                    adaptV2OrderToV1WorksheetPDFData(previewInput)
                  )
                }
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xs hover:bg-slate-100 cursor-pointer"
              >
                Download V1 Worksheet PDF
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xs cursor-pointer"
              >
                {submitting ? "Creating Order..." : "Create Order & Open Register"}
              </button>
            </div>
          </form>

          {/* Right: Preserved V1 Live Preview (Exact 400px Layout) */}
          <div className="lg:col-span-5 flex flex-col items-center bg-white border border-slate-200 rounded-xs p-4">
            <div className="w-full flex items-center justify-between border-b border-slate-200 pb-2 mb-3">
              <span className="text-xs font-bold text-slate-800">
                Preserved V1 Live Job Card Preview (400px)
              </span>
              <span className="text-[10px] font-mono text-slate-500">
                Exact V1 Typography & Borders
              </span>
            </div>
            <ManufacturingWorksheetPreview
              {...v1PreviewProps}
              qrCodeOrderId=""
              qrCodeBagNumber={bagNumber}
            />
          </div>
        </div>
      </div>
    </AppShell>
  );
}

