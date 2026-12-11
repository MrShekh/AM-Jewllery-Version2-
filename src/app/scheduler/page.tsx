"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppShell, AppShellUser } from "@/components/AppShell";
import { fetchActorCached, getCachedActor } from "@/lib/client-cache";
import { smartFilterAndRank } from "@/lib/smart-search";
import {
  AlertTriangle,
  Calendar,
  Columns3,
  Clock,
  Flame,
  CheckCircle2,
  Search,
  RefreshCw,
  ExternalLink,
  Printer,
} from "lucide-react";

type Priority = "URGENT" | "HIGH" | "NORMAL" | "LOW";
type ViewMode = "KANBAN" | "DATE_LIST";
type AlertFilter =
  | "ALL"
  | "OVERDUE"
  | "DUE_2_DAYS"
  | "DUE_3_DAYS"
  | "DUE_7_DAYS"
  | "NO_DUE_DATE";

interface SchedulerOrder {
  id: string;
  bagNumber: string;
  orderName: string;
  photoUrl: string | null;
  customerId: string;
  customerName: string;
  customerCode: string;
  purityLabel: string;
  targetWeight: string | null;
  targetWeightText: string | null;
  size: string | null;
  orderDate: string;
  dueDate: string | null;
  daysRemaining: number | null;
  status: string;
  deliveryStatus: string;
  billingStatus: string;
  priority: Priority;
  schedulerNote: string | null;
  bucket:
    | "OVERDUE"
    | "DUE_TODAY_TOMORROW"
    | "DUE_SOON_2_3_DAYS"
    | "UPCOMING"
    | "READY"
    | "NO_DUE_DATE"
    | "DELIVERED";
  activeStageCode: string;
  activeStageLabel: string;
  activeKarigarId: string | null;
  activeKarigarName: string | null;
}

interface SchedulerResponse {
  ok: boolean;
  todayDate: string;
  alerts: {
    overdueCount: number;
    dueIn2DaysNotReadyCount: number;
    dueIn3DaysNotReadyCount: number;
    urgentCount: number;
    readyCount: number;
    noDueDateCount: number;
  };
  orders: SchedulerOrder[];
  filterOptions: {
    customers: Array<{ id: string; name: string }>;
    karigars: Array<{ id: string; name: string }>;
    stages: Array<{ code: string; label: string }>;
  };
}

const PRIORITY_STYLES: Record<
  Priority,
  { badge: string; border: string; label: string }
> = {
  URGENT: {
    badge: "bg-red-600 text-white border-red-700",
    border: "border-l-4 border-l-red-600",
    label: "URGENT",
  },
  HIGH: {
    badge: "bg-orange-100 text-orange-800 border-orange-300",
    border: "border-l-4 border-l-orange-500",
    label: "HIGH",
  },
  NORMAL: {
    badge: "bg-slate-100 text-slate-700 border-slate-300",
    border: "border-l-4 border-l-slate-300",
    label: "NORMAL",
  },
  LOW: {
    badge: "bg-gray-100 text-gray-500 border-gray-200",
    border: "border-l-4 border-l-gray-200",
    label: "LOW",
  },
};

function formatDaysPill(order: SchedulerOrder): {
  text: string;
  className: string;
} {
  if (order.deliveryStatus === "DELIVERED") {
    return {
      text: "Delivered",
      className: "bg-slate-100 text-slate-700 border-slate-200",
    };
  }
  if (order.status === "COMPLETED") {
    return {
      text: "Ready to Deliver",
      className: "bg-emerald-100 text-emerald-800 border-emerald-300",
    };
  }
  if (order.daysRemaining === null) {
    return {
      text: "No Due Date",
      className: "bg-slate-100 text-slate-600 border-slate-200",
    };
  }
  if (order.daysRemaining < 0) {
    return {
      text: `Overdue ${Math.abs(order.daysRemaining)}d`,
      className: "bg-red-100 text-red-800 border-red-300 font-bold",
    };
  }
  if (order.daysRemaining === 0) {
    return {
      text: "Due Today",
      className: "bg-red-100 text-red-800 border-red-300 font-bold",
    };
  }
  if (order.daysRemaining === 1) {
    return {
      text: "Due Tomorrow",
      className: "bg-orange-100 text-orange-800 border-orange-300 font-bold",
    };
  }
  if (order.daysRemaining <= 3) {
    return {
      text: `${order.daysRemaining} days left`,
      className: "bg-amber-100 text-amber-800 border-amber-300 font-semibold",
    };
  }
  return {
    text: `${order.daysRemaining} days left`,
    className: "bg-blue-50 text-blue-700 border-blue-200",
  };
}

