"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AppShell, AppShellUser } from "@/components/AppShell";
import { fetchActorCached, getCachedActor } from "@/lib/client-cache";
import { ArrowLeft, RefreshCw } from "lucide-react";

interface KarigarOption {
  id: string;
  name: string;
  karigarCode: string;
}

interface CheckpointItem {
  id: string;
  businessDate: string;
  previousMetalWeight: string;
  extraGoldAddedWeight: string;
  extraMetalReturnedWeight: string;
  weighedMetalWeight: string;
  weighedStoneWeight: string;
  newlyRecordedLossWeight: string;
  heldByAdminAfterWeigh: boolean;
  notes: string | null;
}

interface VisitItem {
  id: string;
  visitNumber: number;
  karigarId: string;
  karigarName: string;
  businessDate: string;
  status: string;
  heldByAdmin: boolean;
  isPieceSplit: boolean;
  metalInWeight: string;
  nonGoldInWeight: string;
  grossInWeight: string;
  lastWeighedMetalWeight: string;
  extraGoldAddedWeight: string;
  custodyRemainingWeight: string;
  metalOutWeight: string;
  extraMetalReturnedWeight: string;
  rawLossWeight: string;
  checkpoints: CheckpointItem[];
}

interface ProcessItem {
  id: string;
  processType: string;
  processLabel: string;
  sequenceOrder: number;
  status: string;
  assignedKarigar: { id: string; name: string; karigarCode: string } | null;
  issuedMetalWeight: string;
  returnedMetalWeight: string;
  closedLossWeight: string;
  custodyMetalWeight: string;
  visits: VisitItem[];
}

interface FlexibleOrderData {
  ok: boolean;
  order: {
    id: string;
    bagNumber: string;
    orderName: string;
    status: string;
    deliveryStatus: string;
    billingStatus: string;
    orderDate: string;
    dueDate: string | null;
    customer: { id: string; name: string; customerCode: string };
    purity: { id: string; displayLabel: string; touchPercent: string };
    initialIssuedMetalWeight: string;
    currentOrderMetalWeight: string;
    inKarigarCustodyMetalWeight: string;
    availableBagMetalWeight: string;
    heldByAdminOpenVisitMetalWeight: string;
    currentStoneWeight: string;
    currentGrossWeight: string;
    totalRawLossWeight: string;
  };
  processes: ProcessItem[];
  lossRecords: Array<{
    id: string;
    processType: string;
    processLabel: string;
    karigarName: string;
    businessDate: string;
    rawMetalLossWeight: string;
    fineEquivalentLossWeight: string;
    recoveredFineWeight: string;
    writtenOffFineWeight: string;
    remainingFineWeight: string;
    eligibilityStatus: string;
  }>;
}

type ActiveAction =
  | null
  | "GIVE_FOR_WORK"
  | "ADD_GOLD"
  | "UPDATE_STONES"
  | "WEIGH_CURRENT_WORK"
  | "RECEIVE_WORK";

