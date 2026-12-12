"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { StagingBanner } from "@/components/StagingBanner";
import {
  clearAllClientCache,
  fetchActorCached,
  getCachedActor,
} from "@/lib/client-cache";
import { smartFilterAndRank } from "@/lib/smart-search";
import { CheckCircle2, LogOut, MessageSquare, Play, Bell, X, ExternalLink, Search } from "lucide-react";

type CadTab =
  | "APPROVED_POOL"
  | "TO_START"
  | "IN_PROGRESS"
  | "CHANGES_REQUIRED"
  | "CAD_READY";

interface ApprovedOrderCard {
  requestId: string;
  requestNumber: string;
  customerName: string;
  customerCode: string;
  submittedAt: string;
  requestedDeliveryDate: string | null;
  confirmedDeliveryDate: string | null;
  customerNote: string | null;
  managerVisibleNote: string | null;
  claimStatus: "UNCLAIMED" | "CLAIMED" | "DONE";
  claimedByUserId: string | null;
  claimedByName: string | null;
  doneAt: string | null;
  doneByName: string | null;
  linkedBags: Array<{ orderId: string; bagNumber: string; sheetTitle: string }>;
  items: Array<{
    id: string;
    name: string;
    code: string;
    thumbnailUrl: string | null;
    quantity: number;
    size: string | null;
    purityLabel: string;
    targetWeight: string | null;
    textInstructions: string | null;
    voiceAttachmentId: string | null;
    referenceMediaIds: string[];
  }>;
}

interface CadJob {
  id: string;
  orderId: string;
  bagNumber: string;
  orderName: string;
  photoUrl: string | null;
  size: string | null;
  targetWeight: string | null;
  purityLabel: string;
  status: CadTab;
  cadDeadline: string | null;
  currentVersion: number;
  acknowledgedVersion: number;
  hasNewInstruction: boolean;
  completedVersion: number | null;
  completedAt: string | null;
  instructions: string;
  selectedMedia: Array<{
    id: string;
    kind: "IMAGE" | "VOICE_NOTE";
    originalName: string;
  }>;
}

function getItemPhotoUrls(it: ApprovedOrderCard["items"][number]): string[] {
  const urls: string[] = [];
  if (it.thumbnailUrl) {
    urls.push(it.thumbnailUrl);
  }
  for (const mid of it.referenceMediaIds || []) {
    const u = `/api/app-attachments/${mid}`;
    if (!urls.includes(u)) urls.push(u);
  }
  return urls;
}