export default function SchedulerPage() {
  const [actor, setActor] = useState<AppShellUser | null>(
    () => getCachedActor() as AppShellUser | null
  );
  const [data, setData] = useState<SchedulerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);

  // View & Filters
  const [viewMode, setViewMode] = useState<ViewMode>("KANBAN");
  const [search, setSearch] = useState("");
  const [alertFilter, setAlertFilter] = useState<AlertFilter>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<"ALL" | Priority>("ALL");
  const [stageFilter, setStageFilter] = useState<string>("ALL");
  const [customerFilter, setCustomerFilter] = useState<string>("ALL");
  const [karigarFilter, setKarigarFilter] = useState<string>("ALL");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [showNoDueDate, setShowNoDueDate] = useState<boolean>(true);
  const [includeDelivered, setIncludeDelivered] = useState<boolean>(false);

  const loadData = useCallback(async (showDelivered: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/scheduler?includeDelivered=${showDelivered ? "true" : "false"}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as SchedulerResponse & { error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || "Failed to load scheduler");
      } else {
        setData(json);
      }
    } catch {
      setError("Network error while loading scheduler");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchActorCached().then((a) => {
      if (a) setActor(a as AppShellUser);
    });
  }, []);

  useEffect(() => {
    loadData(includeDelivered);
  }, [includeDelivered, loadData]);

  async function updateSchedule(
    orderId: string,
    patch: { priority?: Priority; dueDate?: string | null }
  ) {
    setSavingOrderId(orderId);
    setError(null);
    try {
      const res = await fetch("/api/scheduler", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, ...patch }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || "Failed to update order schedule");
      } else {
        await loadData(includeDelivered);
      }
    } catch {
      setError("Failed to update order schedule");
    } finally {
      setSavingOrderId(null);
    }
  }

  function escapeHtml(text: string): string {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDisplayDate(ymd: string | null): string {
    if (!ymd) return "—";
    const parts = ymd.split("-");
    if (parts.length !== 3) return ymd;
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }

  function handlePrintFilteredList() {
    if (typeof window === "undefined" || filteredOrders.length === 0) return;

    const filterParts: string[] = [];
    if (alertFilter !== "ALL") {
      const alertLabels: Record<AlertFilter, string> = {
        ALL: "All Active",
        OVERDUE: "Overdue Only",
        DUE_2_DAYS: "Due in <= 2 Days",
        DUE_3_DAYS: "Due in <= 3 Days",
        DUE_7_DAYS: "Due Within 7 Days",
        NO_DUE_DATE: "No Delivery Date",
      };
      filterParts.push(`Deadline: ${alertLabels[alertFilter]}`);
    }
    if (priorityFilter !== "ALL") {
      filterParts.push(`Priority: ${priorityFilter}`);
    }
    if (stageFilter !== "ALL") {
      const st = data?.filterOptions.stages.find((s) => s.code === stageFilter);
      filterParts.push(`Stage: ${st?.label || stageFilter}`);
    }
    if (customerFilter !== "ALL") {
      const cust = data?.filterOptions.customers.find(
        (c) => c.id === customerFilter
      );
      filterParts.push(`Customer: ${cust?.name || customerFilter}`);
    }
    if (karigarFilter !== "ALL") {
      const kar = data?.filterOptions.karigars.find(
        (k) => k.id === karigarFilter
      );
      filterParts.push(`Karigar: ${kar?.name || karigarFilter}`);
    }
    if (dateFrom || dateTo) {
      filterParts.push(
        `Due Range: ${dateFrom ? formatDisplayDate(dateFrom) : "Any"} to ${
          dateTo ? formatDisplayDate(dateTo) : "Any"
        }`
      );
    }
    if (search.trim()) {
      filterParts.push(`Search: "${search.trim()}"`);
    }
    if (includeDelivered) {
      filterParts.push("Including Delivered");
    }
    if (!showNoDueDate) {
      filterParts.push("With Delivery Date Only");
    }

    const filterSummary =
      filterParts.length > 0 ? filterParts.join("  |  ") : "All Active Scheduled Orders";
    const printedAt = new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const origin = window.location.origin;

    const rowsHtml = filteredOrders
      .map((o, idx) => {
        const weightDisplay =
          (o.targetWeightText && o.targetWeightText.trim()) ||
          (o.targetWeight ? `${o.targetWeight} g` : "—");
        const sizeDisplay = (o.size && o.size.trim()) || "—";
        const createdDisplay = formatDisplayDate(o.orderDate);
        const deliveryDisplay = formatDisplayDate(o.dueDate);
        const rawPhoto = o.photoUrl ? o.photoUrl.trim() : "";
        const resolvedPhoto = rawPhoto
          ? rawPhoto.startsWith("http") || rawPhoto.startsWith("data:")
            ? rawPhoto
            : `${origin}${rawPhoto.startsWith("/") ? "" : "/"}${rawPhoto}`
          : "";
        const duePill = formatDaysPill(o);
        const isUrgent = o.priority === "URGENT";
        const isOverdue = o.bucket === "OVERDUE";

        return `
          <tr>
            <td class="col-sr">${idx + 1}</td>
            <td class="col-bag"><strong>#${escapeHtml(o.bagNumber)}</strong></td>
            <td class="col-photo">
              ${
                resolvedPhoto
                  ? `<img src="${escapeHtml(resolvedPhoto)}" alt="Bag ${escapeHtml(
                      o.bagNumber
                    )}" />`
                  : `<span class="no-photo">—</span>`
              }
            </td>
            <td>
              <div class="cust-name">${escapeHtml(o.customerName)}</div>
              <div class="sub-code">${escapeHtml(o.customerCode)}</div>
            </td>
            <td>
              <div class="order-name">${escapeHtml(o.orderName)}</div>
              <div class="badges">
                ${
                  isUrgent
                    ? `<span class="tag tag-urgent">URGENT</span>`
                    : o.priority === "HIGH"
                    ? `<span class="tag tag-high">HIGH</span>`
                    : ""
                }
                ${
                  o.activeStageLabel
                    ? `<span class="tag tag-stage">${escapeHtml(
                        o.activeStageLabel
                      )}</span>`
                    : ""
                }
              </div>
            </td>
            <td class="col-karat">${escapeHtml(o.purityLabel)}</td>
            <td class="col-weight">${escapeHtml(weightDisplay)}</td>
            <td class="col-size">${escapeHtml(sizeDisplay)}</td>
            <td class="col-date">${escapeHtml(createdDisplay)}</td>
            <td class="col-date">
              <div class="${isOverdue ? "overdue-date" : ""}">${escapeHtml(
          deliveryDisplay
        )}</div>
              <div class="sub-due">${escapeHtml(duePill.text)}</div>
            </td>
          </tr>
        `;
      })
      .join("");

    const printHtml = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>AM Jewellery - Order Schedule (${filteredOrders.length})</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 8px;
      margin-bottom: 10px;
    }
    .title {
      font-size: 18px;
      font-weight: 800;
      margin: 0;
    }
    .filters {
      font-size: 11px;
      color: #334155;
      margin-top: 3px;
    }
    .meta {
      text-align: right;
      font-size: 11px;
      color: #334155;
      line-height: 1.4;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
    }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
      text-align: left;
      padding: 6px 6px;
      border: 1px solid #cbd5e1;
      font-size: 10.5px;
      text-transform: uppercase;
    }
    td {
      padding: 5px 6px;
      border: 1px solid #cbd5e1;
      vertical-align: middle;
    }
    .col-sr { width: 34px; text-align: center; font-weight: 700; }
    .col-bag { width: 70px; font-family: Consolas, monospace; font-size: 12px; }
    .col-photo { width: 62px; text-align: center; padding: 3px; }
    .col-photo img {
      width: 52px;
      height: 52px;
      object-fit: cover;
      border-radius: 4px;
      border: 1px solid #cbd5e1;
      display: block;
      margin: 0 auto;
    }
    .no-photo { color: #94a3b8; font-size: 12px; }
    .cust-name { font-weight: 700; color: #0f172a; }
    .sub-code { font-size: 9.5px; color: #64748b; font-family: Consolas, monospace; }
    .order-name { font-weight: 600; color: #0f172a; }
    .badges { margin-top: 2px; display: flex; flex-wrap: wrap; gap: 3px; }
    .tag {
      display: inline-block;
      padding: 1px 5px;
      border-radius: 3px;
      font-size: 9px;
      font-weight: 700;
    }
    .tag-urgent { background: #dc2626; color: #ffffff; }
    .tag-high { background: #ffedd5; color: #9a3412; border: 1px solid #fdba74; }
    .tag-stage { background: #f1f5f9; color: #334155; border: 1px solid #cbd5e1; }
    .col-karat { width: 76px; font-weight: 600; }
    .col-weight { width: 72px; font-family: Consolas, monospace; }
    .col-size { width: 58px; font-family: Consolas, monospace; }
    .col-date { width: 88px; font-family: Consolas, monospace; white-space: nowrap; }
    .overdue-date { color: #b91c1c; font-weight: 800; }
    .sub-due { font-size: 9.5px; color: #475569; font-family: Arial, sans-serif; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">AM Jewellery — Order Schedule Sheet</h1>
      <div class="filters"><strong>Filter:</strong> ${escapeHtml(filterSummary)}</div>
    </div>
    <div class="meta">
      <div><strong>Total Orders:</strong> ${filteredOrders.length}</div>
      <div><strong>Printed:</strong> ${escapeHtml(printedAt)}</div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th class="col-sr">Sr.</th>
        <th>Bag #</th>
        <th class="col-photo">Photo</th>
        <th>Customer Name</th>
        <th>Order Name</th>
        <th>Karat</th>
        <th>Weight</th>
        <th>Size</th>
        <th>Created Date</th>
        <th>Delivery Date</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;

    const existingFrame = document.getElementById("scheduler-print-iframe");
    if (existingFrame) existingFrame.remove();

    const iframe = document.createElement("iframe");
    iframe.id = "scheduler-print-iframe";
    iframe.style.position = "fixed";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
    const frameWin = iframe.contentWindow;
    if (!frameDoc || !frameWin) {
      iframe.remove();
      setError("Could not initialize print view in this browser.");
      return;
    }

    frameDoc.open();
    frameDoc.write(printHtml);
    frameDoc.close();

    const cleanup = () => {
      if (iframe.parentNode) iframe.remove();
    };
    frameWin.addEventListener("afterprint", cleanup, { once: true });

    const triggerPrint = async () => {
      const imgs = Array.from(frameDoc.images || []);
      await Promise.race([
        Promise.all(
          imgs.map(
            (img) =>
              img.complete
                ? Promise.resolve()
                : new Promise<void>((res) => {
                    img.onload = () => res();
                    img.onerror = () => res();
                  })
          )
        ),
        new Promise<void>((res) => setTimeout(res, 2500)),
      ]);
      frameWin.focus();
      frameWin.print();
      setTimeout(cleanup, 60000);
    };
    void triggerPrint();
  }

  const filteredOrders = useMemo(() => {
    if (!data) return [];
    const preFiltered = data.orders.filter((o) => {
      if (!showNoDueDate && o.bucket === "NO_DUE_DATE") return false;
      if (priorityFilter !== "ALL" && o.priority !== priorityFilter) {
        return false;
      }
      if (stageFilter !== "ALL" && o.activeStageCode !== stageFilter) {
        return false;
      }
      if (customerFilter !== "ALL" && o.customerId !== customerFilter) {
        return false;
      }
      if (karigarFilter !== "ALL" && o.activeKarigarId !== karigarFilter) {
        return false;
      }
      if (dateFrom && (!o.dueDate || o.dueDate < dateFrom)) return false;
      if (dateTo && (!o.dueDate || o.dueDate > dateTo)) return false;

      if (alertFilter === "OVERDUE") {
        if (!(o.status !== "COMPLETED" && o.daysRemaining !== null && o.daysRemaining < 0))
          return false;
      } else if (alertFilter === "DUE_2_DAYS") {
        if (
          !(
            o.status !== "COMPLETED" &&
            o.daysRemaining !== null &&
            o.daysRemaining >= 0 &&
            o.daysRemaining <= 2
          )
        )
          return false;
      } else if (alertFilter === "DUE_3_DAYS") {
        if (
          !(
            o.status !== "COMPLETED" &&
            o.daysRemaining !== null &&
            o.daysRemaining >= 0 &&
            o.daysRemaining <= 3
          )
        )
          return false;
      } else if (alertFilter === "DUE_7_DAYS") {
        if (
          !(
            o.status !== "COMPLETED" &&
            o.daysRemaining !== null &&
            o.daysRemaining >= 0 &&
            o.daysRemaining <= 7
          )
        )
          return false;
      } else if (alertFilter === "NO_DUE_DATE") {
        if (o.dueDate !== null) return false;
      }

      return true;
    });
    const q = search.trim();
    if (!q) return preFiltered;
    return smartFilterAndRank(preFiltered, q, (o) => [
      { text: o.bagNumber, weight: 1.5 },
      { text: o.customerName, weight: 1.3 },
      { text: o.customerCode, weight: 1.1 },
      { text: o.orderName, weight: 1.2 },
    ]);
  }, [
    data,
    search,
    alertFilter,
    priorityFilter,
    stageFilter,
    customerFilter,
    karigarFilter,
    dateFrom,
    dateTo,
    showNoDueDate,
  ]);

  const kanbanColumns = useMemo(() => {
    const cols: Array<{
      key: SchedulerOrder["bucket"];
      title: string;
      headerClass: string;
      items: SchedulerOrder[];
    }> = [
      {
        key: "OVERDUE",
        title: "Overdue (Not Ready)",
        headerClass: "bg-red-50 text-red-900 border-red-200",
        items: [],
      },
      {
        key: "DUE_TODAY_TOMORROW",
        title: "Due Today / Tomorrow",
        headerClass: "bg-orange-50 text-orange-900 border-orange-200",
        items: [],
      },
      {
        key: "DUE_SOON_2_3_DAYS",
        title: "Due in 2–3 Days (Not Ready)",
        headerClass: "bg-amber-50 text-amber-900 border-amber-200",
        items: [],
      },
      {
        key: "UPCOMING",
        title: "Upcoming (4+ Days)",
        headerClass: "bg-blue-50 text-blue-900 border-blue-200",
        items: [],
      },
      {
        key: "READY",
        title: "Ready for Delivery",
        headerClass: "bg-emerald-50 text-emerald-900 border-emerald-200",
        items: [],
      },
    ];
    if (showNoDueDate) {
      cols.push({
        key: "NO_DUE_DATE",
        title: "No Delivery Date Set",
        headerClass: "bg-slate-100 text-slate-800 border-slate-200",
        items: [],
      });
    }
    if (includeDelivered) {
      cols.push({
        key: "DELIVERED",
        title: "Delivered",
        headerClass: "bg-gray-100 text-gray-700 border-gray-200",
        items: [],
      });
    }
    const map = new Map(cols.map((c) => [c.key, c]));
    for (const o of filteredOrders) {
      map.get(o.bucket)?.items.push(o);
    }
    return cols;
  }, [filteredOrders, showNoDueDate, includeDelivered]);

  const dateGroups = useMemo(() => {
    const groups = new Map<string, SchedulerOrder[]>();
    for (const o of filteredOrders) {
      const key = o.dueDate || "NO_DUE_DATE";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(o);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => {
      if (a === "NO_DUE_DATE") return 1;
      if (b === "NO_DUE_DATE") return -1;
      return a.localeCompare(b);
    });
  }, [filteredOrders]);

  function clearFilters() {
    setSearch("");
    setAlertFilter("ALL");
    setPriorityFilter("ALL");
    setStageFilter("ALL");
    setCustomerFilter("ALL");
    setKarigarFilter("ALL");
    setDateFrom("");
    setDateTo("");
    setShowNoDueDate(true);
    setIncludeDelivered(false);
  }

  function renderOrderCard(o: SchedulerOrder) {
    const pStyle = PRIORITY_STYLES[o.priority];
    const daysPill = formatDaysPill(o);
    const isSaving = savingOrderId === o.id;

    return (
      <div
        key={o.id}
        className={`bg-white border border-slate-200 rounded-lg p-3 shadow-xs space-y-2 ${pStyle.border}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Link
                href={`/orders/${o.id}`}
                className="font-mono font-bold text-sm text-slate-900 hover:text-blue-600 inline-flex items-center gap-1"
              >
                #{o.bagNumber}
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </Link>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${pStyle.badge}`}
              >
                {pStyle.label}
              </span>
            </div>
            <p className="text-xs font-semibold text-slate-800 truncate mt-0.5">
              {o.orderName}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {o.customerName}
              {o.targetWeight ? ` • ${o.targetWeight}g` : ""} • {o.purityLabel}
            </p>
          </div>

          <span
            className={`shrink-0 text-[10px] px-2 py-0.5 rounded-full border ${daysPill.className}`}
          >
            {daysPill.text}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] bg-slate-50 rounded px-2 py-1 border border-slate-100">
          <span className="text-slate-700 font-medium">
            Stage: <span className="font-semibold">{o.activeStageLabel}</span>
          </span>
          {o.activeKarigarName && (
            <span className="text-slate-600">
              Karigar: <span className="font-semibold">{o.activeKarigarName}</span>
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[11px]">
          <div className="flex items-center gap-1">
            <span className="text-slate-500">Due:</span>
            <input
              type="date"
              value={o.dueDate || ""}
              disabled={isSaving}
              onChange={(e) =>
                updateSchedule(o.id, {
                  dueDate: e.target.value ? e.target.value : null,
                })
              }
              className="border border-slate-200 rounded px-1.5 py-0.5 text-[11px] font-mono bg-white"
            />
          </div>

          <select
            value={o.priority}
            disabled={isSaving}
            onChange={(e) =>
              updateSchedule(o.id, { priority: e.target.value as Priority })
            }
            aria-label="Order Priority"
            className="border border-slate-200 rounded px-1.5 py-0.5 text-[11px] font-semibold bg-white cursor-pointer"
          >
            <option value="URGENT">Urgent</option>
            <option value="HIGH">High</option>
            <option value="NORMAL">Normal</option>
            <option value="LOW">Low</option>
          </select>
        </div>

        <div className="text-[10px] text-slate-400 flex justify-between">
          <span>Created: {o.orderDate}</span>
          {isSaving && <span className="text-blue-600 font-medium">Saving...</span>}
        </div>
      </div>
    );
  }

  if (!actor) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Loading...
      </div>
    );
  }

  return (
    <AppShell actor={actor}>
      <div className="space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Delivery &amp; Task Scheduler
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Track bag delivery dates, priorities, and upcoming deadlines. Order
              tracking only — does not affect gold stock or customer ledger.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("KANBAN")}
                className={`px-3 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "KANBAN"
                    ? "bg-slate-900 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" />
                Kanban Board
              </button>
              <button
                type="button"
                onClick={() => setViewMode("DATE_LIST")}
                className={`px-3 py-1.5 rounded text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "DATE_LIST"
                    ? "bg-slate-900 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                Date-Wise List
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrintFilteredList}
              disabled={filteredOrders.length === 0}
              className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              title="Print current filtered order schedule sheet"
            >
              <Printer className="w-3.5 h-3.5" />
              Print List ({filteredOrders.length})
            </button>

            <button
              type="button"
              onClick={() => loadData(includeDelivered)}
              className="px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-md text-sm">
            {error}
          </div>
        )}

        {/* Alert Cards */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <button
              type="button"
              onClick={() =>
                setAlertFilter(alertFilter === "OVERDUE" ? "ALL" : "OVERDUE")
              }
              className={`text-left p-3 rounded-lg border cursor-pointer transition ${
                alertFilter === "OVERDUE"
                  ? "bg-red-100 border-red-500 ring-2 ring-red-300"
                  : "bg-red-50 border-red-200 hover:bg-red-100"
              }`}
            >
              <div className="flex items-center justify-between text-red-800">
                <span className="text-[11px] font-bold uppercase">Overdue</span>
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="text-xl font-extrabold text-red-900 mt-1">
                {data.alerts.overdueCount}
              </div>
              <div className="text-[10px] text-red-700">Past due &amp; not ready</div>
            </button>

            <button
              type="button"
              onClick={() =>
                setAlertFilter(alertFilter === "DUE_2_DAYS" ? "ALL" : "DUE_2_DAYS")
              }
              className={`text-left p-3 rounded-lg border cursor-pointer transition ${
                alertFilter === "DUE_2_DAYS"
                  ? "bg-orange-100 border-orange-500 ring-2 ring-orange-300"
                  : "bg-orange-50 border-orange-200 hover:bg-orange-100"
              }`}
            >
              <div className="flex items-center justify-between text-orange-800">
                <span className="text-[11px] font-bold uppercase">≤ 2 Days Left</span>
                <Clock className="w-4 h-4" />
              </div>
              <div className="text-xl font-extrabold text-orange-900 mt-1">
                {data.alerts.dueIn2DaysNotReadyCount}
              </div>
              <div className="text-[10px] text-orange-700">Still not ready</div>
            </button>

            <button
              type="button"
              onClick={() =>
                setAlertFilter(alertFilter === "DUE_3_DAYS" ? "ALL" : "DUE_3_DAYS")
              }
              className={`text-left p-3 rounded-lg border cursor-pointer transition ${
                alertFilter === "DUE_3_DAYS"
                  ? "bg-amber-100 border-amber-500 ring-2 ring-amber-300"
                  : "bg-amber-50 border-amber-200 hover:bg-amber-100"
              }`}
            >
              <div className="flex items-center justify-between text-amber-800">
                <span className="text-[11px] font-bold uppercase">≤ 3 Days Left</span>
                <Clock className="w-4 h-4" />
              </div>
              <div className="text-xl font-extrabold text-amber-900 mt-1">
                {data.alerts.dueIn3DaysNotReadyCount}
              </div>
              <div className="text-[10px] text-amber-700">Action needed soon</div>
            </button>

            <button
              type="button"
              onClick={() =>
                setPriorityFilter(priorityFilter === "URGENT" ? "ALL" : "URGENT")
              }
              className={`text-left p-3 rounded-lg border cursor-pointer transition ${
                priorityFilter === "URGENT"
                  ? "bg-rose-100 border-rose-500 ring-2 ring-rose-300"
                  : "bg-rose-50 border-rose-200 hover:bg-rose-100"
              }`}
            >
              <div className="flex items-center justify-between text-rose-800">
                <span className="text-[11px] font-bold uppercase">Urgent</span>
                <Flame className="w-4 h-4" />
              </div>
              <div className="text-xl font-extrabold text-rose-900 mt-1">
                {data.alerts.urgentCount}
              </div>
              <div className="text-[10px] text-rose-700">High priority bags</div>
            </button>

            <button
              type="button"
              onClick={() => setStageFilter(stageFilter === "COMPLETED" ? "ALL" : "COMPLETED")}
              className={`text-left p-3 rounded-lg border cursor-pointer transition ${
                stageFilter === "COMPLETED"
                  ? "bg-emerald-100 border-emerald-500 ring-2 ring-emerald-300"
                  : "bg-emerald-50 border-emerald-200 hover:bg-emerald-100"
              }`}
            >
              <div className="flex items-center justify-between text-emerald-800">
                <span className="text-[11px] font-bold uppercase">Ready</span>
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="text-xl font-extrabold text-emerald-900 mt-1">
                {data.alerts.readyCount}
              </div>
              <div className="text-[10px] text-emerald-700">Waiting for delivery</div>
            </button>

            <button
              type="button"
              onClick={() =>
                setAlertFilter(alertFilter === "NO_DUE_DATE" ? "ALL" : "NO_DUE_DATE")
              }
              className={`text-left p-3 rounded-lg border cursor-pointer transition ${
                alertFilter === "NO_DUE_DATE"
                  ? "bg-slate-200 border-slate-500 ring-2 ring-slate-300"
                  : "bg-white border-slate-200 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between text-slate-700">
                <span className="text-[11px] font-bold uppercase">No Date</span>
                <Calendar className="w-4 h-4" />
              </div>
              <div className="text-xl font-extrabold text-slate-900 mt-1">
                {data.alerts.noDueDateCount}
              </div>
              <div className="text-[10px] text-slate-500">Delivery date unset</div>
            </button>
          </div>
        )}

        {/* Filter Bar */}
        <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                data-page-search="true"
                placeholder="Search Bag #, Customer, Item..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-md text-xs"
              />
            </div>

            <select
              value={alertFilter}
              onChange={(e) => setAlertFilter(e.target.value as AlertFilter)}
              className="border border-slate-300 rounded-md px-2 py-1.5 text-xs bg-white"
            >
              <option value="ALL">Deadline: All Active</option>
              <option value="OVERDUE">Overdue Only</option>
              <option value="DUE_2_DAYS">Due in ≤ 2 Days (Not Ready)</option>
              <option value="DUE_3_DAYS">Due in ≤ 3 Days (Not Ready)</option>
              <option value="DUE_7_DAYS">Due Within 7 Days</option>
              <option value="NO_DUE_DATE">No Delivery Date</option>
            </select>

            <select
              value={priorityFilter}
              onChange={(e) =>
                setPriorityFilter(e.target.value as "ALL" | Priority)
              }
              className="border border-slate-300 rounded-md px-2 py-1.5 text-xs bg-white"
            >
              <option value="ALL">Priority: All</option>
              <option value="URGENT">Urgent Only</option>
              <option value="HIGH">High</option>
              <option value="NORMAL">Normal</option>
              <option value="LOW">Low</option>
            </select>

            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              className="border border-slate-300 rounded-md px-2 py-1.5 text-xs bg-white"
            >
              <option value="ALL">Stage: All</option>
              {data?.filterOptions.stages.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.label}
                </option>
              ))}
            </select>

            <select
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              className="border border-slate-300 rounded-md px-2 py-1.5 text-xs bg-white"
            >
              <option value="ALL">Customer: All</option>
              {data?.filterOptions.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={karigarFilter}
                onChange={(e) => setKarigarFilter(e.target.value)}
                className="border border-slate-300 rounded-md px-2 py-1 text-xs bg-white"
              >
                <option value="ALL">Karigar: All</option>
                {data?.filterOptions.karigars.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1">
                <span className="text-slate-500">Due From:</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="border border-slate-300 rounded px-2 py-1 text-xs font-mono"
                />
              </div>

              <div className="flex items-center gap-1">
                <span className="text-slate-500">To:</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="border border-slate-300 rounded px-2 py-1 text-xs font-mono"
                />
              </div>

              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer ml-1">
                <input
                  type="checkbox"
                  checked={showNoDueDate}
                  onChange={(e) => setShowNoDueDate(e.target.checked)}
                />
                Show No-Due-Date
              </label>

              <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDelivered}
                  onChange={(e) => setIncludeDelivered(e.target.checked)}
                />
                Show Delivered
              </label>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-slate-500">
                Showing <strong className="text-slate-900">{filteredOrders.length}</strong>{" "}
                order(s)
              </span>
              <button
                type="button"
                onClick={clearFilters}
                className="text-blue-600 hover:underline font-medium cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          </div>
        </div>

        {/* Content */}
        {loading && !data ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
            Loading delivery schedule...
          </div>
        ) : viewMode === "KANBAN" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-3 items-start">
            {kanbanColumns.map((col) => (
              <div
                key={col.key}
                className="bg-slate-50 border border-slate-200 rounded-lg overflow-hidden"
              >
                <div
                  className={`px-3 py-2 border-b flex items-center justify-between ${col.headerClass}`}
                >
                  <span className="text-xs font-bold">{col.title}</span>
                  <span className="text-xs font-mono font-bold px-1.5 py-0.5 bg-white/80 rounded">
                    {col.items.length}
                  </span>
                </div>
                <div className="p-2 space-y-2 max-h-[640px] overflow-y-auto">
                  {col.items.length === 0 ? (
                    <div className="text-center py-6 text-xs text-slate-400">
                      No bags
                    </div>
                  ) : (
                    col.items.map(renderOrderCard)
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {dateGroups.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
                No orders match your filters.
              </div>
            ) : (
              dateGroups.map(([dateKey, items]) => (
                <div
                  key={dateKey}
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                >
                  <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                    <div className="font-bold text-sm text-slate-900">
                      {dateKey === "NO_DUE_DATE"
                        ? "No Delivery Date Set"
                        : dateKey === data?.todayDate
                        ? `Today (${dateKey})`
                        : `Delivery Date: ${dateKey}`}
                    </div>
                    <span className="text-xs font-mono font-semibold text-slate-600">
                      {items.length} bag(s)
                    </span>
                  </div>
                  <div className="p-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {items.map(renderOrderCard)}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