export default function OrderFlexibleWorkspacePage() {
  const params = useParams();
  const orderId = String(params?.id || "");

  const [actor, setActor] = useState<AppShellUser | null>(
    () => getCachedActor() as AppShellUser | null
  );
  const [data, setData] = useState<FlexibleOrderData | null>(null);
  const [karigars, setKarigars] = useState<KarigarOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [activeAction, setActiveAction] = useState<ActiveAction>(null);
  const [selectedVisitId, setSelectedVisitId] = useState<string>("");

  // Give for Work state
  const [gfwProcess, setGfwProcess] = useState("FILING");
  const [gfwKarigarId, setGfwKarigarId] = useState("");
  const [gfwPieceMetal, setGfwPieceMetal] = useState("");
  const [gfwFreshGold, setGfwFreshGold] = useState("0");
  const [gfwNotes, setGfwNotes] = useState("");

  // Add Gold state
  const [addGoldAmount, setAddGoldAmount] = useState("");
  const [addGoldNotes, setAddGoldNotes] = useState("");

  // Stones state
  const [stoneType, setStoneType] = useState("AD");
  const [stoneDir, setStoneDir] = useState<"ADDED" | "REMOVED_LOST">("ADDED");
  const [stoneWeight, setStoneWeight] = useState("");
  const [stoneNotes, setStoneNotes] = useState("");

  // Weigh Current Work state
  const [weighMetal, setWeighMetal] = useState("");
  const [weighExtraRet, setWeighExtraRet] = useState("0");
  const [weighHoldAdmin, setWeighHoldAdmin] = useState(false);
  const [weighIncreaseReason, setWeighIncreaseReason] = useState("");
  const [weighNotes, setWeighNotes] = useState("");

  // Receive Work state
  const [recvMetal, setRecvMetal] = useState("");
  const [recvStone, setRecvStone] = useState("");
  const [recvExtraRet, setRecvExtraRet] = useState("0");
  const [recvReason, setRecvReason] = useState("");
  const [recvNotes, setRecvNotes] = useState("");
  const [weighIncreaseSource, setWeighIncreaseSource] = useState<
    "KARIGAR_RETAINED_RETURN" | "FRESH_ADMIN_GOLD" | "CORRECTION"
  >("KARIGAR_RETAINED_RETURN");
  const [recvIncreaseSource, setRecvIncreaseSource] = useState<
    "KARIGAR_RETAINED_RETURN" | "FRESH_ADMIN_GOLD" | "CORRECTION"
  >("KARIGAR_RETAINED_RETURN");

  const loadData = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError(null);
    try {
      const [wsRes, karRes] = await Promise.all([
        fetch(`/api/orders/${orderId}/flexible`, { cache: "no-store" }),
        fetch("/api/karigars", { cache: "no-store" }),
      ]);
      const wsJson = (await wsRes.json()) as FlexibleOrderData & {
        error?: string;
      };
      const karJson = await karRes.json();
      if (!wsRes.ok || !wsJson.ok) {
        setError(wsJson.error || "Failed to load bag workspace");
      } else {
        setData(wsJson);
        setGfwPieceMetal(wsJson.order.availableBagMetalWeight);
        const openV = wsJson.processes
          .flatMap((p) => p.visits)
          .find((v) => v.status === "OPEN" || v.status === "PARTIAL");
        if (openV) {
          setSelectedVisitId(openV.id);
          setRecvStone(openV.nonGoldInWeight);
        }
      }
      if (karJson?.ok && Array.isArray(karJson.karigars)) {
        setKarigars(karJson.karigars);
        if (!gfwKarigarId && karJson.karigars.length > 0) {
          setGfwKarigarId(karJson.karigars[0].id);
        }
      }
    } catch {
      setError("Network error loading bag workspace");
    } finally {
      setLoading(false);
    }
  }, [orderId, gfwKarigarId]);

  useEffect(() => {
    fetchActorCached().then((a) => {
      if (a) setActor(a as AppShellUser);
    });
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function submitAction(payload: Record<string, unknown>, successMsg: string) {
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/flexible`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) {
        setError(j.error || "Action failed");
      } else {
        setMessage(successMsg);
        setActiveAction(null);
        await loadData();
      }
    } catch {
      setError("Network error submitting action");
    } finally {
      setSubmitting(false);
    }
  }

  if (!actor) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading...
      </div>
    );
  }

  const openVisits =
    data?.processes
      .flatMap((p) =>
        p.visits.map((v) => ({
          ...v,
          processLabel: p.processLabel,
          processType: p.processType,
        }))
      )
      .filter((v) => v.status === "OPEN" || v.status === "PARTIAL") || [];

  return (
    <AppShell actor={actor}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              href="/scheduler"
              className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Delivery Scheduler
            </Link>
            <h1 className="text-2xl font-bold text-slate-900">
              {data ? `Bag #${data.order.bagNumber} — ${data.order.orderName}` : "Bag Workspace"}
            </h1>
            {data && (
              <p className="text-xs text-slate-600 mt-0.5">
                {data.order.customer.name} ({data.order.customer.customerCode}) •{" "}
                {data.order.purity.displayLabel} ({data.order.purity.touchPercent}%) •{" "}
                Created: {data.order.orderDate}
                {data.order.dueDate ? ` • Due: ${data.order.dueDate}` : ""}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/production-register"
              className="px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Production Register
            </Link>
            <button
              type="button"
              onClick={() => void loadData()}
              className="px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded text-sm">
            {error}
          </div>
        )}
        {message && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded text-sm">
            {message}
          </div>
        )}

        {loading && !data ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
            Loading bag details...
          </div>
        ) : (
          data && (
            <>
              {/* Bag Stock & Weight Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <div className="bg-white border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">
                    Total Fresh Gold Issued
                  </div>
                  <div className="text-lg font-mono font-bold text-slate-900 mt-0.5">
                    {data.order.initialIssuedMetalWeight}g
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">
                    Current Order Metal
                  </div>
                  <div className="text-lg font-mono font-bold text-blue-800 mt-0.5">
                    {data.order.currentOrderMetalWeight}g
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">
                    In Karigar Custody
                  </div>
                  <div className="text-lg font-mono font-bold text-amber-800 mt-0.5">
                    {data.order.inKarigarCustodyMetalWeight}g
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">
                    Available / Held Bag Metal
                  </div>
                  <div className="text-lg font-mono font-bold text-emerald-700 mt-0.5">
                    {data.order.availableBagMetalWeight}g
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">
                    AD / KL Stones
                  </div>
                  <div className="text-lg font-mono font-bold text-purple-800 mt-0.5">
                    {data.order.currentStoneWeight}g
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">
                    Gross (Metal + Stone)
                  </div>
                  <div className="text-lg font-mono font-bold text-slate-900 mt-0.5">
                    {data.order.currentGrossWeight}g
                  </div>
                </div>
              </div>

              {/* Current Location & Status Banner */}
              {openVisits.length > 0 ? (
                <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 space-y-2">
                  <div className="text-xs font-bold text-amber-950 uppercase tracking-wide">
                    Currently Running Work ({openVisits.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {openVisits.map((v) => (
                      <div
                        key={v.id}
                        className="flex flex-wrap items-center gap-2 bg-white border border-amber-200 rounded px-3 py-1.5 text-xs"
                      >
                        <span className="font-bold text-slate-900">
                          {v.processLabel}
                        </span>
                        <span className="text-slate-600">• {v.karigarName}</span>
                        <span className="font-mono font-semibold text-blue-800">
                          {v.lastWeighedMetalWeight}g metal
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold rounded border ${
                            v.heldByAdmin
                              ? "bg-blue-50 text-blue-800 border-blue-300"
                              : "bg-amber-100 text-amber-900 border-amber-300"
                          }`}
                        >
                          {v.heldByAdmin ? "Held by Admin" : "With Karigar"}
                        </span>
                        {v.heldByAdmin && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              void submitAction(
                                {
                                  action: "RESUME_HELD_WORK",
                                  processVisitId: v.id,
                                },
                                `Returned unfinished ${v.lastWeighedMetalWeight}g to ${v.karigarName}`
                              )
                            }
                            className="px-2.5 py-0.5 bg-blue-700 hover:bg-blue-800 text-white rounded text-[11px] font-semibold cursor-pointer"
                          >
                            Give Back to Karigar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-xs text-emerald-900 font-medium">
                  No open karigar visit right now —{" "}
                  <strong>{data.order.availableBagMetalWeight}g</strong> is with
                  Admin/Bag, ready for the next process (or Repair / Completion).
                </div>
              )}

              {/* Action Buttons */}
              <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setActiveAction(
                      activeAction === "GIVE_FOR_WORK" ? null : "GIVE_FOR_WORK"
                    )
                  }
                  className="px-3 py-1.5 bg-slate-900 text-white rounded text-xs font-semibold cursor-pointer hover:bg-slate-800"
                >
                  + Give for Work (Any Process / Repair)
                </button>
                <button
                  type="button"
                  disabled={openVisits.length === 0}
                  onClick={() =>
                    setActiveAction(activeAction === "ADD_GOLD" ? null : "ADD_GOLD")
                  }
                  className="px-3 py-1.5 bg-amber-600 text-white rounded text-xs font-semibold cursor-pointer hover:bg-amber-700 disabled:opacity-40"
                >
                  + Add Fresh Gold
                </button>
                <button
                  type="button"
                  disabled={openVisits.length === 0}
                  onClick={() =>
                    setActiveAction(
                      activeAction === "UPDATE_STONES" ? null : "UPDATE_STONES"
                    )
                  }
                  className="px-3 py-1.5 bg-purple-600 text-white rounded text-xs font-semibold cursor-pointer hover:bg-purple-700 disabled:opacity-40"
                >
                  + Add / Remove Stones (AD/KL)
                </button>
                <button
                  type="button"
                  disabled={openVisits.length === 0}
                  onClick={() =>
                    setActiveAction(
                      activeAction === "WEIGH_CURRENT_WORK"
                        ? null
                        : "WEIGH_CURRENT_WORK"
                    )
                  }
                  className="px-3 py-1.5 bg-blue-600 text-white rounded text-xs font-semibold cursor-pointer hover:bg-blue-700 disabled:opacity-40"
                >
                  Weigh Current Work (Checkpoint)
                </button>
                <button
                  type="button"
                  disabled={openVisits.length === 0}
                  onClick={() =>
                    setActiveAction(
                      activeAction === "RECEIVE_WORK" ? null : "RECEIVE_WORK"
                    )
                  }
                  className="px-3 py-1.5 bg-emerald-700 text-white rounded text-xs font-semibold cursor-pointer hover:bg-emerald-800 disabled:opacity-40"
                >
                  Receive Work (Finish Step)
                </button>
              </div>

              {/* Action Forms */}
              {activeAction === "GIVE_FOR_WORK" && (
                <div className="bg-slate-50 border border-slate-300 rounded-lg p-4 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    Give for Work (Free-Form Process / Repair)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Process
                      </label>
                      <select
                        value={gfwProcess}
                        onChange={(e) => setGfwProcess(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        <option value="FILING">Filing</option>
                        <option value="FREE_POLISH">Free Polish</option>
                        <option value="SETTING">Setting</option>
                        <option value="NOKSI">Noksi</option>
                        <option value="FINAL_POLISH">Final Polish</option>
                        <option value="REPAIRING">Repairing</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Karigar
                      </label>
                      <select
                        value={gfwKarigarId}
                        onChange={(e) => setGfwKarigarId(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        {karigars.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.name} ({k.karigarCode})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Existing Bag Metal (g)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={gfwPieceMetal}
                        onChange={(e) => setGfwPieceMetal(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Fresh Gold from Admin (g)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={gfwFreshGold}
                        onChange={(e) => setGfwFreshGold(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Notes
                      </label>
                      <input
                        type="text"
                        value={gfwNotes}
                        onChange={(e) => setGfwNotes(e.target.value)}
                        placeholder="Optional..."
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={submitting || !gfwKarigarId}
                    onClick={() =>
                      void submitAction(
                        {
                          action: "GIVE_FOR_WORK",
                          processType: gfwProcess,
                          karigarId: gfwKarigarId,
                          pieceMetalWeight: gfwPieceMetal,
                          freshGoldFromAdmin: gfwFreshGold,
                          notes: gfwNotes,
                        },
                        `Issued bag to ${gfwProcess}`
                      )
                    }
                    className="px-4 py-1.5 bg-slate-900 text-white rounded text-xs font-bold cursor-pointer"
                  >
                    {submitting ? "Saving..." : "Confirm Issue"}
                  </button>
                </div>
              )}

              {activeAction === "ADD_GOLD" && openVisits.length > 0 && (
                <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 space-y-3">
                  <h3 className="text-sm font-bold text-amber-950">
                    Add Fresh Gold from Admin Stock
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold mb-1">Active Visit</label>
                      <select
                        value={selectedVisitId}
                        onChange={(e) => setSelectedVisitId(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        {openVisits.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.processLabel} — {v.karigarName} (Prev {v.lastWeighedMetalWeight}g)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        Fresh Gold Weight (g)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={addGoldAmount}
                        onChange={(e) => setAddGoldAmount(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Notes</label>
                      <input
                        type="text"
                        value={addGoldNotes}
                        onChange={(e) => setAddGoldNotes(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={submitting || !addGoldAmount}
                    onClick={() =>
                      void submitAction(
                        {
                          action: "ADD_GOLD",
                          processVisitId: selectedVisitId,
                          addedGoldWeight: addGoldAmount,
                          notes: addGoldNotes,
                        },
                        `Added ${addGoldAmount}g fresh gold from Admin Stock`
                      )
                    }
                    className="px-4 py-1.5 bg-amber-700 text-white rounded text-xs font-bold cursor-pointer"
                  >
                    {submitting ? "Saving..." : "Confirm Add Gold"}
                  </button>
                </div>
              )}

              {activeAction === "UPDATE_STONES" && openVisits.length > 0 && (
                <div className="bg-purple-50 border border-purple-300 rounded-lg p-4 space-y-3">
                  <h3 className="text-sm font-bold text-purple-950">
                    Add / Remove Stones (AD / KL) — Zero Metal Stock Change
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold mb-1">Active Visit</label>
                      <select
                        value={selectedVisitId}
                        onChange={(e) => setSelectedVisitId(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        {openVisits.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.processLabel} — {v.karigarName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Stone Type</label>
                      <select
                        value={stoneType}
                        onChange={(e) => setStoneType(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        <option value="AD">AD</option>
                        <option value="KL">KL</option>
                        <option value="STONE">Other Stone</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Action</label>
                      <select
                        value={stoneDir}
                        onChange={(e) =>
                          setStoneDir(e.target.value as "ADDED" | "REMOVED_LOST")
                        }
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        <option value="ADDED">Added to Bag</option>
                        <option value="REMOVED_LOST">Removed / Lost</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Weight (g)</label>
                      <input
                        type="number"
                        step="0.001"
                        value={stoneWeight}
                        onChange={(e) => setStoneWeight(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono bg-white"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={submitting || !stoneWeight}
                    onClick={() =>
                      void submitAction(
                        {
                          action: "UPDATE_STONES",
                          processVisitId: selectedVisitId,
                          componentType: stoneType,
                          direction: stoneDir,
                          weightGrams: stoneWeight,
                          notes: stoneNotes,
                        },
                        `Updated ${stoneType} stone weight (${stoneWeight}g)`
                      )
                    }
                    className="px-4 py-1.5 bg-purple-700 text-white rounded text-xs font-bold cursor-pointer"
                  >
                    {submitting ? "Saving..." : "Save Stone Entry"}
                  </button>
                </div>
              )}

              {activeAction === "WEIGH_CURRENT_WORK" && openVisits.length > 0 && (
                <div className="bg-blue-50 border border-blue-300 rounded-lg p-4 space-y-3">
                  <h3 className="text-sm font-bold text-blue-950">
                    Weigh Current Work (Record Loss Now &amp; Keep Work Open)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold mb-1">Active Visit</label>
                      <select
                        value={selectedVisitId}
                        onChange={(e) => setSelectedVisitId(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        {openVisits.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.processLabel} — {v.karigarName} (Prev {v.lastWeighedMetalWeight}g + Added {v.extraGoldAddedWeight}g)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        Current Metal Weight (g)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={weighMetal}
                        onChange={(e) => setWeighMetal(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        Extra Metal Returned (g)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={weighExtraRet}
                        onChange={(e) => setWeighExtraRet(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        If Weight Increased (Source)
                      </label>
                      <select
                        value={weighIncreaseSource}
                        onChange={(e) =>
                          setWeighIncreaseSource(
                            e.target.value as
                              | "KARIGAR_RETAINED_RETURN"
                              | "FRESH_ADMIN_GOLD"
                              | "CORRECTION"
                          )
                        }
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        <option value="KARIGAR_RETAINED_RETURN">
                          Karigar Own / Retained Gold (Reduce Loss)
                        </option>
                        <option value="FRESH_ADMIN_GOLD">
                          Fresh Gold from Admin Stock
                        </option>
                        <option value="CORRECTION">
                          Weighing Correction
                        </option>
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={weighHoldAdmin}
                        onChange={(e) => setWeighHoldAdmin(e.target.checked)}
                      />
                      Hold unfinished order with Admin (otherwise continues with Karigar)
                    </label>
                    <button
                      type="button"
                      disabled={submitting || weighMetal === ""}
                      onClick={() =>
                        void submitAction(
                          {
                            action: "WEIGH_CURRENT_WORK",
                            processVisitId: selectedVisitId,
                            currentMetalWeight: weighMetal,
                            extraMetalReturnedWeight: weighExtraRet || 0,
                            heldByAdminAfterWeigh: weighHoldAdmin,
                            weightIncreaseSource: weighIncreaseSource,
                            weightIncreaseReason: weighIncreaseReason || undefined,
                            notes: weighNotes,
                          },
                          "Checkpoint recorded and loss marked eligible for recovery"
                        )
                      }
                      className="px-4 py-1.5 bg-blue-700 text-white rounded text-xs font-bold cursor-pointer"
                    >
                      {submitting ? "Saving..." : "Record Checkpoint"}
                    </button>
                  </div>
                </div>
              )}

              {activeAction === "RECEIVE_WORK" && openVisits.length > 0 && (
                <div className="bg-emerald-50 border border-emerald-300 rounded-lg p-4 space-y-3">
                  <h3 className="text-sm font-bold text-emerald-950">
                    Receive Work (Finish Step &amp; Return to Bag)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold mb-1">Active Visit</label>
                      <select
                        value={selectedVisitId}
                        onChange={(e) => setSelectedVisitId(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        {openVisits.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.processLabel} — {v.karigarName} (Prev {v.lastWeighedMetalWeight}g)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        Returned Metal Weight (g)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={recvMetal}
                        onChange={(e) => setRecvMetal(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        Returned Stone Weight (g)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={recvStone}
                        onChange={(e) => setRecvStone(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        Extra Metal Returned (g)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        value={recvExtraRet}
                        onChange={(e) => setRecvExtraRet(e.target.value)}
                        className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        If Weight Increased (Source)
                      </label>
                      <select
                        value={recvIncreaseSource}
                        onChange={(e) =>
                          setRecvIncreaseSource(
                            e.target.value as
                              | "KARIGAR_RETAINED_RETURN"
                              | "FRESH_ADMIN_GOLD"
                              | "CORRECTION"
                          )
                        }
                        className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                      >
                        <option value="KARIGAR_RETAINED_RETURN">
                          Karigar Own / Retained Gold (Reduce Loss)
                        </option>
                        <option value="FRESH_ADMIN_GOLD">
                          Fresh Gold from Admin Stock
                        </option>
                        <option value="CORRECTION">
                          Weighing Correction
                        </option>
                      </select>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={submitting || recvMetal === ""}
                    onClick={() =>
                      void submitAction(
                        {
                          action: "RECEIVE_WORK",
                          processVisitId: selectedVisitId,
                          returnedMetalWeight: recvMetal,
                          returnedStoneWeight: recvStone || 0,
                          extraMetalReturnedWeight: recvExtraRet || 0,
                          weightIncreaseSource: recvIncreaseSource,
                          weightIncreaseReason: recvReason || undefined,
                          notes: recvNotes,
                        },
                        "Work received and process closed"
                      )
                    }
                    className="px-4 py-1.5 bg-emerald-700 text-white rounded text-xs font-bold cursor-pointer"
                  >
                    {submitting ? "Saving..." : "Confirm Receive Work"}
                  </button>
                </div>
              )}

              {/* Process & Checkpoint History */}
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <h2 className="text-sm font-bold text-slate-900">
                  Process Steps &amp; Checkpoints ({data.processes.length})
                </h2>
                {data.processes.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No process steps recorded yet. Click &ldquo;+ Give for Work&rdquo; above.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.processes.map((p) => (
                      <div
                        key={p.id}
                        className="border border-slate-200 rounded-md p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-xs text-slate-900">
                            #{p.sequenceOrder} {p.processLabel}{" "}
                            <span className="font-normal text-slate-500">
                              ({p.assignedKarigar?.name || "Unassigned"})
                            </span>
                          </div>
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-slate-100 text-slate-700">
                            {p.status} • Loss: {p.closedLossWeight}g
                          </span>
                        </div>
                        {p.visits.map((v) => (
                          <div
                            key={v.id}
                            className="bg-slate-50 rounded p-2 text-xs space-y-1.5"
                          >
                            <div className="flex flex-wrap justify-between gap-2">
                              <span>
                                <strong>{v.karigarName}</strong> • {v.businessDate} •{" "}
                                <span className="font-mono">
                                  In {v.metalInWeight}g → Prev {v.lastWeighedMetalWeight}g
                                  {v.status === "CLOSED" ? ` → Out ${v.metalOutWeight}g` : ""}
                                </span>
                              </span>
                              <span className="font-bold">{v.status}</span>
                            </div>
                            {v.checkpoints.length > 0 && (
                              <div className="pl-3 border-l-2 border-blue-300 space-y-1">
                                {v.checkpoints.map((c) => (
                                  <div key={c.id} className="text-[11px] text-slate-600 font-mono">
                                    [{c.businessDate}] {c.previousMetalWeight}g +{" "}
                                    {c.extraGoldAddedWeight}g added →{" "}
                                    <strong>{c.weighedMetalWeight}g</strong> (Loss:{" "}
                                    <span className="text-red-700 font-bold">
                                      {c.newlyRecordedLossWeight}g
                                    </span>
                                    )
                                    {c.heldByAdminAfterWeigh ? " • Held by Admin" : ""}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Loss Records */}
              <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Bag Loss Records ({data.lossRecords.length})
                </h2>
                {data.lossRecords.length === 0 ? (
                  <p className="text-xs text-slate-500">No losses recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200">
                          <th className="p-2 text-left">Date</th>
                          <th className="p-2 text-left">Process</th>
                          <th className="p-2 text-left">Karigar</th>
                          <th className="p-2 text-right">Raw Loss (g)</th>
                          <th className="p-2 text-right">Fine Loss (g)</th>
                          <th className="p-2 text-right">Recovered (g)</th>
                          <th className="p-2 text-right">Remaining (g)</th>
                          <th className="p-2 text-left">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.lossRecords.map((l) => (
                          <tr key={l.id} className="border-b border-slate-100 font-mono">
                            <td className="p-2">{l.businessDate}</td>
                            <td className="p-2 font-sans">{l.processLabel}</td>
                            <td className="p-2 font-sans">{l.karigarName}</td>
                            <td className="p-2 text-right">{l.rawMetalLossWeight}</td>
                            <td className="p-2 text-right">{l.fineEquivalentLossWeight}</td>
                            <td className="p-2 text-right text-emerald-700">
                              {l.recoveredFineWeight}
                            </td>
                            <td className="p-2 text-right font-bold text-amber-800">
                              {l.remainingFineWeight}
                            </td>
                            <td className="p-2 font-sans">{l.eligibilityStatus}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )
        )}
      </div>
    </AppShell>
  );
}