export default function CadDesignerDashboardPage() {
  const router = useRouter();
  const [actor, setActor] = useState<ReturnType<typeof getCachedActor>>(null);
  const [tab, setTab] = useState<CadTab>("APPROVED_POOL");
  const [poolFilter, setPoolFilter] = useState<"ALL" | "UNCLAIMED" | "MINE" | "DONE">("ALL");
  const [jobs, setJobs] = useState<CadJob[]>([]);
  const [approvedOrders, setApprovedOrders] = useState<ApprovedOrderCard[]>([]);
  const [actingReqId, setActingReqId] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [questionById, setQuestionById] = useState<Record<string, string>>({});
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const loadJobs = useCallback(async () => {
    const resolved = await fetchActorCached(false);
    if (!resolved) {
      router.push("/login?redirect=/cad-dashboard");
      return;
    }
    if (resolved.role !== "CAD_DESIGNER") {
      router.push(
        resolved.role === "CUSTOMER" ? "/customer-app" : "/production-register"
      );
      return;
    }
    setActor(resolved);

    const res = await fetch("/api/cad", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setError(data.error || "Failed to load CAD jobs");
      setLoading(false);
      return;
    }
    setJobs(data.jobs || []);
    setApprovedOrders(data.approvedOrders || []);
    setUnreadCount(data.unreadCount || 0);
    setLoading(false);
  }, [router]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  async function runAction(
    job: CadJob,
    action: "START_WORK" | "ACKNOWLEDGE" | "ASK_MANAGER" | "MARK_CAD_READY"
  ) {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/cad", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assignmentId: job.id,
        action,
        expectedVersion: job.currentVersion,
        questionNote: questionById[job.id] || "",
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setError(data.error || "Action failed");
      return;
    }
    if (action === "ASK_MANAGER") {
      setQuestionById((prev) => ({ ...prev, [job.id]: "" }));
    }
    setMessage(
      action === "MARK_CAD_READY"
        ? `Bag #${job.bagNumber} marked CAD Ready (no file upload required). Manager notified.`
        : `Updated Bag #${job.bagNumber}.`
    );
    await loadJobs();
  }

  async function runRequestAction(
    req: ApprovedOrderCard,
    action: "CLAIM_REQUEST" | "UNCLAIM_REQUEST" | "DONE_REQUEST"
  ) {
    setActingReqId(req.requestId);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/cad", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: req.requestId, action }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Action failed");
        return;
      }
      setMessage(
        action === "DONE_REQUEST"
          ? `${req.requestNumber} marked Design Done (no upload needed). Manager notified!`
          : action === "CLAIM_REQUEST"
          ? `Picked ${req.requestNumber} (${req.customerName}).`
          : `Released ${req.requestNumber} back to available pool.`
      );
      await loadJobs();
    } finally {
      setActingReqId(null);
    }
  }

  async function handleLogout() {
    clearAllClientCache();
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (previewPhotoUrl) {
          setPreviewPhotoUrl(null);
          return;
        }
        if (document.activeElement === searchInputRef.current) {
          if (searchQuery) setSearchQuery("");
          else searchInputRef.current?.blur();
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (searchInputRef.current) {
          e.preventDefault();
          searchInputRef.current.focus();
          searchInputRef.current.select();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewPhotoUrl, searchQuery]);

  const visibleJobs = useMemo(() => {
    const byTab = jobs.filter((j) => j.status === tab);
    const q = searchQuery.trim();
    if (!q) return byTab;
    return smartFilterAndRank(byTab, q, (j) => [
      { text: j.bagNumber, weight: 1.5 },
      { text: j.orderName, weight: 1.3 },
      { text: j.purityLabel, weight: 1.0 },
      { text: j.instructions, weight: 0.85 },
    ]);
  }, [jobs, tab, searchQuery]);

  const visibleApproved = useMemo(() => {
    const byPool = approvedOrders.filter((r) => {
      if (poolFilter === "UNCLAIMED") return r.claimStatus === "UNCLAIMED";
      if (poolFilter === "MINE") return r.claimedByUserId === actor?.userId && r.claimStatus === "CLAIMED";
      if (poolFilter === "DONE") return r.claimStatus === "DONE";
      return true;
    });
    const q = searchQuery.trim();
    if (!q) return byPool;
    return smartFilterAndRank(byPool, q, (r) => [
      { text: r.linkedBags.map((b) => b.bagNumber).join(" "), weight: 1.5 },
      { text: r.requestNumber, weight: 1.4 },
      { text: r.customerName, weight: 1.35 },
      { text: r.customerCode, weight: 1.1 },
      {
        text: r.items.map((it) => `${it.name} ${it.code} ${it.purityLabel}`).join(" "),
        weight: 1.2,
      },
      { text: r.claimedByName || r.doneByName || "", weight: 1.0 },
      { text: `${r.customerNote || ""} ${r.managerVisibleNote || ""}`, weight: 0.8 },
    ]);
  }, [approvedOrders, poolFilter, actor?.userId, searchQuery]);

  if (loading || !actor) {
    return <div className="p-6 text-xs text-slate-500">Loading CAD Dashboard...</div>;
  }

  const counts = {
    APPROVED_POOL: approvedOrders.length,
    TO_START: jobs.filter((j) => j.status === "TO_START").length,
    IN_PROGRESS: jobs.filter((j) => j.status === "IN_PROGRESS").length,
    CHANGES_REQUIRED: jobs.filter((j) => j.status === "CHANGES_REQUIRED").length,
    CAD_READY: jobs.filter((j) => j.status === "CAD_READY").length,
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <StagingBanner />
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <div>
            <div className="font-bold text-sm text-slate-900">
              AM Jewellery — CAD Designer Workspace
            </div>
            <div className="text-xs text-slate-500">
              Designer: <strong>{actor.displayName}</strong>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 text-xs font-semibold text-slate-700">
              <Bell className="w-3.5 h-3.5" />
              {unreadCount} unread
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-4 py-5 space-y-4">
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-700">
            {error}
          </div>
        )}
        {message && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-800">
            {message}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg p-2 text-xs">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["APPROVED_POOL", `Approved Customer Orders (${counts.APPROVED_POOL})`],
                ["TO_START", `Assigned To Start (${counts.TO_START})`],
                ["IN_PROGRESS", `In Progress (${counts.IN_PROGRESS})`],
                ["CHANGES_REQUIRED", `Changes Required (${counts.CHANGES_REQUIRED})`],
                ["CAD_READY", `CAD Ready (${counts.CAD_READY})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3 py-1.5 rounded font-semibold cursor-pointer ${
                  tab === k
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              data-page-search="true"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bag #, REQ #, customer, design..."
              className="w-full pl-8 pr-7 py-1.5 border border-slate-300 rounded bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-600 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                title="Clear search"
                className="absolute right-1.5 top-1.5 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {tab === "APPROVED_POOL" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg p-2.5 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["ALL", `All (${approvedOrders.length})`],
                    ["UNCLAIMED", `Available (${approvedOrders.filter((r) => r.claimStatus === "UNCLAIMED").length})`],
                    ["MINE", `With Me (${approvedOrders.filter((r) => r.claimStatus === "CLAIMED" && r.claimedByUserId === actor.userId).length})`],
                    ["DONE", `Done (${approvedOrders.filter((r) => r.claimStatus === "DONE").length})`],
                  ] as const
                ).map(([fk, fl]) => (
                  <button
                    key={fk}
                    type="button"
                    onClick={() => setPoolFilter(fk)}
                    className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                      poolFilter === fk
                        ? "bg-blue-700 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {fl}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-500">
                Pick an available order → Complete CAD → Click <strong>Mark Design Done</strong> (no file upload needed).
              </span>
            </div>

            {visibleApproved.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
                No approved orders in this view.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleApproved.map((req) => {
                  const isMine = req.claimedByUserId === actor.userId;
                  const isBusy = actingReqId === req.requestId;
                  return (
                    <div
                      key={req.requestId}
                      className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs shadow-2xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-sm text-slate-900">
                              {req.requestNumber}
                            </span>
                            <span className="font-bold text-slate-800">
                              {req.customerName} ({req.customerCode})
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                            Submitted: {req.submittedAt}
                            {req.confirmedDeliveryDate
                              ? ` • Confirmed Delivery: ${req.confirmedDeliveryDate}`
                              : req.requestedDeliveryDate
                              ? ` • Requested Delivery: ${req.requestedDeliveryDate}`
                              : ""}
                          </div>
                          {req.linkedBags.length > 0 && (
                            <div className="text-[11px] text-blue-800 font-semibold mt-0.5">
                              Bag:{" "}
                              {req.linkedBags
                                .map((b) => `#${b.bagNumber} (${b.sheetTitle})`)
                                .join(", ")}
                            </div>
                          )}
                        </div>

                        {req.claimStatus === "DONE" ? (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-[11px]">
                            Done by {req.doneByName || req.claimedByName || "Designer"}
                          </span>
                        ) : req.claimStatus === "CLAIMED" ? (
                          <span
                            className={`px-2.5 py-1 rounded-full border font-bold text-[11px] ${
                              isMine
                                ? "bg-blue-100 text-blue-900 border-blue-300"
                                : "bg-amber-100 text-amber-900 border-amber-300"
                            }`}
                          >
                            {isMine ? "With You" : `With ${req.claimedByName}`}
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[11px]">
                            Available
                          </span>
                        )}
                      </div>

                      {req.customerNote && (
                        <div className="p-2 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-950">
                          <strong>Customer Note:</strong> {req.customerNote}
                        </div>
                      )}
                      {req.managerVisibleNote && (
                        <div className="p-2 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-800">
                          <strong>Manager Note:</strong> {req.managerVisibleNote}
                        </div>
                      )}

                      <div className="space-y-2">
                        {req.items.map((it) => {
                          const photoUrls = getItemPhotoUrls(it);
                          return (
                            <div
                              key={it.id}
                              className="p-2.5 border border-slate-200 rounded-md bg-slate-50/70 space-y-2"
                            >
                              <div className="flex gap-3 items-start">
                                {photoUrls.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewPhotoUrl(photoUrls[0])}
                                    className="w-16 h-16 rounded border border-slate-200 overflow-hidden shrink-0 bg-white cursor-pointer relative group"
                                    title="Click to view full size"
                                  >
                                    <img
                                      src={photoUrls[0]}
                                      alt={it.name}
                                      className="w-full h-full object-cover"
                                    />
                                    {photoUrls.length > 1 && (
                                      <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 bg-slate-900/80 text-white text-[9px] font-bold rounded">
                                        {photoUrls.length}
                                      </span>
                                    )}
                                  </button>
                                ) : (
                                  <div className="w-16 h-16 rounded border border-dashed border-slate-300 bg-white flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                                    No Photo
                                  </div>
                                )}
                                <div className="flex-1 min-w-0 space-y-1">
                                  <div className="font-bold text-slate-900">
                                    {it.name} <span className="font-mono text-slate-500">× {it.quantity}</span>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                                    <span className="px-1.5 py-0.5 bg-amber-50 border border-amber-200 rounded font-medium">
                                      {it.purityLabel}
                                    </span>
                                    {it.targetWeight && (
                                      <span className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono">
                                        {it.targetWeight}g
                                      </span>
                                    )}
                                    {it.size && (
                                      <span className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono">
                                        Size: {it.size}
                                      </span>
                                    )}
                                  </div>
                                  {it.textInstructions && (
                                    <div className="text-[11px] text-slate-700">
                                      {it.textInstructions}
                                    </div>
                                  )}
                                  {it.voiceAttachmentId && (
                                    <audio
                                      controls
                                      src={`/api/app-attachments/${it.voiceAttachmentId}`}
                                      className="h-7 max-w-full mt-1"
                                    />
                                  )}
                                </div>
                              </div>

                              {photoUrls.length > 1 && (
                                <div className="pt-1.5 border-t border-slate-200/80 space-y-1">
                                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                                    All Uploaded Reference Photos ({photoUrls.length}) — click to zoom
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    {photoUrls.map((pUrl, pIdx) => (
                                      <button
                                        key={`${it.id}_p_${pIdx}`}
                                        type="button"
                                        onClick={() => setPreviewPhotoUrl(pUrl)}
                                        className="relative w-16 h-16 rounded border border-slate-300 bg-white overflow-hidden hover:ring-2 hover:ring-blue-500 cursor-pointer"
                                        title={`Photo ${pIdx + 1} — click to enlarge`}
                                      >
                                        <img
                                          src={pUrl}
                                          alt={`${it.name} photo ${pIdx + 1}`}
                                          className="w-full h-full object-cover"
                                        />
                                        <span className="absolute top-0.5 left-0.5 px-1 bg-slate-900/75 text-white text-[9px] font-bold rounded">
                                          #{pIdx + 1}
                                        </span>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        {req.claimStatus === "UNCLAIMED" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void runRequestAction(req, "CLAIM_REQUEST")}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <Play className="w-3.5 h-3.5" />
                            {isBusy ? "Picking..." : "Pick / Claim This Order"}
                          </button>
                        )}
                        {req.claimStatus === "CLAIMED" && isMine && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void runRequestAction(req, "DONE_REQUEST")}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {isBusy ? "Saving..." : "Mark Design Done"}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void runRequestAction(req, "UNCLAIM_REQUEST")}
                              className="px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded font-medium cursor-pointer"
                            >
                              Release
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : visibleJobs.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
            No CAD tasks in {tab.replace(/_/g, " ")}.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleJobs.map((job) => (
              <div
                key={job.id}
                className="bg-white border border-slate-200 rounded-lg p-4 space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-sm text-slate-900">
                        Bag #{job.bagNumber}
                      </span>
                      {job.hasNewInstruction && (
                        <span className="px-2 py-0.5 bg-amber-100 text-amber-900 rounded font-bold text-[10px]">
                          New Instruction v{job.currentVersion}
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-slate-800 mt-0.5">
                      {job.orderName}
                    </div>
                  </div>
                  <div className="text-right font-mono text-slate-600">
                    <div>CAD Deadline</div>
                    <strong className="text-slate-900">
                      {job.cadDeadline || "—"}
                    </strong>
                  </div>
                </div>

                {job.photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewPhotoUrl(job.photoUrl)}
                    className="w-full block cursor-pointer"
                    title="Click to enlarge photo"
                  >
                    <img
                      src={job.photoUrl}
                      alt={job.orderName}
                      className="w-full h-40 object-contain bg-slate-50 rounded border border-slate-200 hover:border-blue-400"
                    />
                  </button>
                )}

                <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2 rounded border border-slate-200">
                  <div>
                    Purity: <strong>{job.purityLabel}</strong>
                  </div>
                  <div>
                    Size: <strong>{job.size || "—"}</strong>
                  </div>
                  <div>
                    Target: <strong>{job.targetWeight || "—"}g</strong>
                  </div>
                </div>

                <div className="p-2.5 bg-blue-50/50 border border-blue-200 rounded space-y-1">
                  <div className="font-bold text-blue-950">
                    Manager Instructions (v{job.currentVersion}):
                  </div>
                  <div className="text-slate-800 whitespace-pre-wrap">
                    {job.instructions || "No additional text instructions."}
                  </div>
                </div>

                {job.selectedMedia.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-slate-700">
                      Shared References:
                    </div>
                    {job.selectedMedia.map((m) =>
                      m.kind === "VOICE_NOTE" ? (
                        <audio
                          key={m.id}
                          controls
                          src={`/api/app-attachments/${m.id}`}
                          className="w-full h-8"
                        />
                      ) : (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPreviewPhotoUrl(`/api/app-attachments/${m.id}`)}
                          className="inline-block rounded border border-slate-200 bg-white overflow-hidden hover:ring-2 hover:ring-blue-500 cursor-pointer"
                          title="Click to enlarge photo"
                        >
                          <img
                            src={`/api/app-attachments/${m.id}`}
                            alt={m.originalName}
                            className="h-24 object-contain"
                          />
                        </button>
                      )
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {job.status === "TO_START" && (
                    <button
                      type="button"
                      onClick={() => void runAction(job, "START_WORK")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-700 text-white rounded font-semibold cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Start Work
                    </button>
                  )}
                  {job.hasNewInstruction && (
                    <button
                      type="button"
                      onClick={() => void runAction(job, "ACKNOWLEDGE")}
                      className="px-3 py-1.5 bg-amber-600 text-white rounded font-semibold cursor-pointer"
                    >
                      Acknowledge v{job.currentVersion}
                    </button>
                  )}
                  {job.status !== "CAD_READY" && (
                    <button
                      type="button"
                      onClick={() => void runAction(job, "MARK_CAD_READY")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark CAD Ready
                    </button>
                  )}
                </div>

                <div className="flex gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    value={questionById[job.id] || ""}
                    onChange={(e) =>
                      setQuestionById((prev) => ({
                        ...prev,
                        [job.id]: e.target.value,
                      }))
                    }
                    placeholder="Ask manager a question..."
                    className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => void runAction(job, "ASK_MANAGER")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded font-semibold cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Ask Manager
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {previewPhotoUrl && (
        <div
          onClick={() => setPreviewPhotoUrl(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-lg max-w-3xl w-full p-3 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2 text-xs">
              <span className="font-bold text-slate-900">Reference Design Photo</span>
              <div className="flex items-center gap-2">
                <a
                  href={previewPhotoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Full Image
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewPhotoUrl(null)}
                  className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <img
              src={previewPhotoUrl}
              alt="Design reference full preview"
              className="w-full max-h-[75vh] object-contain rounded bg-slate-50"
            />
          </div>
        </div>
      )}
    </div>
  );
}
